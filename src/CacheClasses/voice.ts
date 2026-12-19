/* eslint-disable @typescript-eslint/naming-convention */
import type { APIVoiceState } from 'discord-api-types/v10';

import type { RedisWrapperInterface } from '../RedisWrapper.js';

import Cache, { type QueueFn } from './Base/Cache.js';

export type RVoiceState = Omit<APIVoiceState, 'member' | 'guild_id'> & { guild_id: string };

export const RVoiceStateKeys = [
 'guild_id',
 'channel_id',
 'user_id',
 'session_id',
 'deaf',
 'mute',
 'self_deaf',
 'self_mute',
 'self_stream',
 'self_video',
 'suppress',
 'request_to_speak_timestamp',
] as const;

export default class VoiceCache extends Cache<APIVoiceState> {
 public keys = RVoiceStateKeys;

 constructor(redis: RedisWrapperInterface, queueFn?: QueueFn) {
  super(redis, 'voices', queueFn);
 }

 async set(data: APIVoiceState) {
  const rData = this.apiToR(data);
  if (!rData) return false;
  if (!rData.guild_id || !rData.user_id) return false;

  await this.setValue(rData, [rData.guild_id], [rData.guild_id, rData.user_id]);
  return true;
 }

 async get(guildId: string, userId: string) {
  return super.get(guildId, userId);
 }

 apiToR(data: APIVoiceState) {
  if (!data.guild_id) return false;

  const keysNotToCache = Object.keys(data).filter(
   (key): key is keyof typeof data => !this.keys.includes(key as (typeof this.keys)[number]),
  );

  const rData = structuredClone(data);
  keysNotToCache.forEach((k) => delete rData[k]);

  return rData as RVoiceState;
 }
}
