import type { AqiResult, Band, CityGroup, Station } from '@airtruth/aqi';

import i18n from '../src/i18n';
import { BUNDLED_PROVIDERS } from '../src/api/providers';
import type { NowCommon, NowState } from '../src/hooks/useNowReading';
import { canShare, firstSentence, shareContent } from '../src/share/content';
import { cityPlace, HOME, silent, station } from '../test/stations';

const t = i18n.t.bind(i18n);
const common: NowCommon = { offline: false, failedProviders: [], fetchedAt: 0 };
/** 7:40 am IST on Wednesday 16 December 2026. */
const READ_AT = '2026-12-16T07:40:00+05:30';

function aqi(value: number, band: Band, over: Partial<AqiResult> = {}): AqiResult {
  return {
    aqi: value,
    band,
    dominant: 'pm25',
    capped: false,
    complete: true,
    subIndices: {},
    ...over,
  };
}

function reading(s: Station, result: AqiResult, ageMinutes = 14): NowState {
  return {
    kind: 'reading',
    place: null,
    station: s,
    stationKind: 'reference',
    at: HOME,
    distanceKm: 1.8,
    aqi: result,
    ageMinutes,
    stale: false,
    ...common,
  };
}

function city(stations: Station[], average: AqiResult | null): NowState {
  const group: CityGroup = {
    city: 'Delhi',
    centroid: HOME,
    stations: stations as CityGroup['stations'],
  };
  return {
    kind: 'city',
    place: cityPlace('Delhi', HOME),
    city: 'Delhi',
    group,
    average: average
      ? { aqi: average, count: stations.length, min: 0, max: 0, maxCapped: false }
      : null,
    ageMinutes: 30,
    ...common,
  };
}

const crri = () =>
  station({ name: 'CRRI Mathura Road', city: 'Delhi', provider: 'cpcb', last_seen: READ_AT });
const content = (state: NowState) => shareContent(t, state, BUNDLED_PROVIDERS);

test('a station reading', () => {
  expect(content(reading(crri(), aqi(412, 'severe')))).toEqual({
    name: 'CRRI Mathura Road, Delhi',
    when: 'Wed 16 Dec, 7:40 am',
    aqi: '412',
    band: 'severe',
    bandName: 'Severe',
    partial: false,
    headline: 'Avoid outdoor physical activities.',
    networks: 'OAQ, CPCB',
    text: 'CRRI Mathura Road, Delhi: AQI 412 (Severe) at Wed 16 Dec, 7:40 am. Avoid outdoor physical activities. Shared via AirTruth, data by OAQ.',
  });
});

test('a name that already has the city stays as it is', () => {
  const s = station({ name: 'Lajpat Nagar, Delhi - DPCC', city: 'Delhi', last_seen: READ_AT });
  expect(content(reading(s, aqi(412, 'severe')))?.name).toBe('Lajpat Nagar, Delhi - DPCC');
});

test('an empty city gives the name alone', () => {
  const s = station({ name: 'Sector 62', city: '', last_seen: READ_AT });
  expect(content(reading(s, aqi(412, 'severe')))?.name).toBe('Sector 62');
});

test('a capped reading says 500+', () => {
  const c = content(reading(crri(), aqi(500, 'severe', { capped: true })));
  expect(c?.aqi).toBe('500+');
  expect(c?.text).toContain('AQI 500+');
});

test('a partial reading says so', () => {
  const c = content(reading(crri(), aqi(412, 'severe', { complete: false })));
  expect(c?.partial).toBe(true);
  expect(c?.text).toContain('(Severe, partial reading)');
});

test('a city average', () => {
  const early = station({ provider: 'cpcb', last_seen: '2026-12-16T07:10:00+05:30' });
  const late = station({ provider: 'aurassure', last_seen: READ_AT });
  const c = content(city([late, early], aqi(338, 'very_poor')));
  expect(c?.name).toBe('Delhi (city average)');
  expect(c?.networks).toBe('OAQ, CPCB, Aurassure');
  expect(c?.when).toBe('Wed 16 Dec, 7:10 am');
});

test('a city credits only the networks in its average', () => {
  const on = station({ provider: 'cpcb', last_seen: READ_AT });
  const quiet = silent({ provider: 'aurassure', last_seen: READ_AT });
  expect(content(city([on, quiet], aqi(338, 'very_poor')))?.networks).toBe('OAQ, CPCB');
});

const nothing: [string, NowState][] = [
  ['loading', { kind: 'loading' }],
  ['denied', { kind: 'denied', reason: 'denied', canAskAgain: true }],
  ['error', { kind: 'error', message: 'errors.noData' }],
  [
    'no_reading',
    {
      kind: 'no_reading',
      place: null,
      station: crri(),
      at: HOME,
      distanceKm: 1,
      ageMinutes: 5,
      ...common,
    },
  ],
  ['no_monitor', { kind: 'no_monitor', place: null, at: HOME, nearestCity: null, ...common }],
  ['a city with no average', city([crri()], null)],
  ['a reading with no readable time', reading(crri(), aqi(412, 'severe'), Infinity)],
];

test.each(nothing)('nothing honest to share: %s', (_name, state) => {
  expect(content(state)).toBeNull();
  expect(canShare(state)).toBe(false);
});

test('a station reading and a city average can be shared', () => {
  expect(canShare(reading(crri(), aqi(412, 'severe')))).toBe(true);
  expect(canShare(city([crri()], aqi(338, 'very_poor')))).toBe(true);
});

test.each([
  [
    'Avoid outdoor physical exertion. Stay indoors where you can.',
    'Avoid outdoor physical exertion.',
  ],
  ['No special precautions.', 'No special precautions.'],
  ['PM2.5 is high. Stay in.', 'PM2.5 is high.'],
])('firstSentence(%s)', (s, want) => {
  expect(firstSentence(s)).toBe(want);
});
