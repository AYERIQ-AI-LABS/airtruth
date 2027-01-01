import i18n from '../src/i18n';

import { BANDS, dayPeriod, istClock, type BestWindow, type DayPeriod } from '@airtruth/aqi';
import fc from 'fast-check';

import { aqiText, averageText, formatTime, windowCopy } from '../src/trend/copy';
import { ist } from '../test/trendFixtures';

const t = i18n.t.bind(i18n);
const MIN = 60_000;

const window = (start: Date, end: Date, band: BestWindow['band'] = 'moderate'): BestWindow => ({
  start,
  end,
  meanAqi: 150,
  band,
});

describe('formatTime (D14)', () => {
  test.each([
    ['00:00', '12 am'],
    ['00:15', '12:15 am'],
    ['07:00', '7 am'],
    ['12:00', '12 pm'],
    ['13:00', '1 pm'],
    ['16:15', '4:15 pm'],
    ['23:45', '11:45 pm'],
  ])('%s IST reads %s', (hhmm, text) => {
    expect(formatTime(ist(hhmm), t)).toBe(text);
  });

  test('any instant reads as its IST hour on a 12-hour clock', () => {
    fc.assert(
      fc.property(fc.integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2035, 0, 1) }), (ms) => {
        const at = new Date(ms);
        const text = formatTime(at, t);
        const m = /^(1[0-2]|[1-9])(?::([0-5]\d))? (am|pm)$/.exec(text);
        expect(m).not.toBeNull();
        const { hour, minute } = istClock(at);
        const h12 = Number(m![1]);
        expect((h12 % 12) + (m![3] === 'pm' ? 12 : 0)).toBe(hour);
        expect(Number(m![2] ?? 0)).toBe(minute);
        // The minutes appear only when they are not zero.
        expect(m![2] === undefined).toBe(minute === 0);
      }),
    );
  });
});

describe('aqiText and averageText (D14)', () => {
  test('a capped reading is "500+", any other its number', () => {
    expect(aqiText({ aqi: 500, capped: true }, t)).toBe('500+');
    expect(aqiText({ aqi: 500, capped: false }, t)).toBe('500');
    expect(aqiText({ aqi: 186, capped: false }, t)).toBe('186');
  });

  test('the average is "500+" only when every reading is capped', () => {
    const capped = { aqi: 500, capped: true };
    const not = { aqi: 480, capped: false };
    expect(averageText([capped, capped], 500, t)).toBe('500+');
    expect(averageText([capped, not], 490, t)).toBe('490');
    expect(averageText([], 0, t)).toBe('0');
  });
});

/** The card's sentence as plain text: the translated key with the bold tags removed. */
const sentence = (copy: ReturnType<typeof windowCopy>) =>
  t(copy.key, copy.values).replace(/<\/?b>/g, '');
const boldPart = (copy: ReturnType<typeof windowCopy>) =>
  /<b>(.*?)<\/b>/.exec(t(copy.key, copy.values))?.[1];

describe('windowCopy (D5, D6, D15; review item 10)', () => {
  const now = ist('23:50');

  test('the fixture day reads as the master plan’s sentence, with the span in bold', () => {
    const copy = windowCopy(window(ist('13:00'), ist('16:00')), ist('16:15'), now, t);
    expect(copy.title).toBe('Best window today');
    expect(copy.key).toBe('trend.window.sentence');
    expect(sentence(copy)).toBe(
      '1 pm to 4 pm, when it dipped to Moderate. It climbs sharply after 4:15 pm. Plan outdoor time for early afternoon.',
    );
    expect(boldPart(copy)).toBe('1 pm to 4 pm');
  });

  test('no climb sentence when nothing climbs', () => {
    const copy = windowCopy(window(ist('13:00'), ist('16:00')), null, now, t);
    expect(sentence(copy)).toBe(
      '1 pm to 4 pm, when it dipped to Moderate. Plan outdoor time for early afternoon.',
    );
  });

  test('a night window keeps the climb but leaves out "Plan outdoor time" (owner, D5)', () => {
    const start = ist('22:00', '2026-10-22');
    const copy = windowCopy(window(start, ist('01:00')), ist('01:15'), ist('09:00'), t);
    expect(copy.title).toBe('Best window yesterday');
    expect(sentence(copy)).toBe(
      '10 pm to 1 am, when it dipped to Moderate. It climbs sharply after 1:15 am.',
    );
    const quiet = windowCopy(window(start, ist('01:00')), null, ist('09:00'), t);
    expect(sentence(quiet)).toBe('10 pm to 1 am, when it dipped to Moderate.');
  });

  test.each([
    ['poor', 'Poor'],
    ['very_poor', 'Very Poor'],
    ['severe', 'Severe'],
  ] as const)('a %s window never suggests outdoor time (owner, 17 December)', (band, name) => {
    const day = window(ist('14:30'), ist('16:15'), band);
    expect(sentence(windowCopy(day, ist('17:15'), now, t))).toBe(
      `2:30 pm to 4:15 pm, when it dipped to ${name}. It climbs sharply after 5:15 pm.`,
    );
    expect(sentence(windowCopy(day, null, now, t))).toBe(
      `2:30 pm to 4:15 pm, when it dipped to ${name}.`,
    );
  });

  test('names the band in words', () => {
    const copy = windowCopy(window(ist('06:00'), ist('09:00'), 'very_poor'), null, now, t);
    expect(sentence(copy)).toContain('dipped to Very Poor.');
  });

  const PHRASES: Record<DayPeriod, string | null> = {
    morning: 'the morning',
    early_afternoon: 'early afternoon',
    afternoon: 'the afternoon',
    evening: 'the evening',
    night: null,
  };

  test('for any window in the last 24 hours: the span, the period and the day are right', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 24 * 60 - 1 }),
        fc.integer({ min: 105, max: 600 }),
        fc.option(fc.integer({ min: 15, max: 300 }), { nil: null }),
        fc.constantFrom<BestWindow['band']>(...BANDS.map((b) => b.band)),
        (startAgo, length, climbAfter, band) => {
          const start = new Date(now.getTime() - startAgo * MIN);
          const end = new Date(start.getTime() + length * MIN);
          const climb = climbAfter === null ? null : new Date(end.getTime() + climbAfter * MIN);
          const copy = windowCopy(window(start, end, band), climb, now, t);
          const text = sentence(copy);
          expect(boldPart(copy)).toBe(`${formatTime(start, t)} to ${formatTime(end, t)}`);
          expect(text.startsWith(`${formatTime(start, t)} to ${formatTime(end, t)}, when`)).toBe(
            true,
          );
          const indoors = ['poor', 'very_poor', 'severe'].includes(band);
          const phrase = indoors ? null : PHRASES[dayPeriod(start)];
          if (phrase === null) expect(text).not.toContain('Plan outdoor time');
          else expect(text.endsWith(`Plan outdoor time for ${phrase}.`)).toBe(true);
          expect(text.includes('It climbs sharply after')).toBe(climb !== null);
          if (climb) expect(text).toContain(`after ${formatTime(climb, t)}.`);
          const sameDay = istClock(start).day === istClock(now).day;
          expect(copy.title).toBe(sameDay ? 'Best window today' : 'Best window yesterday');
          expect(text).not.toMatch(/\{\{|undefined|NaN/);
        },
      ),
    );
  });
});
