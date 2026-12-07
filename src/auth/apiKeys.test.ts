import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
 findApiKeyUser,
 generateApiKey,
 hashApiKey,
 revokeApiKey,
 type ApiKeyDb,
} from './apiKeys.js';

const makeDb = () => {
 const rows = new Map<string, { userId: string; keyHash: string }>();
 const db: ApiKeyDb = {
  apiKey: {
   deleteMany: async ({ where }) => ({ count: rows.delete(where.userId) ? 1 : 0 }),
   createMany: async ({ data }) => {
    const fresh = data.filter((r) => !rows.has(r.userId));
    fresh.forEach((r) => rows.set(r.userId, { ...r }));
    return { count: fresh.length };
   },
   updateMany: async ({ where, data }) => {
    const row = rows.get(where.userId);
    if (!row) return { count: 0 };
    row.keyHash = data.keyHash;
    return { count: 1 };
   },
   findUnique: async ({ where }) =>
    [...rows.values()].find((r) => r.keyHash === where.keyHash) ?? null,
  },
 };
 return { db, rows };
};

const user = '100000000000000001';

test('a generated key is stored only as its hash and resolves to its user', async () => {
 const { db, rows } = makeDb();
 const key = await generateApiKey.call(db, user);

 assert.ok(key.length >= 40);
 assert.equal(rows.get(user)?.keyHash, hashApiKey(key));
 assert.notEqual(rows.get(user)?.keyHash, key);
 assert.equal(await findApiKeyUser.call(db, key), user);
 assert.equal(await findApiKeyUser.call(db, `${key}x`), null);
});

test('generating again replaces the old key, and revoke removes it', async () => {
 const { db } = makeDb();
 const first = await generateApiKey.call(db, user);
 const second = await generateApiKey.call(db, user);

 assert.notEqual(first, second);
 assert.equal(await findApiKeyUser.call(db, first), null);
 assert.equal(await revokeApiKey.call(db, user), true);
 assert.equal(await findApiKeyUser.call(db, second), null);
});

test('two concurrent generations both succeed and leave one live key', async () => {
 const { db, rows } = makeDb();
 const keys = await Promise.all([generateApiKey.call(db, user), generateApiKey.call(db, user)]);

 assert.equal(rows.size, 1);
 const live = keys.filter((key) => rows.get(user)?.keyHash === hashApiKey(key));
 assert.equal(live.length, 1);
 assert.equal(await findApiKeyUser.call(db, live[0]), user);
});
