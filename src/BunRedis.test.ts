import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';

type Send = (method: string) => Promise<unknown>;

const bun = { sends: [] as Send[], created: 0 };
(globalThis as { bunStub?: typeof bun }).bunStub = bun;

const source = `
 export class RedisClient {
  constructor() {
   const { bunStub } = globalThis;
   this.send = bunStub.sends[Math.min(bunStub.created, bunStub.sends.length - 1)];
   bunStub.created += 1;
  }
  close() {}
 }
`;

registerHooks({
 resolve: (specifier, context, next) =>
  (specifier === 'bun' ? { url: 'stub:bun', shortCircuit: true } : next(specifier, context)),
 load: (url, context, next) =>
  (url === 'stub:bun' ? { format: 'module', source, shortCircuit: true } : next(url, context)),
});

const { BunRedisWrapper } = await import('./BunRedis.js');

const failing =
 (message: string): Send =>
 async () => {
  throw new Error(message);
 };
const working: Send = async (method) => method;

beforeEach(() => {
 bun.created = 0;
});

for (const message of ['Connection has failed', 'Connection timeout reached after 10000ms']) {
 test(`a client that gave up is replaced: ${message}`, async () => {
  bun.sends = [failing(message), working];
  const redis = new BunRedisWrapper();

  assert.equal(await redis.publish('channel', 'message'), 'PUBLISH');
  assert.equal(await redis.get('key'), 'GET');
  assert.equal(bun.created, 2);
 });
}

test('a refused command is not a lost connection', async () => {
 bun.sends = [failing('WRONGTYPE Operation against a key'), working];
 const redis = new BunRedisWrapper();

 await assert.rejects(redis.get('key'), /WRONGTYPE/);
 assert.equal(bun.created, 1);
});

test('a failed database choice does not block the queue', { timeout: 3000 }, async () => {
 bun.sends = [failing('Connection has failed'), working];
 const redis = new BunRedisWrapper({ db: 1 });

 assert.equal(await redis.get('key'), 'GET');
 assert.equal(bun.created, 2);
});
