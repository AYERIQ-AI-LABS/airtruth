import { BAND_COLORS, bandFor, subIndex } from '@airtruth/aqi';

import { NO_READING_COLOR, toFeatureCollection } from '../src/map/features';
import { HOME, NOW, seen, station } from '../test/stations';

const now = new Date(NOW);
const only = (s: Parameters<typeof station>[0], param: 'pm25' | 'pm10' | 'no2' | 'o3' = 'pm25') => {
  const { features } = toFeatureCollection([station(s)], param, now);
  expect(features).toHaveLength(1);
  return features[0]!;
};

describe('toFeatureCollection (Task 16, D3–D5)', () => {
  test('omits stations without a location: null, (0, 0) and off the globe', () => {
    const fc = toFeatureCollection(
      [
        station({ lat: null }),
        station({ lon: null }),
        station({ lat: 0, lon: 0 }),
        station({ lat: 95 }),
        station(),
      ],
      'pm25',
      now,
    );
    expect(fc.type).toBe('FeatureCollection');
    expect(fc.features).toHaveLength(1);
  });

  test('a Point at [lon, lat], keyed by provider and id, so equal ids in two networks stay apart', () => {
    const { features } = toFeatureCollection(
      [station({ id: 'x1', provider: 'cpcb' }), station({ id: 'x1', provider: 'airnet' })],
      'pm25',
      now,
    );
    expect(features.map((f) => f.properties.id)).toEqual(['cpcb:x1', 'airnet:x1']);
    expect(features.map((f) => f.id)).toEqual(['cpcb:x1', 'airnet:x1']);
    expect(features[0]!.geometry).toEqual({ type: 'Point', coordinates: [HOME.lon, HOME.lat] });
    expect(features[0]!.properties).toMatchObject({ provider: 'cpcb', name: expect.any(String) });
  });

  test("colours by the chosen parameter's sub-index", () => {
    const s = { pm25: 50, pm10: 262 };
    const pm25 = only(s, 'pm25').properties;
    expect(pm25.value).toBe(subIndex('pm25', 50));
    expect(pm25.band).toBe('satisfactory');
    expect(pm25.color).toBe(BAND_COLORS.satisfactory);
    const pm10 = only(s, 'pm10').properties;
    expect(pm10.value).toBe(subIndex('pm10', 262));
    expect(pm10.band).toBe('poor');
    expect(pm10.color).toBe(BAND_COLORS.poor);
  });

  test('a missing, negative or implausible value is no reading: null and grey, never a band (A7)', () => {
    for (const pm25 of [null, undefined, -3, 1200]) {
      const p = only({ pm25 }).properties;
      expect(p).toMatchObject({ value: null, band: null, color: NO_READING_COLOR });
    }
    // A station with no NO2 is still drawn for NO2, grey.
    expect(only({ pm25: 50 }, 'no2').properties.value).toBeNull();
  });

  test('a value above the scale caps at 500, Severe', () => {
    const p = only({ pm25: 900 }).properties;
    expect(p.value).toBe(500);
    expect(p.band).toBe(bandFor(500));
  });

  test('stale over 2 hours, or from the future, is drawn at 40% (D5)', () => {
    expect(only({ last_seen: seen(119) }).properties).toMatchObject({ stale: false, opacity: 1 });
    expect(only({ last_seen: seen(121) }).properties).toMatchObject({ stale: true, opacity: 0.4 });
    expect(only({ last_seen: seen(-30) }).properties).toMatchObject({ stale: true, opacity: 0.4 });
  });

  test('kind from the station type: reference circles, sensor squares', () => {
    expect(only({ type: 'Reference Station' }).properties.kind).toBe('reference');
    expect(only({ type: 'Sensor' }).properties.kind).toBe('sensor');
  });
});
