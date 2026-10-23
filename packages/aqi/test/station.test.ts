import { describe, expect, test } from 'vitest';
import { ZodError } from 'zod';
import { kindOf, parseFeed } from '../src';
import live from './fixtures/live-2026-10-23.json';

describe('parseFeed', () => {
  test('parses every real record of each provider', () => {
    for (const p of ['cpcb', 'airview', 'oaq', 'aurassure'] as const) {
      const f = parseFeed(live[p]);
      expect(f.provider).toBe(p);
      expect(f.rejected).toBe(0);
      expect(f.stations).toHaveLength(live[p].stations.length);
    }
  });
  test('keeps keys the schema does not name', () => {
    expect(parseFeed(live.cpcb).stations[0]).toHaveProperty('nox', null);
  });
  test('drops malformed stations, counts them, keeps the rest', () => {
    const bad = [{ ...live.cpcb.stations[0], id: 'bad', lat: '28.5' }, { id: 'x' }];
    const f = parseFeed({ ...live.cpcb, stations: [...live.cpcb.stations, ...bad] });
    expect(f.rejected).toBe(2);
    expect(f.stations.map((s) => s.id)).toEqual(live.cpcb.stations.map((s) => s.id));
  });
  test('drops a station whose provider differs from the envelope', () => {
    const f = parseFeed({ ...live.cpcb, stations: [live.airview.stations[0]] });
    expect(f).toMatchObject({ stations: [], rejected: 1 });
  });
  test('throws on a bad envelope', () => {
    expect(() => parseFeed(null)).toThrow(ZodError);
    expect(() => parseFeed({ provider: 'nope', generated_at: 'x', stations: [] })).toThrow(
      ZodError,
    );
    expect(() => parseFeed({ provider: 'cpcb', generated_at: 'x' })).toThrow(ZodError);
  });
});

test('kindOf: Reference Station is reference, Sensor is sensor', () => {
  expect(kindOf(parseFeed(live.cpcb).stations[0]!)).toBe('reference');
  expect(kindOf(parseFeed(live.airview).stations[0]!)).toBe('sensor');
});
