// The 15-minute cron: morning digests once per local day, threshold pushes
// with hysteresis, and what to say when there is no fresh reading (R4).
import type { StoredRegistration } from './db';

/** A digest is due during this many minutes from its local time. */
export const DIGEST_WINDOW_MINUTES = 15;
/** At least this long between two threshold pushes for one place. */
export const PUSH_GAP_MS = 6 * 3600_000;

const clockFormats = new Map<string, Intl.DateTimeFormat>();

/** The local calendar date (YYYY-MM-DD) and minutes since local midnight in `tz`. */
export function localClock(tz: string, now: Date): { date: string; minutes: number } {
  let format = clockFormats.get(tz);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    clockFormats.set(tz, format);
  }
  const parts = format.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    minutes: Number(part('hour')) * 60 + Number(part('minute')),
  };
}

const toMinutes = (hhmm: string): number =>
  Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * True during the 15 minutes from the digest's local time, unless today's
 * digest was already sent. The modulo carries a window across midnight, so
 * a 23:50 digest fires at the 00:00 tick, dated the new day.
 */
export function isDigestDue(
  reg: Pick<StoredRegistration, 'tz' | 'digestTime' | 'digestEnabled' | 'lastDigestDate'>,
  now: Date,
): boolean {
  if (!reg.digestEnabled) return false;
  const { date, minutes } = localClock(reg.tz, now);
  const sinceDigest = (minutes - toMinutes(reg.digestTime) + 1440) % 1440;
  return sinceDigest < DIGEST_WINDOW_MINUTES && reg.lastDigestDate !== date;
}

/**
 * Whether a place's new band triggers a threshold push. Bands are
 * `bandIndex` values (0 Good … 5 Severe). After a push the place is
 * disarmed until it drops to threshold − 2 (spec §11: a full band below).
 * A crossing held back only by the 6-hour gap returns `recordBand: false`:
 * keeping the old band means it fires at the first tick after the gap
 * instead of being lost until the air drops and crosses again.
 */
export function thresholdDecision(
  prevBand: number | null,
  armed: boolean,
  newBand: number,
  threshold: number,
  lastPushAt: Date | null,
  now: Date,
): { push: boolean; armed: boolean; recordBand: boolean } {
  const crossing = armed && newBand >= threshold && (prevBand === null || prevBand < threshold);
  if (crossing) {
    const gapOk = lastPushAt === null || now.getTime() - lastPushAt.getTime() >= PUSH_GAP_MS;
    return gapOk
      ? { push: true, armed: false, recordBand: true }
      : { push: false, armed: true, recordBand: false };
  }
  return { push: false, armed: armed || newBand <= threshold - 2, recordBand: true };
}
