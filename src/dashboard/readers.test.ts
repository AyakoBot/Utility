import assert from 'node:assert/strict';
import { test } from 'node:test';

import { listAfk, listBalances, listRPCounts, READER_LIMIT } from './readers.js';

const user = '100000000000000001';
const other = '100000000000000002';

test('AFK rows come back with a numeric since', async () => {
 const db = {
  afkState: {
   findMany: async () => [{ guild: 'g', reason: null, since: { toString: () => '1700000000000' } }],
  },
 };
 assert.deepEqual(await listAfk.call(db, user), [
  { guild: 'g', reason: null, since: 1700000000000 },
 ]);
});

test('RP counts split into given and received', async () => {
 const db = {
  rPCount: {
   findMany: async () => [
    { command: 'pat', actorId: user, targetId: other, count: 3 },
    { command: 'hug', actorId: other, targetId: user, count: 2 },
   ],
  },
 };
 assert.deepEqual(await listRPCounts.call(db, user), {
  given: [{ command: 'pat', userId: other, count: 3 }],
  received: [{ command: 'hug', userId: other, count: 2 }],
 });
});

test('balances list one row per server', async () => {
 const db = { economyBalance: { findMany: async () => [{ guild: 'g', balance: 5 }] } };
 assert.deepEqual(await listBalances.call(db, user), [{ guild: 'g', balance: 5 }]);
});

test('readers order and cap their rows', async () => {
 const seen: unknown[] = [];
 const capture = async (args: unknown) => {
  seen.push(args);
  return [];
 };
 await listAfk.call({ afkState: { findMany: capture } }, user);
 await listRPCounts.call({ rPCount: { findMany: capture } }, user);
 await listBalances.call({ economyBalance: { findMany: capture } }, user);
 seen.forEach((args) => {
  assert.equal((args as { take: number }).take, READER_LIMIT);
  assert.ok((args as { orderBy: unknown }).orderBy);
 });
});
