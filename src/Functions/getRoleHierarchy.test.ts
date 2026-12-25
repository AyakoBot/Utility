/* eslint-disable @typescript-eslint/naming-convention */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Cache } from '../Cache.js';

import getRoleHierarchy from './getRoleHierarchy.js';

const roles = [
 { id: '100', position: 0 },
 { id: '300', position: 1 },
 { id: '400', position: 1 },
 { id: '1000', position: 1 },
 { id: '500', position: 5 },
];

const isAbove = async (executor: string[], target: string[]): Promise<boolean> => {
 const held: Record<string, string[]> = { executor, target };
 const cache = {
  members: { get: async (_guild: string, user_id: string) => ({ user_id, roles: held[user_id] }) },
  guilds: { get: async () => ({ owner_id: 'owner' }) },
  roles: { getAll: async () => roles },
 } as unknown as Cache;

 return (await getRoleHierarchy.call(cache, 'g', 'executor', 'target')).response;
};

test('of two roles at the same position the older one is higher', async () => {
 assert.equal(await isAbove(['300'], ['400']), true);
 assert.equal(await isAbove(['400'], ['300']), false);
 assert.equal(await isAbove(['400'], ['1000']), true);
 assert.equal(await isAbove(['1000'], ['400']), false);
});

test('the position decides before the age', async () => {
 assert.equal(await isAbove(['500'], ['300']), true);
 assert.equal(await isAbove(['300', '400'], ['500']), false);
});

test('members who share their highest role are equal', async () => {
 assert.equal(await isAbove(['500', '300'], ['500']), false);
 assert.equal(await isAbove(['500'], ['500', '300']), false);
});

test('a member without roles is below everyone who has one', async () => {
 assert.equal(await isAbove(['300'], []), true);
 assert.equal(await isAbove([], ['300']), false);
 assert.equal(await isAbove([], []), false);
});
