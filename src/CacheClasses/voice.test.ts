import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { APIVoiceState } from 'discord-api-types/v10';

import type { RedisWrapperInterface } from '../RedisWrapper.js';

import VoiceCache from './voice.js';

test('apiToR leaves the dispatch payload intact', () => {
 const cache = new VoiceCache({} as RedisWrapperInterface);
 const data = {
  guild_id: '1',
  user_id: '2',
  channel_id: '3',
  member: { user: { id: '2' } },
 } as unknown as APIVoiceState;

 const projected = cache.apiToR(data);

 assert.ok(data.member);
 assert.ok(projected);
 assert.equal('member' in projected, false);
 assert.equal(projected.channel_id, '3');
});
