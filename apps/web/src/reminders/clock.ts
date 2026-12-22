import { epochDay, fromEpochDay, pad2 } from '@sun/core';

const MINUTES_PER_DAY = 1440;

/** Device-local wall-clock minute, on the same scale as `startMinute` from @sun/core. */
export function civilMinuteNow(now: Date = new Date()): number {
  const iso = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  return epochDay(iso) * MINUTES_PER_DAY + now.getHours() * 60 + now.getMinutes();
}

/** Epoch milliseconds of a device-local wall-clock minute. */
export function epochMsOfCivilMinute(minute: number): number {
  const day = Math.floor(minute / MINUTES_PER_DAY);
  const [y, m, d] = fromEpochDay(day).split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 0, minute - day * MINUTES_PER_DAY).getTime();
}
