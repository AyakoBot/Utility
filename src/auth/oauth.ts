import { decrypt } from '../crypto.js';
import getBotIdFromToken from '../Functions/getBotIdFromToken.js';

import upsertRow from './upsertRow.js';

export enum OauthKind {
 Main = 'Main',
 Plugin = 'Plugin',
 Custom = 'Custom',
}

export interface OauthLogin {
 userId: string;
 botId: string;
 kind: OauthKind;
 accessToken: string;
 refreshToken: string | null;
 expires: number | null;
 scopes: string[];
}

export interface LinkedApp {
 botId: string;
 kind: string;
 expires: unknown;
 scopes: string[];
}

const SNOWFLAKE = /^\d{17,20}$/;

interface OauthKey {
 userId: string;
 botId: string;
}

export interface OauthDb {
 oauthToken: {
  findFirst(args: {
   where: { accessToken: string; botId: string; kind: OauthKind; expires: { gt: number } };
   select: { userId: true };
  }): Promise<{ userId: string } | null>;
  findMany(args: {
   where: { userId: string };
   select: { botId: true; kind: true; expires: true; scopes: true };
  }): Promise<LinkedApp[]>;
  createMany(args: { data: OauthLogin[]; skipDuplicates: boolean }): Promise<{ count: number }>;
  updateMany(args: {
   where: OauthKey;
   data: Omit<OauthLogin, 'userId' | 'botId'>;
  }): Promise<{ count: number }>;
  deleteMany(args: { where: OauthKey }): Promise<{ count: number }>;
 };
}

export interface GuildApp {
 appId: string;
 secret: string;
}

export interface GuildAppDb {
 rPSetting: {
  findUnique(args: {
   where: { id: string };
  }): Promise<{ botToken: string | null; botSecret: string | null } | null>;
 };
 customClient: {
  findUnique(args: {
   where: { guildId: string };
  }): Promise<{ appId: string | null; secret: string | null } | null>;
 };
}

export const findSignedInUser = async function (
 this: OauthDb,
 accessToken: string,
 mainAppId: string,
): Promise<string | null> {
 const row = await this.oauthToken.findFirst({
  where: { accessToken, botId: mainAppId, kind: OauthKind.Main, expires: { gt: Date.now() } },
  select: { userId: true },
 });
 return row?.userId ?? null;
};

export const storeLogin = async function (this: OauthDb, login: OauthLogin) {
 const { userId, botId, ...data } = login;
 await upsertRow(
  () => this.oauthToken.updateMany({ where: { userId, botId }, data }),
  () => this.oauthToken.createMany({ data: [login], skipDuplicates: true }),
 );
};

export const listLinkedApps = function (this: OauthDb, userId: string): Promise<LinkedApp[]> {
 return this.oauthToken.findMany({
  where: { userId },
  select: { botId: true, kind: true, expires: true, scopes: true },
 });
};

export const revokeLinkedApp = async function (
 this: OauthDb,
 userId: string,
 botId: string,
): Promise<boolean> {
 return (await this.oauthToken.deleteMany({ where: { userId, botId } })).count > 0;
};

export const resolveGuildApp = async function (
 this: GuildAppDb,
 guildId: string,
): Promise<GuildApp | null> {
 const rp = await this.rPSetting.findUnique({ where: { id: guildId } });
 if (rp?.botToken && rp.botSecret) {
  const appId = getBotIdFromToken(decrypt(rp.botToken));
  if (SNOWFLAKE.test(appId)) return { appId, secret: decrypt(rp.botSecret) };
 }

 const custom = await this.customClient.findUnique({ where: { guildId } });
 if (custom?.appId && custom.secret) return { appId: custom.appId, secret: decrypt(custom.secret) };

 return null;
};
