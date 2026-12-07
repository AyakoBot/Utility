import type { RedisWrapperInterface } from './RedisWrapper.js';

export const scheduleMarkerKey = (key: string) => `scheduled:${key}`;
export const scheduleDataKey = (key: string) => `scheduled-data:${key}`;

export const stripScheduleMarkerPrefix = (rawKey: string) => rawKey.replace(/^scheduled:/, '');
export const stripScheduleDataPrefix = (rawKey: string) => rawKey.replace(/^scheduled-data:/, '');

export const armSchedule = async function (
 this: RedisWrapperInterface,
 key: string,
 value: string,
 seconds: number,
) {
 await this.set(scheduleMarkerKey(key), 'true', 'EX', Math.max(1, Math.round(seconds)));
 await this.set(scheduleDataKey(key), value);
};

export const disarmSchedule = async function (this: RedisWrapperInterface, key: string) {
 await this.del(scheduleMarkerKey(key), scheduleDataKey(key));
};

export const isScheduleArmed = async function (this: RedisWrapperInterface, key: string) {
 return (await this.expiretime(scheduleMarkerKey(key))) > 0;
};

export const scanScheduleDataKeys = async function (
 this: RedisWrapperInterface,
 match: string,
): Promise<string[]> {
 const keys: string[] = [];
 let cursor = '0';

 do {
  const res = (await this.call('SCAN', cursor, 'MATCH', match, 'COUNT', 200)) as [string, string[]];
  const [next, batch] = res;
  cursor = next;
  keys.push(...batch);
 } while (cursor !== '0');

 return [...new Set(keys)];
};

export const setScheduleData = async function (
 this: RedisWrapperInterface,
 key: string,
 value: string,
) {
 await this.set(scheduleDataKey(key), value);
};

export const claimSchedule = async function (
 this: RedisWrapperInterface,
 key: string,
): Promise<string | null> {
 const value = await this.get(scheduleDataKey(key));
 if (value === null) return null;

 return (await this.del(scheduleMarkerKey(key), scheduleDataKey(key))) > 0 ? value : null;
};
