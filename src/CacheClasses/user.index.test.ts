import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { APIUser } from 'discord-api-types/v10';

import type { RedisWrapperInterface } from '../RedisWrapper.js';

import UserCache, { nameIndexKey, type RUser } from './user.js';

const week = () => Math.floor(Date.now() / 604800000);

const fakePipeline = (calls: unknown[][]) => {
 const pipeline = {
  eval: () => pipeline,
  expire: (...args: unknown[]) => {
   calls.push(['EXPIRE', ...args]);
   return pipeline;
  },
  call: (...args: unknown[]) => {
   calls.push(args);
   return pipeline;
  },
  exec: async () => [],
 };
 return pipeline;
};

test('set indexes the lowercase username in this week key', async () => {
 const calls: unknown[][] = [];
 const redis = { pipeline: () => fakePipeline(calls) } as unknown as RedisWrapperInterface;
 const cache = new UserCache(redis);

 await cache.set({ id: '42', username: 'Lars' } as APIUser);

 assert.deepEqual(calls, [
  ['ZADD', nameIndexKey(week(), 'l'), 0, 'lars:42'],
  ['EXPIRE', nameIndexKey(week(), 'l'), 691200],
 ]);
});

test('setMany indexes every user through the same pipeline', async () => {
 const calls: unknown[][] = [];
 const redis = { pipeline: () => fakePipeline(calls) } as unknown as RedisWrapperInterface;
 const cache = new UserCache(redis);

 await cache.setMany([
  { id: '1', username: 'a' },
  { id: '2', username: 'b' },
 ] as APIUser[]);

 assert.deepEqual(
  calls.filter((c) => c[0] === 'ZADD').map((c) => c[3]),
  ['a:1', 'b:2'],
 );
});

test('searchByName merges both weeks and drops renamed or expired users', async () => {
 const ranges: unknown[][] = [];
 const redis = {
  zrange: async (...args: unknown[]) => {
   ranges.push(args);
   return args[0] === nameIndexKey(week(), 'l')
    ? ['lars:1', 'larry:2']
    : ['lars:1', 'lara:3', 'lark:4'];
  },
 } as unknown as RedisWrapperInterface;
 const cache = new UserCache(redis);
 const current: Record<string, RUser | null> = {
  '1': { id: '1', username: 'lars' } as RUser,
  '2': { id: '2', username: 'renamed' } as RUser,
  '3': { id: '3', username: 'Lara' } as RUser,
  '4': null,
 };
 cache.get = async (id: string) => current[id] ?? null;

 const found = await cache.searchByName(' LAR ');

 assert.deepEqual(
  found.map((u) => u.id),
  ['1', '3'],
 );
 assert.deepEqual(ranges[0], [nameIndexKey(week(), 'l'), '[lar', '[lar\xff', 'BYLEX', 'LIMIT', 0, 25]);
 assert.equal(ranges[1][0], nameIndexKey(week() - 1, 'l'));
});

test('searchByName skips the lookup for an empty query', async () => {
 const cache = new UserCache({} as RedisWrapperInterface);
 assert.deepEqual(await cache.searchByName('  '), []);
});
