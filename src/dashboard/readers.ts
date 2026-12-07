export const READER_LIMIT = 100;

export enum SortOrder {
 Desc = 'desc',
}

export interface AfkDb {
 afkState: {
  findMany(args: {
   where: { user: string };
   select: { guild: true; reason: true; since: true };
   orderBy: { since: SortOrder };
   take: number;
  }): Promise<{ guild: string; reason: string | null; since: unknown }[]>;
 };
}

export interface RPCountDb {
 rPCount: {
  findMany(args: {
   where: { OR: [{ actorId: string }, { targetId: string }] };
   orderBy: { count: SortOrder };
   take: number;
  }): Promise<{ command: string; actorId: string; targetId: string; count: number }[]>;
 };
}

export interface BalanceDb {
 economyBalance: {
  findMany(args: {
   where: { user: string };
   select: { guild: true; balance: true };
   orderBy: { balance: SortOrder };
   take: number;
  }): Promise<{ guild: string; balance: number }[]>;
 };
}

export const listAfk = async function (this: AfkDb, userId: string) {
 const rows = await this.afkState.findMany({
  where: { user: userId },
  select: { guild: true, reason: true, since: true },
  orderBy: { since: SortOrder.Desc },
  take: READER_LIMIT,
 });
 return rows.map((row) => ({
  guild: row.guild,
  reason: row.reason,
  since: Number(String(row.since)),
 }));
};

export const listRPCounts = async function (this: RPCountDb, userId: string) {
 const rows = await this.rPCount.findMany({
  where: { OR: [{ actorId: userId }, { targetId: userId }] },
  orderBy: { count: SortOrder.Desc },
  take: READER_LIMIT,
 });
 return {
  given: rows
   .filter((row) => row.actorId === userId)
   .map((row) => ({ command: row.command, userId: row.targetId, count: row.count })),
  received: rows
   .filter((row) => row.targetId === userId)
   .map((row) => ({ command: row.command, userId: row.actorId, count: row.count })),
 };
};

export const listBalances = function (this: BalanceDb, userId: string) {
 return this.economyBalance.findMany({
  where: { user: userId },
  select: { guild: true, balance: true },
  orderBy: { balance: SortOrder.Desc },
  take: READER_LIMIT,
 });
};
