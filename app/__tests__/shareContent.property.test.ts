import { BANDS, type AqiResult } from '@airtruth/aqi';
import fc from 'fast-check';

import i18n from '../src/i18n';
import { BUNDLED_PROVIDERS } from '../src/api/providers';
import type { NowState } from '../src/hooks/useNowReading';
import { shareContent } from '../src/share/content';
import { aqiNumber, bandName } from '../src/now/text';
import { HOME, station } from '../test/stations';

const t = i18n.t.bind(i18n);

test('property: any reading shares a text that names it honestly and ends with the attribution', () => {
  const s = station({
    name: 'CRRI Mathura Road',
    city: 'Delhi',
    last_seen: '2026-12-16T07:40:00+05:30',
  });
  fc.assert(
    fc.property(
      fc.constantFrom(...BANDS.map((b) => b.band)),
      fc.integer({ min: 0, max: 500 }),
      fc.boolean(),
      fc.boolean(),
      (band, value, capped, complete) => {
        const result: AqiResult = {
          aqi: value,
          band,
          dominant: 'pm25',
          capped,
          complete,
          subIndices: {},
        };
        const state: NowState = {
          kind: 'reading',
          place: null,
          station: s,
          stationKind: 'reference',
          at: HOME,
          distanceKm: 1,
          aqi: result,
          ageMinutes: 10,
          stale: false,
          offline: false,
          failedProviders: [],
          fetchedAt: 0,
        };
        const c = shareContent(t, state, BUNDLED_PROVIDERS);
        if (c === null) return false;
        return (
          c.text.startsWith(`${c.name}: `) &&
          c.text.includes(`AQI ${aqiNumber(t, result)}`) &&
          c.text.includes(bandName(t, result)) &&
          c.text.endsWith('Shared via AirTruth, data by OAQ.') &&
          c.headline.endsWith('.') &&
          !c.headline.includes('. ') &&
          c.partial === !complete
        );
      },
    ),
  );
});
