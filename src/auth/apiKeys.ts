import crypto from 'node:crypto';

import upsertRow from './upsertRow.js';

export interface ApiKeyDb {
 apiKey: {
  deleteMany(args: { where: { userId: string } }): Promise<{ count: number }>;
  updateMany(args: {
   where: { userId: string };
   data: { keyHash: string; createdAt: Date };
  }): Promise<{ count: number }>;
  createMany(args: {
   data: { userId: string; keyHash: string }[];
   skipDuplicates: boolean;
  }): Promise<{ count: number }>;
  findUnique(args: { where: { keyHash: string } }): Promise<{ userId: string } | null>;
 };
}

export const hashApiKey = (key: string) => crypto.createHash('sha256').update(key).digest('hex');

export const generateApiKey = async function (this: ApiKeyDb, userId: string): Promise<string> {
 const key = crypto.randomBytes(32).toString('base64url');
 const keyHash = hashApiKey(key);
 await upsertRow(
  () => this.apiKey.updateMany({ where: { userId }, data: { keyHash, createdAt: new Date() } }),
  () => this.apiKey.createMany({ data: [{ userId, keyHash }], skipDuplicates: true }),
 );
 return key;
};

export const findApiKeyUser = async function (this: ApiKeyDb, key: string): Promise<string | null> {
 return (await this.apiKey.findUnique({ where: { keyHash: hashApiKey(key) } }))?.userId ?? null;
};

export const revokeApiKey = async function (this: ApiKeyDb, userId: string): Promise<boolean> {
 return (await this.apiKey.deleteMany({ where: { userId } })).count > 0;
};
