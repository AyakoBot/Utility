import assert from 'node:assert/strict';
import { test } from 'node:test';

import { READER_LIMIT } from '../dashboard/readers.js';

import {
 createShortUrl,
 deleteShortUrl,
 followShortUrl,
 listShortUrls,
 listShortUrlUses,
 MAX_SHORT_URL_LENGTH,
 MAX_SHORT_URLS,
 mayCreateShortUrl,
 ShortUrlError,
 ShortUrlErrorCode,
 type ShortUrlDb,
} from './shortUrls.js';

type Url = { id: string; userId: string; forward: string };

const makeDb = (allowed: string[] = []) => {
 const urls = new Map<string, Url>();
 const uses: { shortUrlId: string; usedAt: Date }[] = [];
 const calls = { groupBy: 0, useFindMany: [] as unknown[] };
 const db: ShortUrlDb = {
  shortUrlAccess: {
   findUnique: async ({ where }) => (allowed.includes(where.userId) ? where : null),
  },
  shortUrl: {
   count: async ({ where }) => [...urls.values()].filter((u) => u.userId === where.userId).length,
   create: async ({ data }) => {
    urls.set(data.id, { ...data });
    return data;
   },
   findMany: async ({ where }) => [...urls.values()].filter((u) => u.userId === where.userId),
   findUnique: async ({ where }) => urls.get(where.id) ?? null,
   deleteMany: async ({ where }) => {
    const url = urls.get(where.id);
    if (!url || url.userId !== where.userId) return { count: 0 };
    urls.delete(where.id);
    return { count: 1 };
   },
  },
  shortUrlUse: {
   create: async ({ data }) => {
    uses.push({ shortUrlId: data.shortUrlId, usedAt: new Date() });
    return data;
   },
   groupBy: async ({ where }) => {
    calls.groupBy += 1;
    return where.shortUrlId.in
     .map((shortUrlId) => ({
      shortUrlId,
      _count: { _all: uses.filter((u) => u.shortUrlId === shortUrlId).length },
     }))
     .filter((group) => group._count._all > 0);
   },
   findMany: async (args) => {
    calls.useFindMany.push(args);
    return uses.filter((u) => u.shortUrlId === args.where.shortUrlId);
   },
   deleteMany: async ({ where }) => {
    const before = uses.length;
    uses.splice(0, uses.length, ...uses.filter((u) => u.shortUrlId !== where.shortUrlId));
    return { count: before - uses.length };
   },
  },
 };
 return { db, urls, uses, calls };
};

const user = '100000000000000001';
const isCode = (expected: ShortUrlErrorCode) => (e: unknown) =>
 e instanceof ShortUrlError && e.code === expected;

test('only users on the access list can create', async () => {
 const { db, urls } = makeDb();
 await assert.rejects(
  createShortUrl.call(db, user, 'https://a.example'),
  isCode(ShortUrlErrorCode.NoAccess),
 );
 assert.equal(urls.size, 0);
});

test('a created URL gets a random slug and redirects with a counted use', async () => {
 const { db } = makeDb([user]);
 const first = await createShortUrl.call(db, user, 'https://a.example/x');
 const second = await createShortUrl.call(db, user, 'https://a.example/x');

 assert.match(first.id, /^[A-Za-z0-9]{8}$/);
 assert.notEqual(first.id, second.id);
 assert.equal(await followShortUrl.call(db, first.id), 'https://a.example/x');
 assert.equal(await followShortUrl.call(db, 'missing'), null);
 assert.deepEqual(
  (await listShortUrls.call(db, user)).map((u) => u.uses),
  [1, 0],
 );
 assert.equal((await listShortUrlUses.call(db, user, first.id))?.length, 1);
 assert.equal(await listShortUrlUses.call(db, '100000000000000002', first.id), null);
});

test('a redirect does not wait for its use to be recorded', async () => {
 const { db } = makeDb([user]);
 const url = await createShortUrl.call(db, user, 'https://a.example');
 db.shortUrlUse.create = () => new Promise(() => {});
 assert.equal(await followShortUrl.call(db, url.id), 'https://a.example/');
});

test('a redirect still succeeds when recording its use fails', async () => {
 const { db } = makeDb([user]);
 const url = await createShortUrl.call(db, user, 'https://a.example');
 db.shortUrlUse.create = () => Promise.reject(new Error('insert failed'));
 assert.equal(await followShortUrl.call(db, url.id), 'https://a.example/');
});

test('use counts for all URLs come from one grouped query', async () => {
 const { db, calls } = makeDb([user]);
 const [a, b] = [
  await createShortUrl.call(db, user, 'https://a.example'),
  await createShortUrl.call(db, user, 'https://b.example'),
  await createShortUrl.call(db, user, 'https://c.example'),
 ];
 await followShortUrl.call(db, a.id);
 await followShortUrl.call(db, a.id);
 await followShortUrl.call(db, b.id);

 assert.deepEqual(
  (await listShortUrls.call(db, user)).map((u) => u.uses),
  [2, 1, 0],
 );
 assert.equal(calls.groupBy, 1);
 assert.deepEqual(await listShortUrls.call(db, '100000000000000002'), []);
});

test('uses are listed newest first and capped', async () => {
 const { db, calls } = makeDb([user]);
 const url = await createShortUrl.call(db, user, 'https://a.example');
 await listShortUrlUses.call(db, user, url.id);

 assert.deepEqual(calls.useFindMany, [
  { where: { shortUrlId: url.id }, orderBy: { usedAt: 'desc' }, take: READER_LIMIT },
 ]);
});

