import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import logger from './Logger.js';
import {
 botLabel,
 cappedLabel,
 countFromZero,
 measureFromZero,
 metricsSourcesKey,
 publishMetrics,
 quietly,
 startPublishingMetrics,
} from './metrics.js';
import type { RedisWrapperInterface } from './RedisWrapper.js';

describe('botLabel', () => {
 it('turns the name of a token into the name of its bot', () => {
  assert.equal(botLabel('MAIN_TOKEN'), 'main');
  assert.equal(botLabel('CUSTOM_ROLES_TOKEN'), 'custom_roles');
 });
});

describe('cappedLabel', () => {
 it('keeps known values and calls everything beyond the limit "other"', () => {
  const label = cappedLabel(2);

  assert.deepEqual(['a', 'b', 'c', 'a', 'd'].map(label), ['a', 'b', 'other', 'a', 'other']);
 });
});

describe('countFromZero', () => {
 beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
 afterEach(() => mock.timers.reset());

 it('shows a new series as 0 first, so that its first events are not missed', () => {
  const calls: [Record<string, string>, number | undefined][] = [];
  const count = countFromZero({ inc: (labels, value) => void calls.push([labels, value]) });

  count({ kind: 'a' });
  count({ kind: 'a' }, 2);
  assert.deepEqual(calls, [[{ kind: 'a' }, 0]]);

  mock.timers.tick(15_000);
  assert.deepEqual(calls.slice(1), [
   [{ kind: 'a' }, 1],
   [{ kind: 'a' }, 2],
  ]);

  count({ kind: 'a' });
  assert.deepEqual(calls.at(-1), [{ kind: 'a' }, 1]);
  assert.equal(calls.length, 4);
 });

 it('keeps the series apart', () => {
  const calls: [Record<string, string>, number | undefined][] = [];
  const count = countFromZero({ inc: (labels, value) => void calls.push([labels, value]) });

  count({ kind: 'a' });
  mock.timers.tick(15_000);
  count({ kind: 'b' });

  assert.deepEqual(calls.at(-1), [{ kind: 'b' }, 0]);
 });
});

describe('measureFromZero', () => {
 beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
 afterEach(() => mock.timers.reset());

 it('shows a new series empty first and keeps every value that came meanwhile', () => {
  const calls: unknown[][] = [];
  const measure = measureFromZero({
   zero: (labels: Record<string, string>) => void calls.push(['zero', labels]),
   observe: (labels, value) => void calls.push(['observe', labels, value]),
  });

  measure({ kind: 'a' }, 2);
  measure({ kind: 'a' }, 5);
  assert.deepEqual(calls, [['zero', { kind: 'a' }]]);

  mock.timers.tick(15_000);
  measure({ kind: 'a' }, 7);
  assert.deepEqual(calls.slice(1), [
   ['observe', { kind: 'a' }, 2],
   ['observe', { kind: 'a' }, 5],
   ['observe', { kind: 'a' }, 7],
  ]);
 });
});

describe('quietly', () => {
 it('never lets a mistake in the metrics reach the bot', () => {
  const broken = quietly(() => {
   throw new Error('bad label');
  });

  assert.doesNotThrow(broken);
 });

 it('passes the arguments on', () => {
  const seen: number[] = [];
  quietly((a: number, b: number) => void seen.push(a, b))(1, 2);

  assert.deepEqual(seen, [1, 2]);
 });
});

describe('publishMetrics', () => {
 const redisDouble = () => {
  const calls: unknown[][] = [];
  const redis = {
   set: async (...args: unknown[]) => calls.push(['set', ...args]),
   sadd: async (...args: unknown[]) => calls.push(['sadd', ...args]),
  } as unknown as RedisWrapperInterface;
  return { calls, redis };
 };

 it('stores the text for 30 seconds and lists its key for the API', async () => {
  const { calls, redis } = redisDouble();
  await publishMetrics.call(redis, 'gateway:main:0', '# HELP a b');

  assert.deepEqual(calls, [
   ['set', 'metrics:gateway:main:0', '# HELP a b', 'EX', 30],
   ['sadd', metricsSourcesKey, 'metrics:gateway:main:0'],
  ]);
 });
});

describe('startPublishingMetrics', () => {
 const text = '# HELP a b';
 const settle = () => new Promise((resolve) => setImmediate(resolve));
 const nextTurn = async () => {
  await settle();
  mock.timers.tick(5_000);
  await settle();
 };
 const start = (set: () => Promise<unknown>) => {
  const redis = { set: mock.fn(set), sadd: async () => 1 };
  startPublishingMetrics.call(
   redis as unknown as RedisWrapperInterface,
   'service',
   async () => text,
  );
  return redis.set.mock;
 };

 beforeEach(() => mock.timers.enable({ apis: ['setInterval'] }));
 afterEach(() => mock.timers.reset());

 it('waits for the last write before it sends the next text', async () => {
  const write = Promise.withResolvers<unknown>();
  const sent = start(() => write.promise);
  await nextTurn();
  await nextTurn();
  assert.equal(sent.callCount(), 1);

  write.resolve('OK');
  await nextTurn();
  assert.equal(sent.callCount(), 2);
 });

 it('reports the start of an outage once and never prints the text', async (t) => {
  const logged = t.mock.method(logger, 'error', () => undefined).mock;
  const answers = [false, false, true, false];
  start(async () => {
   if (answers.shift()) return 'OK';
   throw Object.assign(new Error('READONLY'), { command: { name: 'set', args: [text] } });
  });
  await nextTurn();
  await nextTurn();
  await nextTurn();

  assert.deepEqual(
   logged.calls.map(({ arguments: args }) => args),
   Array(2).fill(['[Metrics] Publishing failed:', 'Error: READONLY']),
  );
 });
});
