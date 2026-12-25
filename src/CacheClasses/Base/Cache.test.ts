import assert from 'node:assert/strict';
import { test } from 'node:test';

import { StickerFormatType } from 'discord-api-types/v10';

import type { RedisWrapperInterface } from '../../RedisWrapper.js';
import EventCache from '../event.js';
import InviteCache from '../invite.js';
import MemberCache from '../member.js';
import RoleCache from '../role.js';
import StickerCache from '../sticker.js';

const stubRedis = () => {
 const evals: unknown[][] = [];
 const deletes: string[][] = [];
 const hdels: string[][] = [];

 const redis = {
  eval: (_script: string, numKeys: number, ...args: unknown[]) => {
   evals.push([numKeys, ...args]);
   return Promise.resolve(1);
  },
  del: (...keys: string[]) => {
   deletes.push(keys);
   return Promise.resolve(keys.length);
  },
  hget: () => Promise.resolve(null),
  pipeline: () => {
   const pipeline = {
    del: (...keys: string[]) => {
     deletes.push(keys);
     return pipeline;
    },
    hdel: (key: string, ...fields: string[]) => {
     hdels.push([key, ...fields]);
     return pipeline;
    },
    exec: () => Promise.resolve([]),
   };
   return pipeline;
  },
 } as unknown as RedisWrapperInterface;

 return { redis, evals, deletes, hdels };
};

test('Cache.del archives the live snapshot through one script instead of a bare DEL', async () => {
 const { redis, evals, deletes } = stubRedis();

 assert.equal(await new RoleCache(redis).del('1'), 1);

 assert.equal(deletes.length, 0);
 assert.equal(evals.length, 1);
 assert.deepEqual(evals[0]?.slice(0, 4), [
  2,
  'cache:roles:1:current',
  'history:roles:1',
  'cache:roles:1',
 ]);
 assert.equal(typeof evals[0]?.[4], 'number');
});

test('Cache.getAll reads a long list in pages and keeps its order', async () => {
 const ids = Array.from({ length: 2500 }, (_, i) => String(i));
 let open = 0;
 let most = 0;
 const { redis } = stubRedis();
 Object.assign(redis, {
  hkeys: async () => ids.map((id) => `cache:members:g:${id}`),
  get: async (key: string) => {
   open += 1;
   most = Math.max(most, open);
   await Promise.resolve();
   open -= 1;
   const id = key.split(':')[3];
   return id === '7' ? null : JSON.stringify({ user_id: id });
  },
 });

 const found = await new MemberCache(redis).getAll('g');

 assert.deepEqual(
  found.map((member) => member.user_id),
  ids.filter((id) => id !== '7'),
 );
 assert.ok(most <= 1000, `${most} reads at once`);
});

test('Cache.del ignores an empty id without touching Redis', async () => {
 const { redis, evals, deletes } = stubRedis();

 assert.equal(await new RoleCache(redis).del(''), null);
 assert.equal(evals.length + deletes.length, 0);
});

test('InviteCache.del archives the invite and still clears both codestores', async () => {
 const { redis, evals, deletes, hdels } = stubRedis();

 await new InviteCache(redis).del('c', 'code', 'g');

 assert.deepEqual(evals[0]?.slice(1, 4), [
  'cache:invites:c:code:current',
  'history:invites:c:code',
  'cache:invites:c:code',
 ]);
 assert.equal(deletes.length, 0);
 assert.deepEqual(hdels, [
  ['codestore:invites:g', 'code'],
  ['codestore:invites', 'code'],
 ]);
});

test('InviteCache keeps role_ids from the gateway payload', () => {
 const { redis } = stubRedis();

 const invite = new InviteCache(redis).apiToR({
  code: 'code',
  guild: { id: 'g' },
  role_ids: ['r1', 'r2'],
 } as unknown as Parameters<InviteCache['apiToR']>[0]);

 assert.ok(invite);
 assert.deepEqual(invite.role_ids, ['r1', 'r2']);
});

test('InviteCache derives role_ids from the REST roles list', () => {
 const { redis } = stubRedis();

 const invite = new InviteCache(redis).apiToR({
  code: 'code',
  guild: { id: 'g' },
  roles: [{ id: 'r1' }, { id: 'r2' }],
 } as unknown as Parameters<InviteCache['apiToR']>[0]);

 assert.ok(invite);
 assert.deepEqual(invite.role_ids, ['r1', 'r2']);
 assert.equal('roles' in invite, false);
});

test('EventCache builds the cover URL under the event id', () => {
 const { redis } = stubRedis();

 assert.equal(
  new EventCache(redis).apiToR({ id: 'e', guild_id: 'g', image: 'hash' } as unknown as Parameters<
   EventCache['apiToR']
  >[0]).image_url,
  'https://cdn.discordapp.com/guild-events/e/hash.webp',
 );
});

test('StickerCache serves APNG stickers as PNG and Lottie as JSON', () => {
 assert.equal(
  StickerCache.getUrl('1', StickerFormatType.APNG),
  'https://media.discordapp.net/stickers/1.png',
 );
 assert.equal(
  StickerCache.getUrl('1', StickerFormatType.Lottie),
  'https://media.discordapp.net/stickers/1.json',
 );
 assert.equal(
  StickerCache.getUrl('1', StickerFormatType.GIF),
  'https://media.discordapp.net/stickers/1.gif',
 );
});

test('EventCache keeps creator_id when the payload carries no creator object', () => {
 const { redis } = stubRedis();
 const cache = new EventCache(redis);
 const base = { id: 'e', guild_id: 'g', image: null };

 assert.equal(
  cache.apiToR({ ...base, creator_id: 'u' } as unknown as Parameters<EventCache['apiToR']>[0])
   .creator_id,
  'u',
 );
 assert.equal(
  cache.apiToR({ ...base, creator_id: 'u', creator: { id: 'c' } } as unknown as Parameters<
   EventCache['apiToR']
  >[0]).creator_id,
  'c',
 );
});