test('only http and https URLs off the short domain and within the length limit', async () => {
 const { db } = makeDb([user]);
 for (const bad of [
  'javascript:alert(1)',
  'ftp://a.example',
  'not a url',
  'https://wzxy.org/abc',
  'https://wzxy.org./abc',
  'https://marvel.wzxy.org/abc',
  'https://api.ayakobot.com/shorturl/abc',
  'https://api.ayakobot.com/ShortUrl/abc',
  'https://api.ayakobot.com/api/abc',
  'https://API.AyakoBot.com./api/abc',
  'https://api.ayakobot.com/API/abc',
  `https://a.example/${'x'.repeat(MAX_SHORT_URL_LENGTH)}`,
 ]) {
  await assert.rejects(
   createShortUrl.call(db, user, bad),
   isCode(ShortUrlErrorCode.InvalidUrl),
   bad,
  );
 }
 assert.ok(await createShortUrl.call(db, user, 'http://ayakobot.com/dashboard'));
 assert.ok(await createShortUrl.call(db, user, 'https://api.ayakobot.com/v1/users'));
 assert.ok(await createShortUrl.call(db, user, 'https://a.example/api/abc'));
});

test('the per-user cap refuses new URLs', async () => {
 const { db, urls } = makeDb([user]);
 for (let i = 0; i < MAX_SHORT_URLS; i += 1)
  urls.set(`id${i}`, { id: `id${i}`, userId: user, forward: 'x' });
 await assert.rejects(
  createShortUrl.call(db, user, 'https://a.example'),
  isCode(ShortUrlErrorCode.Cap),
 );
 assert.equal(urls.size, MAX_SHORT_URLS);
});

test('concurrent creates never push a user past the cap', async () => {
 const { db, urls } = makeDb([user]);
 for (let i = 0; i < MAX_SHORT_URLS - 1; i += 1)
  urls.set(`id${i}`, { id: `id${i}`, userId: user, forward: 'x' });

 const results = await Promise.allSettled([
  createShortUrl.call(db, user, 'https://a.example'),
  createShortUrl.call(db, user, 'https://b.example'),
 ]);

 assert.ok(urls.size <= MAX_SHORT_URLS);
 results.forEach((result) => {
  if (result.status === 'rejected') assert.ok(isCode(ShortUrlErrorCode.Cap)(result.reason));
 });
});

test('deleting removes the URL and its uses, only for the owner', async () => {
 const { db, urls, uses } = makeDb([user]);
 const url = await createShortUrl.call(db, user, 'https://a.example');
 await followShortUrl.call(db, url.id);

 assert.equal(await deleteShortUrl.call(db, '100000000000000002', url.id), false);
 assert.equal(urls.size, 1);
 assert.equal(await deleteShortUrl.call(db, user, url.id), true);
 assert.equal(urls.size, 0);
 assert.equal(uses.length, 0);
});

test('mayCreateShortUrl answers from the access table', async () => {
 const { db } = makeDb([user]);
 assert.equal(await mayCreateShortUrl.call(db, user), true);
 assert.equal(await mayCreateShortUrl.call(db, '100000000000000002'), false);
});

test('createShortUrl stores the normalised URL', async () => {
 const { db } = makeDb([user]);
 const cases = [
  ['https://a.test/\r\nSet-Cookie: x=1', 'https://a.test/Set-Cookie:%20x=1'],
  ['\u0000https://a.test/', 'https://a.test/'],
  ['https://a.test/\u4e2d', 'https://a.test/%E4%B8%AD'],
 ];
 for (const [input, href] of cases) {
  const row = await createShortUrl.call(db, user, input);
  assert.equal(row.forward, href);
  assert.doesNotThrow(() => new Headers({ location: row.forward }));
 }
});

test('createShortUrl applies the length cap to the normalised URL', async () => {
 const { db } = makeDb([user]);
 const raw = `https://a.test/${'\u4e2d'.repeat(250)}`;
 assert.ok(raw.length <= MAX_SHORT_URL_LENGTH);
 await assert.rejects(
  createShortUrl.call(db, user, raw),
  (error) => error instanceof ShortUrlError && error.code === ShortUrlErrorCode.InvalidUrl,
 );
});

test('createShortUrl refuses percent-encoded redirect paths', async () => {
 const { db } = makeDb([user]);
 for (const input of [
  'https://api.ayakobot.com/%73horturl/abcdefgh',
  'https://api.ayakobot.com/%E0%A4%A',
 ]) {
  await assert.rejects(
   createShortUrl.call(db, user, input),
   (error) => error instanceof ShortUrlError && error.code === ShortUrlErrorCode.InvalidUrl,
  );
 }
});

test('malformed ids never reach the database', async () => {
 const { db } = makeDb([user]);
 const reads: unknown[] = [];
 db.shortUrl.findUnique = async (args) => {
  reads.push(args);
  return null;
 };
 for (const id of ['\u0000', 'abc', 'abcdefg!', 'abcdefghi']) {
  assert.equal(await followShortUrl.call(db, id), null);
  assert.equal(await listShortUrlUses.call(db, user, id), null);
  assert.equal(await deleteShortUrl.call(db, user, id), false);
 }
 assert.equal(reads.length, 0);
});
