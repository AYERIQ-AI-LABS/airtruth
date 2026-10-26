import { computeAqi } from '@airtruth/aqi';

import { resolvePlaceReading } from '../src/hooks/useNowReading';
import i18n from '../src/i18n';
import type { Place } from '../src/store/places';
import { placeDetail, placeRowLabel, placeSummary, placeTitle } from '../src/places/text';
import {
  cityPlace,
  HOME,
  northOf,
  NOW,
  pointPlace,
  seen,
  silent,
  snap,
  station,
  stationPlace,
} from '../test/stations';

const t = i18n.t.bind(i18n);
/** Ages and distances hold together with no-break spaces (device check F5). */
const nb = (text: string) => text.replace(/ /g, ' ');
const now = new Date(NOW);

// Severe from PM2.5 278.7, 14 minutes old, 1.8 km north of HOME.
const crri = station({
  name: 'CRRI Mathura Road',
  ...northOf(HOME, 1.8),
  pm25: 278.7,
  last_seen: seen(14),
});
const severe = computeAqi({ pm25: 278.7 })!;
const n = String(severe.aqi);
const at = (stations: Parameters<typeof snap>[0], place: Place | null) =>
  place
    ? resolvePlaceReading(place, snap(stations), HOME, now)
    : resolvePlaceReading(null, snap(stations), HOME, now);

test('a reading: band, distance and age; the summary carries the AQI and monitor', () => {
  const r = at([crri], pointPlace(HOME, 'Home'));
  expect(placeSummary(r)).toEqual({ aqi: severe, ageMinutes: 14, monitor: 'CRRI Mathura Road' });
  expect(placeDetail(t, r)).toBe(`Severe · ${nb('1.8 km')} · ${nb('14 min ago')}`);
  expect(placeTitle(t, 'Home', r)).toBe('Home · CRRI Mathura Road');
  expect(placeRowLabel(t, 'Home', r, true)).toBe(
    `Home, AQI ${n}, Severe, 14 minutes ago, alerts on`,
  );
  expect(placeRowLabel(t, 'Home', r, false)).toMatch(/, alerts off$/);
});

test('the current location is titled with its monitor and has no alerts state', () => {
  const r = at([crri], null);
  expect(placeTitle(t, 'Current location', r)).toBe('Current location · CRRI Mathura Road');
  expect(placeRowLabel(t, 'Current location', r)).toBe(
    `Current location, AQI ${n}, Severe, 14 minutes ago`,
  );
});

test('a station place keeps its own name and the user’s distance', () => {
  const r = at([crri], stationPlace(crri));
  expect(placeTitle(t, 'CRRI Mathura Road', r)).toBe('CRRI Mathura Road');
  expect(placeDetail(t, r)).toBe(`Severe · ${nb('1.8 km')} · ${nb('14 min ago')}`);
});

test('a stale reading says the monitor may be down', () => {
  const old = station({ name: 'Old', pm25: 278.7, last_seen: seen(100) });
  expect(placeDetail(t, at([old], stationPlace(old)))).toBe(
    `Severe · ${nb('0.1 km')} · ${nb('1 h 40 min ago')} · monitor may be down`,
  );
});

test('a future-dated reading shows no number of minutes', () => {
  const ahead = station({ name: 'Ahead', pm25: 278.7, last_seen: seen(-120) });
  const r = at([ahead], stationPlace(ahead));
  expect(placeDetail(t, r)).not.toMatch(/Infinity|NaN|\d+ min/);
  expect(placeRowLabel(t, 'Ahead', r, false)).not.toMatch(/Infinity|NaN/);
});

test('a city: its average, band and age; without one, "No current reading"', () => {
  const r = at([crri], cityPlace('Delhi', HOME));
  // A city mean has no per-pollutant sub-indices (cityAverage), so compare the AQI.
  expect(placeSummary(r).aqi?.aqi).toBe(severe.aqi);
  expect(placeSummary(r).monitor).toBeNull();
  expect(placeDetail(t, r)).toBe(`City average · Severe · ${nb('14 min ago')}`);
  const none = at([crri], cityPlace('Pune', { lat: 18.52, lon: 73.85 }));
  expect(placeSummary(none)).toEqual({ aqi: null, ageMinutes: null, monitor: null });
  expect(placeDetail(t, none)).toBe('No current reading');
  expect(placeRowLabel(t, 'Pune', none, false)).toBe('Pune, no reading, alerts off');
});

test('no reading and no monitor never show a number', () => {
  const quiet = silent({ name: 'Quiet' });
  const r = at([quiet], pointPlace(HOME, 'Home'));
  expect(placeSummary(r).aqi).toBeNull();
  expect(placeDetail(t, r)).toBe('No reading');
  expect(placeTitle(t, 'Home', r)).toBe('Home · Quiet');
  const nothing = at([station({ ...northOf(HOME, 300) })], pointPlace(HOME, 'Home'));
  expect(placeDetail(t, nothing)).toBe('No monitor within 25 km');
  expect(placeTitle(t, 'Home', nothing)).toBe('Home');
});
