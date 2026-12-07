import crypto from 'node:crypto';

import { READER_LIMIT, SortOrder } from '../dashboard/readers.js';
import logger from '../Logger.js';

export const MAX_SHORT_URLS = 100;
export const MAX_SHORT_URL_LENGTH = 2000;

const SLUG_LENGTH = 8;
const SLUG_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const SHORT_DOMAIN = 'wzxy.org';
const REDIRECT_HOST = 'api.ayakobot.com';
const REDIRECT_PATHS = ['/shorturl', '/api/'];

export enum ShortUrlErrorCode {
 NoAccess = 'noAccess',
 InvalidUrl = 'invalidUrl',
 Cap = 'cap',
}

export class ShortUrlError extends Error {
 constructor(readonly code: ShortUrlErrorCode) {
  super(code);
 }
}

export interface ShortUrlRow {
 id: string;
 userId: string;
 forward: string;
}

export interface ShortUrlDb {
 shortUrlAccess: {
  findUnique(args: { where: { userId: string } }): Promise<unknown>;
 };
 shortUrl: {
  count(args: { where: { userId: string } }): Promise<number>;
  create(args: { data: ShortUrlRow }): Promise<unknown>;
  findMany(args: { where: { userId: string } }): Promise<ShortUrlRow[]>;
  findUnique(args: { where: { id: string } }): Promise<ShortUrlRow | null>;
  deleteMany(args: { where: { id: string; userId: string } }): Promise<{ count: number }>;
 };
 shortUrlUse: {
  create(args: { data: { shortUrlId: string } }): Promise<unknown>;
  groupBy(args: {
   by: ['shortUrlId'];
   where: { shortUrlId: { in: string[] } };
   _count: { _all: true };
  }): Promise<{ shortUrlId: string; _count: { _all: number } }[]>;
  findMany(args: {
   where: { shortUrlId: string };
   orderBy: { usedAt: SortOrder };
   take: number;
  }): Promise<{ usedAt: Date }[]>;
  deleteMany(args: { where: { shortUrlId: string } }): Promise<{ count: number }>;
 };
}

const slug = () =>
 Array.from(
  crypto.randomBytes(SLUG_LENGTH),
  (byte) => SLUG_ALPHABET[byte % SLUG_ALPHABET.length],
 ).join('');

const isSlug = (id: string) =>
 id.length === SLUG_LENGTH && [...id].every((char) => SLUG_ALPHABET.includes(char));

const decodedPath = (url: URL) => {
 try {
  return decodeURI(url.pathname).toLowerCase();
 } catch {
  return null;
 }
};

const forwardTarget = (forward: string) => {
 if (forward.length > MAX_SHORT_URL_LENGTH || !URL.canParse(forward)) return null;

 const url = new URL(forward);
 const host = url.hostname.replace(/\.$/, '');
 if (!['http:', 'https:'].includes(url.protocol)) return null;
 if (host === SHORT_DOMAIN || host.endsWith(`.${SHORT_DOMAIN}`)) return null;
 if (url.href.length > MAX_SHORT_URL_LENGTH) return null;
 if (host !== REDIRECT_HOST) return url.href;

 const path = decodedPath(url);
 if (path === null || REDIRECT_PATHS.some((prefix) => path.startsWith(prefix))) return null;
 return url.href;
};

export const mayCreateShortUrl = async function (
 this: ShortUrlDb,
 userId: string,
): Promise<boolean> {
 return !!(await this.shortUrlAccess.findUnique({ where: { userId } }));
};

export const createShortUrl = async function (
 this: ShortUrlDb,
 userId: string,
 forward: string,
): Promise<ShortUrlRow> {
 if (!(await mayCreateShortUrl.call(this, userId))) {
  throw new ShortUrlError(ShortUrlErrorCode.NoAccess);
 }
 const target = forwardTarget(forward);
 if (!target) throw new ShortUrlError(ShortUrlErrorCode.InvalidUrl);

 const row = { id: slug(), userId, forward: target };
 await this.shortUrl.create({ data: row });
 if ((await this.shortUrl.count({ where: { userId } })) > MAX_SHORT_URLS) {
  await this.shortUrl.deleteMany({ where: { id: row.id, userId } });
  throw new ShortUrlError(ShortUrlErrorCode.Cap);
 }
 return row;
};

export const followShortUrl = async function (
 this: ShortUrlDb,
 id: string,
): Promise<string | null> {
 if (!isSlug(id)) return null;
 const url = await this.shortUrl.findUnique({ where: { id } });
 if (!url) return null;

 this.shortUrlUse
  .create({ data: { shortUrlId: id } })
  .catch((error) => logger.error('[shortUrls] Failed to record use of', id, error));
 return url.forward;
};

export const listShortUrls = async function (this: ShortUrlDb, userId: string) {
 const urls = await this.shortUrl.findMany({ where: { userId } });
 if (!urls.length) return [];

 const groups = await this.shortUrlUse.groupBy({
  by: ['shortUrlId'],
  where: { shortUrlId: { in: urls.map((url) => url.id) } },
  _count: { _all: true },
 });
 const uses = new Map(groups.map((group) => [group.shortUrlId, group._count._all]));
 return urls.map((url) => ({ id: url.id, forward: url.forward, uses: uses.get(url.id) ?? 0 }));
};

export const listShortUrlUses = async function (
 this: ShortUrlDb,
 userId: string,
 id: string,
): Promise<{ usedAt: Date }[] | null> {
 if (!isSlug(id)) return null;
 const url = await this.shortUrl.findUnique({ where: { id } });
 if (url?.userId !== userId) return null;

 return this.shortUrlUse.findMany({
  where: { shortUrlId: id },
  orderBy: { usedAt: SortOrder.Desc },
  take: READER_LIMIT,
 });
};

export const deleteShortUrl = async function (
 this: ShortUrlDb,
 userId: string,
 id: string,
): Promise<boolean> {
 if (!isSlug(id)) return false;
 const url = await this.shortUrl.findUnique({ where: { id } });
 if (url?.userId !== userId) return false;

 await this.shortUrlUse.deleteMany({ where: { shortUrlId: id } });
 return (await this.shortUrl.deleteMany({ where: { id, userId } })).count > 0;
};
