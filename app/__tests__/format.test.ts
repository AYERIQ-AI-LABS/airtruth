import i18n from '../src/i18n';
import { ageText, clockText, concentrationText, distanceText, listText } from '../src/format';

const t = i18n.t.bind(i18n);
/** The visible forms use no-break spaces (Task 15 device check, F5). */
const nb = (text: string) => text.replace(/ /g, '\u00a0');

test.each([
  [0, 'just now'],
  [0.4, 'just now'],
  [1, '1 min ago'],
  [14.9, '14 min ago'],
  [59.99, '59 min ago'],
  [60, '1 h ago'],
  [120, '2 h ago'],
  [160, '2 h 40 min ago'],
  [1439, '23 h 59 min ago'],
  [1440, '1 d ago'],
  [4320 + 600, '3 d ago'],
])('ageText(%d, short) is %s', (minutes, text) => {
  expect(ageText(t, minutes, 'short')).toBe(nb(text));
});

test.each([
  [0.2, 'just now'],
  [1, '1 minute ago'],
  [14, '14 minutes ago'],
  [60, '1 hour ago'],
  [65, '1 hour 5 minutes ago'],
  [121, '2 hours 1 minute ago'],
  [1440, '1 day ago'],
  [3000, '2 days ago'],
])('ageText(%d, long) is %s', (minutes, text) => {
  expect(ageText(t, minutes, 'long')).toBe(text);
});

// Task 13: ageMinutes is Infinity for a future last_seen. Never render a number for it.
test.each([Infinity, -Infinity, NaN, -5, null])('ageText(%s) is "time unclear"', (minutes) => {
  expect(ageText(t, minutes, 'short')).toBe(nb('time unclear'));
  expect(ageText(t, minutes, 'long')).toBe('time unclear');
});

test.each([
  [0, '0.1 km'],
  [0.04, '0.1 km'],
  [0.6, '0.6 km'],
  [1.84, '1.8 km'],
  [9.94, '9.9 km'],
  [9.96, '10 km'],
  [96.4, '96 km'],
  [1086.2, '1086 km'],
])('distanceText(%d) is %s', (km, text) => {
  expect(distanceText(t, km)).toBe(nb(text));
});

// The IST wall clock, whatever zone the phone is in, as Trend shows (Task 17 D4, Task 14 D16).
test.each([
  ['2026-10-26T01:44:00Z', '7:14 am'],
  ['2026-10-26T08:05:00Z', '1:35 pm'],
  ['2026-10-25T18:35:00Z', '12:05 am'],
  ['2026-10-26T06:30:00Z', '12:00 pm'],
  ['2026-10-26T18:29:00Z', '11:59 pm'],
])('clockText(%s) is %s in IST', (iso, text) => {
  expect(clockText(t, Date.parse(iso))).toBe(text);
});

test.each([
  ['pm25', 296.4, '296 µg/m³'],
  ['pm10', 448, '448 µg/m³'],
  ['co', 1.26, '1.3 mg/m³'],
  ['no2', 0.4, '0 µg/m³'],
] as const)('concentrationText(%s, %d) is %s', (p, v, text) => {
  expect(concentrationText(t, p, v)).toBe(text);
});

test.each([
  [[], ''],
  [['CPCB'], 'CPCB'],
  [['CPCB', 'AirView+'], 'CPCB and AirView+'],
  [['CPCB', 'AirView+', 'Airnet'], 'CPCB, AirView+ and Airnet'],
])('listText(%j) is %s', (items, text) => {
  expect(listText(t, items)).toBe(text);
});

// Device check F5: at the largest font a line breaks only between parts (" · "),
// never inside an age or a distance, so the visible forms use no-break spaces.
// Screen-reader (long) forms keep plain spaces.
test('short ages and distances hold together with no-break spaces', () => {
  const NB = ' ';
  expect(ageText(t, 102, 'short')).toBe(`1${NB}h${NB}42${NB}min${NB}ago`);
  expect(ageText(t, 57, 'short')).toBe(`57${NB}min${NB}ago`);
  expect(ageText(t, 0, 'short')).toBe(`just${NB}now`);
  expect(ageText(t, Infinity, 'short')).toBe(`time${NB}unclear`);
  expect(distanceText(t, 19.2)).toBe(`19${NB}km`);
  expect(ageText(t, 102, 'long')).toBe('1 hour 42 minutes ago');
});
