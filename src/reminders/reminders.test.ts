import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { RedisWrapperInterface } from '../RedisWrapper.js';
import { armSchedule, claimSchedule } from '../schedule.js';

import {
 cancelReminder,
 createReminder,
 editReminderReason,
 MAX_REMINDER_REASON,
 MAX_REMINDERS,
 MIN_REMINDER_MS,
 parseReminderScheduleKey,
 ReminderError,
 ReminderErrorCode,
 reminderScheduleKey,
 type ReminderFields,
 type ReminderStore,
} from './reminders.js';

const makeRedis = () => {
 const values = new Map<string, string>();
 const ttls = new Map<string, number>();
 const redis = {
  set: async (key: string, value: string, ...args: unknown[]) => {
   values.set(key, value);
   if (args[0] === 'EX') ttls.set(key, Number(args[1]));
   return 'OK';
  },
  get: async (key: string) => values.get(key) ?? null,
  del: async (...keys: string[]) => keys.filter((key) => values.delete(key)).length,
 } as unknown as RedisWrapperInterface;
 return { redis, values, ttls };
};

const makeDb = () => {
 const rows = new Map<number, ReminderFields>();
 const db: ReminderStore = {
  reminder: {
   count: async ({ where }) => [...rows.values()].filter((r) => r.userId === where.userId).length,
   create: async ({ data }) => {
    rows.set(data.startTime, { ...data });
    return data;
   },
   updateMany: async ({ where, data }) => {
    const row = rows.get(where.startTime);
    if (!row || row.userId !== where.userId) return { count: 0 };
    row.reason = data.reason;
    return { count: 1 };
   },
   deleteMany: async ({ where }) => {
    const row = rows.get(where.startTime);
    if (!row || row.userId !== where.userId) return { count: 0 };
    rows.delete(where.startTime);
    return { count: 1 };
   },
  },
 };
 return { db, rows };
};

const owner = '100000000000000001';
const other = '100000000000000002';
const input = { userId: owner, channelId: '300000000000000001', reason: 'tea', durationMs: 60_000 };

test('create stores the row and arms both schedule keys', async () => {
 const { db, rows } = makeDb();
 const { redis, values, ttls } = makeRedis();
 const before = Date.now();

 const row = await createReminder.call({ db, schedule: redis }, input);

 assert.ok(row.startTime >= before);
 assert.equal(row.endTime, row.startTime + input.durationMs);
 assert.equal(rows.size, 1);
 const key = reminderScheduleKey(owner, row.startTime);
 assert.equal(values.get(`scheduled-data:${key}`), '1');
 assert.equal(values.get(`scheduled:${key}`), 'true');
 assert.ok(Math.abs((ttls.get(`scheduled:${key}`) ?? 0) - 60) <= 1);
});

test('create refuses durations below the minimum without writing', async () => {
 const { db, rows } = makeDb();
 const { redis, values } = makeRedis();
 await assert.rejects(
  createReminder.call({ db, schedule: redis }, { ...input, durationMs: MIN_REMINDER_MS - 1 }),
  (e: unknown) => e instanceof ReminderError && e.message === ReminderErrorCode.TooShort,
 );
 assert.equal(rows.size, 0);
 assert.equal(values.size, 0);
});

test('create without a schedule connection still stores the row', async () => {
 const { db, rows } = makeDb();
 await createReminder.call({ db, schedule: null }, input);
 assert.equal(rows.size, 1);
});

test('cancel removes the owner row and both keys, and ignores other users', async () => {
 const { db, rows } = makeDb();
 const { redis, values } = makeRedis();
 const row = await createReminder.call({ db, schedule: redis }, input);

 assert.equal(await cancelReminder.call({ db, schedule: redis }, other, row.startTime), false);
 assert.equal(rows.size, 1);
 assert.equal(values.size, 2);

 assert.equal(await cancelReminder.call({ db, schedule: redis }, owner, row.startTime), true);
 assert.equal(rows.size, 0);
 assert.equal(values.size, 0);
});

test('edit changes the reason only for the owner', async () => {
 const { db, rows } = makeDb();
 const row = await createReminder.call({ db, schedule: null }, input);

 assert.equal(
  await editReminderReason.call({ db, schedule: null }, other, row.startTime, 'x'),
  false,
 );
 assert.equal(
  await editReminderReason.call({ db, schedule: null }, owner, row.startTime, 'coffee'),
  true,
 );
 assert.equal(rows.get(row.startTime)?.reason, 'coffee');
});

test('the schedule key round-trips', () => {
 assert.deepEqual(parseReminderScheduleKey(reminderScheduleKey(owner, 1234)), {
  userId: owner,
  startTime: 1234,
 });
 assert.equal(parseReminderScheduleKey('other:1:2'), null);
});

test('claim hands the data to exactly one caller and clears both keys', async () => {
 const { redis, values } = makeRedis();
 await armSchedule.call(redis, 'job:1', 'payload', 5);
 const results = await Promise.all([
  claimSchedule.call(redis, 'job:1'),
  claimSchedule.call(redis, 'job:1'),
 ]);
 assert.deepEqual(results.filter(Boolean), ['payload']);
 assert.equal(values.size, 0);
});

test('create refuses a new reminder once the owner has the maximum open', async () => {
 const { db, rows } = makeDb();
 for (let i = 0; i < MAX_REMINDERS; i += 1) {
  rows.set(i, { userId: owner, channelId: 'c', reason: 'r', startTime: i, endTime: i + 1 });
 }
 const { redis, values } = makeRedis();
 await assert.rejects(
  createReminder.call({ db, schedule: redis }, input),
  (e: unknown) => e instanceof ReminderError && e.code === ReminderErrorCode.ReminderCap,
 );
 assert.equal(rows.size, MAX_REMINDERS);
 assert.equal(values.size, 0);

 await createReminder.call({ db, schedule: redis }, { ...input, userId: other });
 assert.equal(rows.size, MAX_REMINDERS + 1);
});

test('reasons must be 1 to the maximum characters on create and edit', async () => {
 const { db, rows } = makeDb();
 const ctx = { db, schedule: null };
 const isLength = (e: unknown) =>
  e instanceof ReminderError && e.code === ReminderErrorCode.ReasonLength;

 for (const reason of ['', 'x'.repeat(MAX_REMINDER_REASON + 1)]) {
  await assert.rejects(createReminder.call(ctx, { ...input, reason }), isLength);
 }
 assert.equal(rows.size, 0);

 const row = await createReminder.call(ctx, { ...input, reason: 'x'.repeat(MAX_REMINDER_REASON) });
 await assert.rejects(editReminderReason.call(ctx, owner, row.startTime, ''), isLength);
 assert.equal(rows.get(row.startTime)?.reason.length, MAX_REMINDER_REASON);
});

test('create removes the row again when arming fails', async () => {
 const { db, rows } = makeDb();
 const failing = {
  set: async () => {
   throw new Error('redis down');
  },
  del: async () => 0,
 } as unknown as RedisWrapperInterface;

 await assert.rejects(createReminder.call({ db, schedule: failing }, input), /redis down/);
 assert.equal(rows.size, 0);
});
