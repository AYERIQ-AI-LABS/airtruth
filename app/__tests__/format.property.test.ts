import fc from 'fast-check';

import i18n from '../src/i18n';
import { ageText, dateText, distanceText } from '../src/format';

const t = i18n.t.bind(i18n);
const style = fc.constantFrom<'short' | 'long'>('short', 'long');

test('property: any finite age reads as text with no NaN, Infinity or placeholder', () => {
  fc.assert(
    fc.property(fc.double({ min: 0, max: 1e7, noNaN: true }), style, (minutes, s) => {
      const text = ageText(t, minutes, s);
      return text.length > 0 && !/NaN|Infinity|undefined|\{\{/.test(text);
    }),
  );
});

test('property: under an hour, the short age names the floored minutes', () => {
  fc.assert(
    fc.property(
      fc.double({ min: 1, max: 59.999, noNaN: true }),
      (minutes) => ageText(t, minutes, 'short') === `${Math.floor(minutes)}\u00a0min\u00a0ago`,
    ),
  );
});

test('property: hours and minutes in the short age add back to the floored age', () => {
  fc.assert(
    fc.property(fc.double({ min: 60, max: 1439.99, noNaN: true }), (minutes) => {
      const m = /^(\d+)\u00a0h(?:\u00a0(\d+)\u00a0min)?\u00a0ago$/.exec(
        ageText(t, minutes, 'short'),
      );
      return m !== null && Number(m[1]) * 60 + Number(m[2] ?? 0) === Math.floor(minutes);
    }),
  );
});

test('property: a distance reads as a positive number of km close to the input', () => {
  fc.assert(
    fc.property(fc.double({ min: 0, max: 5000, noNaN: true }), (km) => {
      const m = /^(\d+(?:\.\d)?)\u00a0km$/.exec(distanceText(t, km));
      if (m === null) return false;
      const shown = Number(m[1]);
      return shown > 0 && Math.abs(shown - km) <= Math.max(0.1, 0.5);
    }),
  );
});

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

test('property: dateText is the IST weekday, day and month of any instant (Task 20, D3)', () => {
  fc.assert(
    fc.property(
      fc.integer({
        min: Date.parse('2020-01-01T00:00:00Z'),
        max: Date.parse('2035-12-31T23:59:59Z'),
      }),
      (ms) => {
        const ist = new Date(ms + 330 * 60_000);
        const want = `${WEEKDAYS[ist.getUTCDay()]} ${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]}`;
        return dateText(t, ms) === want;
      },
    ),
  );
});
