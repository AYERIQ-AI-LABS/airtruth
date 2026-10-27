import i18n from '../src/i18n';
import {
  ageText,
  clockText,
  concentrationText,
  dateText,
  dateTimeText,
  digestTimeText,
  distanceText,
  hourMinuteText,
  listText,
} from '../src/format';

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

// Task 18, D19: the digest time is the phone's own clock, as the registration's tz.
test.each([
  ['07:30', '7:30 am'],
  ['12:00', '12:00 pm'],
  ['00:15', '12:15 am'],
  ['23:45', '11:45 pm'],
  ['09:05', '9:05 am'],
])('digestTimeText(%s) is %s', (hhmm, text) => {
  expect(digestTimeText(t, hhmm)).toBe(text);
});

test('hourMinuteText is the clock text clockText shows', () => {
  expect(hourMinuteText(t, 13, 0)).toBe('1:00 pm');
  expect(hourMinuteText(t, 0, 0)).toBe('12:00 am');
  expect(clockText(t, Date.parse('2026-10-23T13:00:00+05:30'))).toBe(hourMinuteText(t, 13, 0));
});

// The share card's date line, in IST whatever zone the phone is in (Task 20, D3).
test.each([
  ['2026-12-16T02:10:00Z', 'Wed 16 Dec, 7:40 am'],
  ['2026-10-27T18:29:00Z', 'Tue 27 Oct, 11:59 pm'],
  ['2026-10-27T18:30:00Z', 'Wed 28 Oct, 12:00 am'],
  ['2027-01-01T00:00:00Z', 'Fri 1 Jan, 5:30 am'],
])('dateTimeText(%s) is %s in IST', (iso, text) => {
  expect(dateTimeText(t, Date.parse(iso))).toBe(text);
});

test('dateText is the date part alone', () => {
  expect(dateText(t, Date.parse('2026-12-16T02:10:00Z'))).toBe('Wed 16 Dec');
});
