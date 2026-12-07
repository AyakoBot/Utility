import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';

import { decrypt, encrypt } from './crypto.js';

process.env.TOKEN_KEY = crypto.randomBytes(32).toString('base64');

test('decrypt round-trips and rejects a truncated auth tag', () => {
 const value = encrypt('secret');
 assert.equal(decrypt(value), 'secret');

 const [prefix, version, iv, tag, data] = value.split(':');
 const short = Buffer.from(tag, 'base64').subarray(0, 12).toString('base64');
 assert.throws(() => decrypt([prefix, version, iv, short, data].join(':')));
});
