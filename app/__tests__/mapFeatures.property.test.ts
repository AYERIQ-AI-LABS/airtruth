import {
  BAND_COLORS,
  bandFor,
  concentrationsOf,
  hasLocation,
  isStale,
  kindOf,
  subIndex,
  type Station,
} from '@airtruth/aqi';
import fc from 'fast-check';

import { MAP_PARAMS, NO_READING_COLOR, toFeatureCollection } from '../src/map/features';
import { NOW, seen } from '../test/stations';

// Review Focus 3 (A7): a marker's value is the screened sub-index or nothing.
const reading = fc.oneof(
  fc.constant(null),
  fc.constant(undefined),
  fc.double({ min: -50, max: 3500, noNaN: true }),
);
const coord = (max: number) =>
  fc.oneof(
    fc.constant(null),
    fc.constant(0),
    fc.double({ min: -max - 10, max: max + 10, noNaN: true }),
  );

const stationArb: fc.Arbitrary<Station> = fc
  .record({
    id: fc.string({ minLength: 1, maxLength: 6 }),
    provider: fc.constantFrom('cpcb', 'airview', 'oaq', 'airnet', 'aurassure'),
    type: fc.constantFrom('Reference Station', 'Sensor'),
    lat: coord(90),
    lon: coord(180),
    minutesAgo: fc.integer({ min: -60, max: 400 }),
    pm25: reading,
    pm10: reading,
    no2: reading,
    o3: reading,
  })
  .map(({ minutesAgo, ...s }) => ({
    ...s,
    name: `Monitor ${s.id}`,
    city: 'Delhi',
    last_seen: seen(minutesAgo),
  }));

test('one feature per located station, with the screened sub-index, band, colour and opacity', () => {
  fc.assert(
    fc.property(
      fc.array(stationArb, { maxLength: 30 }),
      fc.constantFrom(...MAP_PARAMS),
      (stations, param) => {
        const now = new Date(NOW);
        const located = stations.filter(hasLocation);
        const { features } = toFeatureCollection(stations, param, now);
        expect(features).toHaveLength(located.length);
        features.forEach((f, i) => {
          const s = located[i]!;
          const raw = concentrationsOf(s)[param];
          const p = f.properties;
          expect(f.geometry.coordinates).toEqual([s.lon, s.lat]);
          if (raw == null) {
            expect(p).toMatchObject({ value: null, band: null, color: NO_READING_COLOR });
          } else {
            const value = subIndex(param, raw);
            expect(p.value).toBe(value);
            expect(p.band).toBe(bandFor(value));
            expect(p.color).toBe(BAND_COLORS[bandFor(value)]);
          }
          expect(p.stale).toBe(isStale(s, now));
          expect(p.opacity).toBe(isStale(s, now) ? 0.4 : 1);
          expect(p.kind).toBe(kindOf(s));
          expect(p.id).toBe(`${s.provider}:${s.id}`);
        });
      },
    ),
  );
});
