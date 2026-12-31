import { inspect } from 'node:util';

import logger from './Logger.js';
import type { RedisWrapperInterface } from './RedisWrapper.js';

export const metricsSourcesKey = 'metrics:sources';

const lifetimeSeconds = 30;
const publishIntervalMs = 5_000;
const firstCountDelayMs = 15_000;
const overflowLabel = 'other';

type Labels = Record<string, string>;

export const botLabel = (key: string): string => key.replace(/_TOKEN$/, '').toLowerCase();

export const cappedLabel = (limit: number): ((value: string) => string) => {
 const known = new Set<string>();

 return (value) => {
  if (known.size < limit) known.add(value);
  return known.has(value) ? value : overflowLabel;
 };
};

const fromZero = <L extends Labels>(
 show: (labels: L) => void,
 record: (labels: L, value: number) => void,
): ((labels: L, value?: number) => void) => {
 const waiting = new Map<string, number[]>();
 const shown = new Set<string>();

 return (labels, value = 1) => {
  const series = JSON.stringify(labels);
  if (shown.has(series)) {
   record(labels, value);
   return;
  }

  const values = waiting.get(series);
  if (values) {
   values.push(value);
   return;
  }

  const held = [value];
  waiting.set(series, held);
  show(labels);
  setTimeout(() => {
   shown.add(series);
   waiting.delete(series);
   held.forEach((heldValue) => record(labels, heldValue));
  }, firstCountDelayMs).unref();
 };
};

export const countFromZero = <L extends Labels>(counter: { inc(labels: L, value: number): void }) =>
 fromZero<L>(
  (labels) => counter.inc(labels, 0),
  (labels, value) => counter.inc(labels, value),
 );

export const measureFromZero = <L extends Labels>(histogram: {
 zero(labels: L): void;
 observe(labels: L, value: number): void;
}) =>
 fromZero<L>(
  (labels) => histogram.zero(labels),
  (labels, value) => histogram.observe(labels, value),
 );

export const quietly = <A extends unknown[]>(
 record: (...args: A) => void,
): ((...args: A) => void) => {
 let reported = false;

 return (...args) => {
  try {
   record(...args);
  } catch (error) {
   if (!reported) logger.error('[Metrics] A number could not be recorded:', inspect(error));
   reported = true;
  }
 };
};

export const publishMetrics = async function (
 this: RedisWrapperInterface,
 source: string,
 text: string,
): Promise<void> {
 const key = `metrics:${source}`;
 await this.set(key, text, 'EX', lifetimeSeconds);
 await this.sadd(metricsSourcesKey, key);
};

export const startPublishingMetrics = function (
 this: RedisWrapperInterface,
 source: string,
 read: () => Promise<string>,
): void {
 let writing = false;
 let failing = false;

 const publish = async () => {
  if (writing) return;
  writing = true;

  try {
   await publishMetrics.call(this, source, await read());
   failing = false;
  } catch (error) {
   if (!failing) logger.error('[Metrics] Publishing failed:', String(error));
   failing = true;
  } finally {
   writing = false;
  }
 };

 void publish();
 setInterval(() => void publish(), publishIntervalMs).unref();
};
