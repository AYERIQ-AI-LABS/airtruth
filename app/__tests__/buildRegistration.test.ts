import { RegistrationSchema } from '@airtruth/aqi';

import { buildRegistration, deviceTimeZone } from '../src/alerts/registration';
import type { Place } from '../src/store/places';

// Task 19: what the app sends to PUT /v1/alerts/:installId (master plan § Task 19,
// Task 8 D7, plan D8).
const settings = { digestEnabled: true, digestTime: '07:30', thresholdBand: 'very_poor' } as const;
const TOKEN = 'ExponentPushToken[abc]';
const CONSENT = '2026-10-31T06:00:00.000Z';
const base = { createdAt: 0 };

const build = (places: Place[]) =>
  buildRegistration(settings, places, 'Asia/Kolkata', CONSENT, TOKEN);

test('settings, token, tz and consent are carried as given', () => {
  expect(build([])).toEqual({
    pushToken: TOKEN,
    tz: 'Asia/Kolkata',
    digestTime: '07:30',
    digestEnabled: true,
    thresholdBand: 'very_poor',
    places: [],
    consentAt: CONSENT,
  });
});

test('points are rounded to 3 decimals', () => {
  const [p] = build([
    {
      ...base,
      key: 'home',
      name: 'Home',
      alerts: true,
      kind: 'point',
      lat: 28.61394,
      lon: 77.20905,
    },
  ]).places;
  expect(p).toEqual({
    key: 'home',
    name: 'Home',
    alerts: true,
    kind: 'point',
    lat: 28.614,
    lon: 77.209,
  });
});

test('a station place carries provider and stationId, no coordinates', () => {
  const [p] = build([
    {
      ...base,
      key: 'st',
      name: 'Anand Vihar',
      alerts: false,
      kind: 'station',
      provider: 'cpcb',
      stationId: 'site_301',
      lat: 28.65,
      lon: 77.31,
    },
  ]).places;
  expect(p).toEqual({
    key: 'st',
    name: 'Anand Vihar',
    alerts: false,
    kind: 'station',
    provider: 'cpcb',
    stationId: 'site_301',
  });
});

test('a city place becomes a point at its centroid (D8)', () => {
  const [p] = build([
    {
      ...base,
      key: 'blr',
      name: 'Bengaluru',
      alerts: true,
      kind: 'city',
      city: 'Bengaluru',
      lat: 12.97159,
      lon: 77.59456,
    },
  ]).places;
  expect(p).toEqual({
    key: 'blr',
    name: 'Bengaluru',
    alerts: true,
    kind: 'point',
    lat: 12.972,
    lon: 77.595,
  });
});

test('every place is sent with its own alerts flag, in the store order', () => {
  const reg = build([
    { ...base, key: 'a', name: 'A', alerts: false, kind: 'point', lat: 1, lon: 1 },
    { ...base, key: 'b', name: 'B', alerts: true, kind: 'point', lat: 2, lon: 2 },
  ]);
  expect(reg.places.map((p) => [p.key, p.alerts])).toEqual([
    ['a', false],
    ['b', true],
  ]);
  expect(RegistrationSchema.safeParse(reg).success).toBe(true);
});

test('deviceTimeZone keeps an IANA zone and falls back to Asia/Kolkata otherwise (D18)', () => {
  expect(deviceTimeZone(() => 'Europe/London')).toBe('Europe/London');
  expect(deviceTimeZone(() => '+05:30')).toBe('Asia/Kolkata');
  expect(deviceTimeZone(() => undefined)).toBe('Asia/Kolkata');
});
