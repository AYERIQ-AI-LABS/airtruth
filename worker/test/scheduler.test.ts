import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { isDigestDue, localClock, PUSH_GAP_MS, thresholdDecision } from '../src/scheduler';

const at = (iso: string) => new Date(iso);
const kolkata = (digestTime: string, lastDigestDate: string | null = null) => ({
  tz: 'Asia/Kolkata',
  digestTime,
  digestEnabled: true,
  lastDigestDate,
});

describe('localClock', () => {
  test('gives the local date and minutes in Asia/Kolkata and America/New_York', () => {
    const t = at('2026-10-24T19:00:00Z');
    expect(localClock('Asia/Kolkata', t)).toEqual({ date: '2026-10-25', minutes: 30 });
    expect(localClock('America/New_York', t)).toEqual({ date: '2026-10-24', minutes: 900 });
  });
});

describe('isDigestDue', () => {
  test('true at 07:30–07:44 Asia/Kolkata, false at 07:45, false when already sent today', () => {
    const reg = kolkata('07:30');
    expect(isDigestDue(reg, at('2026-10-25T07:29:00+05:30'))).toBe(false);
    expect(isDigestDue(reg, at('2026-10-25T07:30:00+05:30'))).toBe(true);
    expect(isDigestDue(reg, at('2026-10-25T07:44:00+05:30'))).toBe(true);
    expect(isDigestDue(reg, at('2026-10-25T07:45:00+05:30'))).toBe(false);
    expect(isDigestDue(kolkata('07:30', '2026-10-25'), at('2026-10-25T07:30:00+05:30'))).toBe(
      false,
    );
  });

  test('a 00:05 digest fires once across the midnight boundary', () => {
    expect(isDigestDue(kolkata('00:05'), at('2026-10-24T23:55:00+05:30'))).toBe(false);
    expect(isDigestDue(kolkata('00:05'), at('2026-10-25T00:05:00+05:30'))).toBe(true);
    const sent = kolkata('00:05', '2026-10-25');
    expect(isDigestDue(sent, at('2026-10-25T00:20:00+05:30'))).toBe(false);
    expect(isDigestDue(sent, at('2026-10-26T00:05:00+05:30'))).toBe(true);
  });

  test('a 23:50 digest fires at the 00:00 tick, dated the new day', () => {
    const reg = kolkata('23:50');
    expect(isDigestDue(reg, at('2026-10-25T23:45:00+05:30'))).toBe(false);
    expect(isDigestDue(reg, at('2026-10-26T00:00:00+05:30'))).toBe(true);
    expect(localClock('Asia/Kolkata', at('2026-10-26T00:00:00+05:30')).date).toBe('2026-10-26');
  });

  test('is false when the digest is off', () => {
    const off = { ...kolkata('07:30'), digestEnabled: false };
    expect(isDigestDue(off, at('2026-10-25T07:30:00+05:30'))).toBe(false);
  });

  test('fires exactly once on each of two local days, whatever the digest time', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 23 }), fc.integer({ min: 0, max: 59 }), (h, m) => {
        const reg = kolkata(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
        const start = at('2026-10-25T00:00:00+05:30').getTime();
        const dates: string[] = [];
        for (let i = 0; i < 192; i++) {
          const t = new Date(start + i * 15 * 60_000);
          if (isDigestDue(reg, t)) {
            const { date } = localClock(reg.tz, t);
            dates.push(date);
            reg.lastDigestDate = date;
          }
        }
        expect(dates).toHaveLength(2);
        expect(new Set(dates).size).toBe(2);
      }),
    );
  });

  test('fall-back: a 01:30 digest in America/New_York fires once on 2026-11-01', () => {
    const reg = {
      tz: 'America/New_York',
      digestTime: '01:30',
      digestEnabled: true,
      lastDigestDate: null as string | null,
    };
    // 01:30 EDT is 05:30Z; 01:30 EST is 06:30Z.
    expect(isDigestDue(reg, at('2026-11-01T05:30:00Z'))).toBe(true);
    reg.lastDigestDate = localClock(reg.tz, at('2026-11-01T05:30:00Z')).date;
    expect(isDigestDue(reg, at('2026-11-01T06:30:00Z'))).toBe(false);
  });

  test('spring-forward: a 02:30 digest in America/New_York does not fire on 2026-03-08', () => {
    const dueOn = (digestTime: string) => {
      const reg = { tz: 'America/New_York', digestTime, digestEnabled: true, lastDigestDate: null };
      const start = at('2026-03-08T05:00:00Z').getTime(); // 00:00 EST
      let due = 0;
      for (let i = 0; i < 96; i++) {
        const t = new Date(start + i * 15 * 60_000);
        if (localClock(reg.tz, t).date === '2026-03-08' && isDigestDue(reg, t)) due++;
      }
      return due;
    };
    expect(dueOn('02:30')).toBe(0);
    // Control: a time that exists that day fires once.
    expect(dueOn('03:00')).toBe(1);
  });
});

describe('thresholdDecision', () => {
  const H = 3600_000;

  test('pushes on upward crossing, not again until re-armed at threshold-2', () => {
    let prev: number | null = null;
    let armed = true;
    let lastPush: Date | null = null;
    const pushes: number[] = [];
    [3, 4, 3, 4, 2, 4].forEach((band, i) => {
      const now = new Date(Date.UTC(2026, 9, 25) + i * 7 * H);
      const d = thresholdDecision(prev, armed, band, 4, lastPush, now);
      if (d.push) {
        pushes.push(i + 1);
        lastPush = now;
      }
      armed = d.armed;
      if (d.recordBand) prev = band;
    });
    expect(pushes).toEqual([2, 6]);
  });

  test('honours the 6-hour minimum gap, deferring rather than dropping', () => {
    const pushedAt = new Date(Date.UTC(2026, 9, 25, 1));
    const early = new Date(pushedAt.getTime() + PUSH_GAP_MS - 60_000);
    expect(thresholdDecision(2, true, 4, 4, pushedAt, early)).toEqual({
      push: false,
      armed: true,
      recordBand: false,
    });
    const onTime = new Date(pushedAt.getTime() + PUSH_GAP_MS);
    expect(thresholdDecision(2, true, 4, 4, pushedAt, onTime)).toEqual({
      push: true,
      armed: false,
      recordBand: true,
    });
  });

  test('the first observation above the threshold pushes; at or below it does not', () => {
    const now = new Date(Date.UTC(2026, 9, 25));
    expect(thresholdDecision(null, true, 4, 4, null, now).push).toBe(true);
    expect(thresholdDecision(null, true, 3, 4, null, now)).toEqual({
      push: false,
      armed: true,
      recordBand: true,
    });
  });

  test('re-arms at threshold - 2 and stays disarmed above it', () => {
    const now = new Date(Date.UTC(2026, 9, 25));
    expect(thresholdDecision(4, false, 3, 4, null, now)).toEqual({
      push: false,
      armed: false,
      recordBand: true,
    });
    expect(thresholdDecision(3, false, 2, 4, null, now).armed).toBe(true);
  });
});
