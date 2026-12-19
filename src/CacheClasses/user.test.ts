import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { APIUser } from 'discord-api-types/v10';

import type { RedisWrapperInterface } from '../RedisWrapper.js';

import UserCache from './user.js';

test('apiToR keeps the primary guild', () => {
 const cache = new UserCache({} as RedisWrapperInterface);
 const primaryGuild = { identity_guild_id: '9', identity_enabled: true, tag: 'AYA', badge: null };

 const projected = cache.apiToR({
  id: '1',
  username: 'u',
  primary_guild: primaryGuild,
 } as unknown as APIUser);

 assert.deepEqual(projected.primary_guild, primaryGuild);
});
