import assert from 'node:assert/strict';
import { test } from 'node:test';

import userLink from './userLink.js';

test('a user id is shown in backticks and links to the profile', () => {
 assert.equal(userLink('123'), '[`123`](https://discord.com/users/123)');
});
