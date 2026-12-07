import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
 allowedRPTargets,
 ensureRPBlock,
 GLOBAL_TARGET,
 listRPBlocks,
 MAX_RP_BLOCKS,
 RPBlockError,
 RPBlockErrorCode,
 RPBlockScope,
 rpCommandFamily,
 setRPBlock,
 unblockRP,
 type RPBlockDb,
 type RPBlockRow,
} from './blocks.js';
import { interactions, pickableCommands } from './interactions.js';

type Key = { userId: string; blockedUserId: string };

const makeDb = (seed: RPBlockRow[] = []) => {
 const rows = new Map(seed.map((r) => [`${r.userId}:${r.blockedUserId}`, { ...r }]));
 const id = (k: Key) => `${k.userId}:${k.blockedUserId}`;

 const db: RPBlockDb = {
  rPBlock: {
   findMany: async ({ where }) => [...rows.values()].filter((r) => r.userId === where.userId),
   findUnique: async ({ where }) => rows.get(id(where.userId_blockedUserId)) ?? null,
   findUniqueOrThrow: async ({ where }) => {
    const row = rows.get(id(where.userId_blockedUserId));
    if (!row) throw new Error('not found');
    return row;
   },
   count: async ({ where }) => [...rows.values()].filter((r) => r.userId === where.userId).length,
   createMany: async ({ data }) => {
    let count = 0;
    data.forEach((r) => {
     if (rows.has(id(r))) return;
     rows.set(id(r), { ...r });
     count += 1;
    });
    return { count };
   },
   update: async ({ where, data }) => {
    const row = rows.get(id(where.userId_blockedUserId));
    if (!row) throw new Error('not found');
    row.commands = data.commands;
    return row;
   },
   deleteMany: async ({ where }) => ({ count: rows.delete(id(where)) ? 1 : 0 }),
  },
 };

 return { db, rows };
};

const owner = '100000000000000001';
const other = '100000000000000002';
const [first, second] = pickableCommands.map((c) => c.name);

const code = (expected: RPBlockErrorCode) => (error: unknown) =>
 error instanceof RPBlockError && error.code === expected && error.message === expected;

test('ensure creates an empty row once and returns the existing one after', async () => {
 const { db, rows } = makeDb();
 const created = await ensureRPBlock.call(db, owner, other);
 assert.deepEqual(created.commands, []);
 await setRPBlock.call(db, owner, other, [first]);
 assert.deepEqual((await ensureRPBlock.call(db, owner, other)).commands, [first]);
 assert.equal(rows.size, 1);
});

test('a list for a user stores exactly that list without duplicates', async () => {
 const { db } = makeDb();
 const row = await setRPBlock.call(db, owner, other, [first, second, first]);
 assert.deepEqual(row?.commands, [first, second]);
});

test('All for a user stores an empty list, which blocks everything', async () => {
 const { db, rows } = makeDb([{ userId: owner, blockedUserId: other, commands: [first] }]);
 await setRPBlock.call(db, owner, other, RPBlockScope.All);
 assert.deepEqual(rows.get(`${owner}:${other}`)?.commands, []);
});

test('an empty list or null for a user deletes the row and never stores []', async () => {
 for (const value of [[], null]) {
  const { db, rows } = makeDb([{ userId: owner, blockedUserId: other, commands: [first] }]);
  assert.equal(await setRPBlock.call(db, owner, other, value), null);
  assert.equal(rows.size, 0);
 }
 const { db, rows } = makeDb();
 assert.equal(await setRPBlock.call(db, owner, other, []), null);
 assert.equal(rows.size, 0);
});

test('an empty list for the global row keeps the row with nothing blocked', async () => {
 const { db, rows } = makeDb([{ userId: owner, blockedUserId: GLOBAL_TARGET, commands: [first] }]);
 const row = await setRPBlock.call(db, owner, GLOBAL_TARGET, []);
 assert.deepEqual(row?.commands, []);
 assert.equal(rows.size, 1);
});

test('All for the global row blocks every pickable command', async () => {
 const { db } = makeDb();
 const row = await setRPBlock.call(db, owner, GLOBAL_TARGET, RPBlockScope.All);
 assert.deepEqual(
  row?.commands,
  pickableCommands.map((c) => c.name),
 );
});

test('unknown or alias command names are refused without writing', async () => {
 const alias = interactions.find((c) => c.aliasOf)?.name ?? 'x';
 for (const name of ['definitely-not-a-command', alias]) {
  const { db, rows } = makeDb();
  await assert.rejects(
   setRPBlock.call(db, owner, other, [name]),
   code(RPBlockErrorCode.UnknownCommand),
  );
  assert.equal(rows.size, 0);
 }
});

