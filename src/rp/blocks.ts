import { interactions, pickableCommands } from './interactions.js';

export const GLOBAL_TARGET = '0';
export const MAX_RP_BLOCKS = 250;

export enum RPBlockScope {
 All = 'all',
}

export enum RPBlockErrorCode {
 SelfBlock = 'selfBlock',
 UnknownCommand = 'unknownCommand',
 BlockCap = 'blockCap',
}

export class RPBlockError extends Error {
 constructor(readonly code: RPBlockErrorCode) {
  super(code);
 }
}

export interface RPBlockRow {
 userId: string;
 blockedUserId: string;
 commands: string[];
}

interface RPBlockKey {
 userId: string;
 blockedUserId: string;
}

interface RPBlockWhere {
 userId_blockedUserId: RPBlockKey;
}

export interface RPBlockDb {
 rPBlock: {
  findMany(args: { where: { userId: string } }): Promise<RPBlockRow[]>;
  findUnique(args: { where: RPBlockWhere }): Promise<RPBlockRow | null>;
  findUniqueOrThrow(args: { where: RPBlockWhere }): Promise<RPBlockRow>;
  count(args: { where: { userId: string } }): Promise<number>;
  createMany(args: { data: RPBlockRow[]; skipDuplicates: boolean }): Promise<{ count: number }>;
  update(args: { where: RPBlockWhere; data: { commands: string[] } }): Promise<RPBlockRow>;
  deleteMany(args: { where: RPBlockKey }): Promise<{ count: number }>;
 };
}

const pickableNames = pickableCommands.map((c) => c.name);

const whereOf = (userId: string, blockedUserId: string): RPBlockWhere => ({
 userId_blockedUserId: { userId, blockedUserId },
});

const insert = async function (
 this: RPBlockDb,
 userId: string,
 blockedUserId: string,
 commands: string[],
): Promise<RPBlockRow> {
 if (userId === blockedUserId) throw new RPBlockError(RPBlockErrorCode.SelfBlock);
 if ((await this.rPBlock.count({ where: { userId } })) >= MAX_RP_BLOCKS) {
  throw new RPBlockError(RPBlockErrorCode.BlockCap);
 }

 await this.rPBlock.createMany({
  data: [{ userId, blockedUserId, commands }],
  skipDuplicates: true,
 });
 return this.rPBlock.findUniqueOrThrow({ where: whereOf(userId, blockedUserId) });
};

const storedList = (blockedUserId: string, commands: string[] | RPBlockScope) => {
 if (commands !== RPBlockScope.All) return [...new Set(commands)];
 return blockedUserId === GLOBAL_TARGET ? pickableNames : [];
};

export const rpCommandFamily = (commandName: string): string[] => {
 const main = interactions.find((c) => c.name === commandName)?.aliasOf ?? commandName;
 return [main, ...interactions.filter((c) => c.aliasOf === main).map((c) => c.name)];
};

export const allowedRPTargets = (
 rows: RPBlockRow[],
 targetIds: string[],
 authorId: string,
 commandName: string,
): string[] => {
 const family = rpCommandFamily(commandName);
 const hits = rows.filter(
  (r) =>
   r.commands.some((c) => family.includes(c)) ||
   (r.blockedUserId !== GLOBAL_TARGET && !r.commands.length),
 );
 if (hits.some((r) => r.userId === authorId && r.blockedUserId === GLOBAL_TARGET)) return [];

 return targetIds.filter(
  (id) =>
   !hits.some(
    (r) =>
     (r.userId === id && [authorId, GLOBAL_TARGET].includes(r.blockedUserId)) ||
     (r.userId === authorId && r.blockedUserId === id),
   ),
 );
};

export const listRPBlocks = function (this: RPBlockDb, userId: string): Promise<RPBlockRow[]> {
 return this.rPBlock.findMany({ where: { userId } });
};

export const ensureRPBlock = async function (
 this: RPBlockDb,
 userId: string,
 blockedUserId: string,
): Promise<RPBlockRow> {
 return (
  (await this.rPBlock.findUnique({ where: whereOf(userId, blockedUserId) })) ??
  insert.call(this, userId, blockedUserId, [])
 );
};

export const unblockRP = async function (
 this: RPBlockDb,
 userId: string,
 blockedUserId: string,
): Promise<boolean> {
 return (await this.rPBlock.deleteMany({ where: { userId, blockedUserId } })).count > 0;
};

export const setRPBlock = async function (
 this: RPBlockDb,
 userId: string,
 blockedUserId: string,
 commands: string[] | RPBlockScope | null,
): Promise<RPBlockRow | null> {
 const list = commands === RPBlockScope.All ? [] : (commands ?? []);
 if (list.some((name) => !pickableNames.includes(name))) {
  throw new RPBlockError(RPBlockErrorCode.UnknownCommand);
 }

 if (blockedUserId !== GLOBAL_TARGET && commands !== RPBlockScope.All && !list.length) {
  await unblockRP.call(this, userId, blockedUserId);
  return null;
 }
 if (userId === blockedUserId) throw new RPBlockError(RPBlockErrorCode.SelfBlock);

 const stored = storedList(blockedUserId, commands ?? []);
 if (!(await this.rPBlock.findUnique({ where: whereOf(userId, blockedUserId) }))) {
  await insert.call(this, userId, blockedUserId, stored);
 }

 return this.rPBlock.update({ where: whereOf(userId, blockedUserId), data: { commands: stored } });
};
