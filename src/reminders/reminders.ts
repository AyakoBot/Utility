import type { RedisWrapperInterface } from '../RedisWrapper.js';
import { armSchedule, disarmSchedule } from '../schedule.js';

export const MIN_REMINDER_MS = 10_000;
export const MAX_REMINDERS = 100;
export const MAX_REMINDER_REASON = 2000;
export const DASHBOARD_REMINDER_CHANNEL = 'dashboard';

const keyPrefix = 'reminders:';

export enum ReminderErrorCode {
 NotFound = 'notFound',
 TooShort = 'tooShort',
 ReminderCap = 'reminderCap',
 ReasonLength = 'reasonLength',
}

export class ReminderError extends Error {
 constructor(readonly code: ReminderErrorCode) {
  super(code);
 }
}

export interface ReminderFields {
 userId: string;
 channelId: string;
 reason: string;
 startTime: number;
 endTime: number;
}

interface ReminderOwner {
 userId: string;
 startTime: number;
}

export interface ReminderStore {
 reminder: {
  count(args: { where: { userId: string } }): Promise<number>;
  create(args: { data: ReminderFields }): Promise<unknown>;
  updateMany(args: { where: ReminderOwner; data: { reason: string } }): Promise<{ count: number }>;
  deleteMany(args: { where: ReminderOwner }): Promise<{ count: number }>;
 };
}

export interface ReminderContext {
 db: ReminderStore;
 schedule: RedisWrapperInterface | null;
}

const checkReason = (reason: string) => {
 if (!reason.length || reason.length > MAX_REMINDER_REASON) {
  throw new ReminderError(ReminderErrorCode.ReasonLength);
 }
};

export const reminderScheduleKey = (userId: string, startTime: number) =>
 `${keyPrefix}${userId}:${startTime}`;

export const parseReminderScheduleKey = (raw: string): ReminderOwner | null => {
 if (!raw.startsWith(keyPrefix)) return null;
 const [userId, startTime] = raw.slice(keyPrefix.length).split(':');
 return userId && startTime ? { userId, startTime: Number(startTime) } : null;
};

export const armReminder = async function (
 this: RedisWrapperInterface,
 userId: string,
 startTime: number,
 endTime: number,
) {
 await armSchedule.call(
  this,
  reminderScheduleKey(userId, startTime),
  '1',
  (endTime - Date.now()) / 1000,
 );
};

export const createReminder = async function (
 this: ReminderContext,
 input: { userId: string; channelId: string; reason: string; durationMs: number },
): Promise<ReminderFields> {
 if (input.durationMs < MIN_REMINDER_MS) throw new ReminderError(ReminderErrorCode.TooShort);
 checkReason(input.reason);
 if ((await this.db.reminder.count({ where: { userId: input.userId } })) >= MAX_REMINDERS) {
  throw new ReminderError(ReminderErrorCode.ReminderCap);
 }

 const startTime = Date.now();
 const endTime = startTime + input.durationMs;
 const row: ReminderFields = {
  userId: input.userId,
  channelId: input.channelId,
  reason: input.reason,
  startTime,
  endTime,
 };
 await this.db.reminder.create({ data: row });

 if (this.schedule) {
  await armReminder
   .call(this.schedule, input.userId, startTime, endTime)
   .catch(async (error: unknown) => {
    await this.db.reminder.deleteMany({ where: { userId: input.userId, startTime } });
    throw error;
   });
 }
 return row;
};

export const cancelReminder = async function (
 this: ReminderContext,
 userId: string,
 startTime: number,
): Promise<boolean> {
 const { count } = await this.db.reminder.deleteMany({ where: { userId, startTime } });
 if (this.schedule)
  await disarmSchedule.call(this.schedule, reminderScheduleKey(userId, startTime));
 return count > 0;
};

export const editReminderReason = async function (
 this: ReminderContext,
 userId: string,
 startTime: number,
 reason: string,
): Promise<boolean> {
 checkReason(reason);
 const { count } = await this.db.reminder.updateMany({
  where: { userId, startTime },
  data: { reason },
 });
 return count > 0;
};
