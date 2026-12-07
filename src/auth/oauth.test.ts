import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
 findSignedInUser,
 listLinkedApps,
 OauthKind,
 resolveGuildApp,
 revokeLinkedApp,
 storeLogin,
 type GuildAppDb,
 type OauthDb,
 type OauthLogin,
} from './oauth.js';

const main = '200000000000000001';
const custom = '200000000000000002';
const user = '100000000000000001';

const makeDb = () => {
 const rows = new Map<string, OauthLogin>();
 const hooks: (() => void)[] = [];
 const calls = { updateMany: 0, createMany: 0 };
 const step = () => hooks.shift()?.();
 const id = (k: { userId: string; botId: string }) => `${k.userId}:${k.botId}`;
 const db: OauthDb = {
  oauthToken: {
   findFirst: async ({ where }) => {
    const row = [...rows.values()].find(
     (r) =>
      r.accessToken === where.accessToken &&
      r.botId === where.botId &&
      r.kind === where.kind &&
      r.expires !== null &&
      r.expires > where.expires.gt,
    );
    return row ? { userId: row.userId } : null;
   },
   findMany: async ({ where }) =>
    [...rows.values()]
     .filter((r) => r.userId === where.userId)
     .map((r) => ({ botId: r.botId, kind: r.kind, expires: r.expires, scopes: r.scopes })),
   createMany: async ({ data }) => {
    step();
    calls.createMany += 1;
    const fresh = data.filter((r) => !rows.has(id(r)));
    fresh.forEach((r) => rows.set(id(r), { ...r }));
    return { count: fresh.length };
   },
   updateMany: async ({ where, data }) => {
    step();
    calls.updateMany += 1;
    const row = rows.get(id(where));
    if (!row) return { count: 0 };
    Object.assign(row, data);
    return { count: 1 };
   },
   deleteMany: async ({ where }) => ({ count: rows.delete(id(where)) ? 1 : 0 }),
  },
 };
 return { db, rows, hooks, calls };
};

const login = (over: Partial<OauthLogin> = {}): OauthLogin => ({
 userId: user,
 botId: main,
 kind: OauthKind.Main,
 accessToken: 'token-a',
 refreshToken: 'refresh-a',
 expires: Date.now() + 60_000,
 scopes: ['identify'],
 ...over,
});

test('only an unexpired main-app token of kind Main signs in', async () => {
 const { db } = makeDb();
 await storeLogin.call(db, login());
 await storeLogin.call(
  db,
  login({ botId: custom, kind: OauthKind.Custom, accessToken: 'token-c' }),
 );
 await storeLogin.call(db, login({ userId: '100000000000000002', accessToken: 'old', expires: 1 }));
 await storeLogin.call(
  db,
  login({ userId: '100000000000000003', accessToken: 'none', expires: null }),
 );

 assert.equal(await findSignedInUser.call(db, 'token-a', main), user);
 assert.equal(await findSignedInUser.call(db, 'token-c', main), null);
 assert.equal(await findSignedInUser.call(db, 'old', main), null);
 assert.equal(await findSignedInUser.call(db, 'none', main), null);
});

test('a second login for the same app replaces the first token', async () => {
 const { db, rows } = makeDb();
 await storeLogin.call(db, login());
 await storeLogin.call(db, login({ accessToken: 'token-b' }));
 assert.equal(rows.size, 1);
 assert.equal(await findSignedInUser.call(db, 'token-a', main), null);
 assert.equal(await findSignedInUser.call(db, 'token-b', main), user);
});

test('linked apps never expose tokens, and revoke removes one app', async () => {
 const { db } = makeDb();
 await storeLogin.call(db, login());
 await storeLogin.call(
  db,
  login({ botId: custom, kind: OauthKind.Custom, accessToken: 'token-c' }),
 );

 const apps = await listLinkedApps.call(db, user);
 assert.equal(apps.length, 2);
 apps.forEach((app) => {
  assert.equal('accessToken' in app, false);
  assert.equal('refreshToken' in app, false);
 });

 assert.equal(await revokeLinkedApp.call(db, user, custom), true);
 assert.equal(await revokeLinkedApp.call(db, user, custom), false);
 assert.equal((await listLinkedApps.call(db, user)).length, 1);
});

test('a revoke landing between the steps of a login does not fail it', async () => {
 const { db, rows, hooks } = makeDb();
 await storeLogin.call(db, login());
 hooks.push(
  () => {},
  () => rows.clear(),
 );
 await storeLogin.call(db, login({ accessToken: 'token-b' }));

 hooks.splice(0, hooks.length, () => rows.clear());
 await storeLogin.call(db, login({ accessToken: 'token-c' }));
 assert.equal(await findSignedInUser.call(db, 'token-c', main), user);
});

test('a first login racing another inserts once and the later write wins', async () => {
 const { db, rows, calls } = makeDb();
 await Promise.all([
  storeLogin.call(db, login()),
  storeLogin.call(db, login({ accessToken: 'token-b' })),
 ]);
 assert.equal(rows.size, 1);
 assert.deepEqual(calls, { updateMany: 3, createMany: 2 });
 assert.equal(await findSignedInUser.call(db, 'token-b', main), user);
});

const appDb = (
 rp: { botToken: string | null; botSecret: string | null } | null,
 cc: { appId: string | null; secret: string | null } | null,
): GuildAppDb => ({
 rPSetting: { findUnique: async () => rp },
 customClient: { findUnique: async () => cc },
});

const tokenFor = (appId: string) => `${Buffer.from(appId).toString('base64')}.x.y`;

test('an RP override token that does not decode to a snowflake is ignored', async () => {
 const bad = { botToken: tokenFor('not-a-snowflake'), botSecret: 's-rp' };
 assert.deepEqual(await resolveGuildApp.call(appDb(bad, { appId: main, secret: 's-cc' }), 'g'), {
  appId: main,
  secret: 's-cc',
 });
 assert.equal(await resolveGuildApp.call(appDb(bad, null), 'g'), null);
 assert.equal(
  await resolveGuildApp.call(appDb({ botToken: tokenFor('1234'), botSecret: 's' }, null), 'g'),
  null,
 );
});

test('a server app is its RP override bot first, then its custom client', async () => {
 const both = appDb(
  { botToken: tokenFor(custom), botSecret: 's-rp' },
  { appId: main, secret: 's-cc' },
 );
 assert.deepEqual(await resolveGuildApp.call(both, 'g'), { appId: custom, secret: 's-rp' });

 const ccOnly = appDb({ botToken: null, botSecret: null }, { appId: main, secret: 's-cc' });
 assert.deepEqual(await resolveGuildApp.call(ccOnly, 'g'), { appId: main, secret: 's-cc' });

 assert.equal(await resolveGuildApp.call(appDb(null, { appId: main, secret: null }), 'g'), null);
 assert.equal(await resolveGuildApp.call(appDb(null, null), 'g'), null);
});