test('blocking yourself is refused, but an existing self row can still be removed', async () => {
 const { db } = makeDb();
 await assert.rejects(ensureRPBlock.call(db, owner, owner), code(RPBlockErrorCode.SelfBlock));
 await assert.rejects(setRPBlock.call(db, owner, owner, [first]), code(RPBlockErrorCode.SelfBlock));

 const seeded = makeDb([{ userId: owner, blockedUserId: owner, commands: [] }]);
 assert.equal(await unblockRP.call(seeded.db, owner, owner), true);
});

test('the cap refuses only new rows', async () => {
 const seed = Array.from({ length: MAX_RP_BLOCKS }, (_, i) => ({
  userId: owner,
  blockedUserId: String(200000000000000000n + BigInt(i)),
  commands: [] as string[],
 }));
 const { db, rows } = makeDb(seed);
 await assert.rejects(ensureRPBlock.call(db, owner, other), code(RPBlockErrorCode.BlockCap));
 await assert.rejects(setRPBlock.call(db, owner, other, [first]), code(RPBlockErrorCode.BlockCap));

 const existing = seed[0].blockedUserId;
 assert.deepEqual((await setRPBlock.call(db, owner, existing, [first]))?.commands, [first]);
 assert.equal(await unblockRP.call(db, owner, existing), true);
 assert.equal(rows.size, MAX_RP_BLOCKS - 1);
});

test('unblock reports whether a row was removed', async () => {
 const { db } = makeDb([{ userId: owner, blockedUserId: other, commands: [] }]);
 assert.equal(await unblockRP.call(db, owner, other), true);
 assert.equal(await unblockRP.call(db, owner, other), false);
});

test('list returns only the owner rows, with empty user lists passed through', async () => {
 const { db } = makeDb([
  { userId: owner, blockedUserId: other, commands: [] },
  { userId: other, blockedUserId: owner, commands: [first] },
 ]);
 assert.deepEqual(await listRPBlocks.call(db, owner), [
  { userId: owner, blockedUserId: other, commands: [] },
 ]);
});

test('an existing self row can only be removed, never changed', async () => {
 const { db, rows } = makeDb([{ userId: owner, blockedUserId: owner, commands: [] }]);
 await assert.rejects(setRPBlock.call(db, owner, owner, [first]), code(RPBlockErrorCode.SelfBlock));
 await assert.rejects(
  setRPBlock.call(db, owner, owner, RPBlockScope.All),
  code(RPBlockErrorCode.SelfBlock),
 );
 assert.deepEqual(rows.get(`${owner}:${owner}`)?.commands, []);
 assert.equal(await setRPBlock.call(db, owner, owner, null), null);
 assert.equal(rows.size, 0);
});

const aliased = interactions.find((c) => c.aliasOf);
const main = aliased?.aliasOf ?? '';
const alias = aliased?.name ?? '';
const author = '100000000000000009';
const [a, b] = [owner, other];
const blockRow = (userId: string, blockedUserId: string, commands: string[] = []) => ({
 userId,
 blockedUserId,
 commands,
});

test('the command family holds the main name and every alias, from either side', () => {
 for (const name of [main, alias]) {
  const family = rpCommandFamily(name);
  assert.equal(family[0], main);
  assert.ok(family.includes(alias));
 }
});

test('a block on the main command also stops its alias, and a stored alias still counts', () => {
 assert.deepEqual(allowedRPTargets([blockRow(a, author, [main])], [a], author, alias), []);
 assert.deepEqual(allowedRPTargets([blockRow(a, author, [alias])], [a], author, main), []);
});

test('each target is checked on its own', () => {
 const rows = [blockRow(a, GLOBAL_TARGET, [main]), blockRow(a, b, [])];
 assert.deepEqual(allowedRPTargets(rows, [a, b], author, main), [b]);
});

test('a target is skipped if they blocked the author, or the author blocked them', () => {
 assert.deepEqual(allowedRPTargets([blockRow(a, author)], [a, b], author, main), [b]);
 assert.deepEqual(allowedRPTargets([blockRow(author, b, [main])], [a, b], author, main), [a]);
});

test('a block for other commands or an empty global row lets the target through', () => {
 const unrelated = pickableCommands.find((c) => c.name !== main)?.name ?? '';
 const rows = [blockRow(a, author, [unrelated]), blockRow(b, GLOBAL_TARGET, [])];
 assert.deepEqual(allowedRPTargets(rows, [a, b], author, main), [a, b]);
});

test('the author own global block for the command stops them entirely', () => {
 assert.deepEqual(
  allowedRPTargets([blockRow(author, GLOBAL_TARGET, [main])], [a, b], author, alias),
  [],
 );
});
