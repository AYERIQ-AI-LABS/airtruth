import fc from 'fast-check';
import { expect, test } from 'vitest';
import {
  BANDS,
  BREAKPOINTS,
  bandFor,
  capFor,
  computeAqi,
  POLLUTANTS,
  subIndex,
  type Pollutant,
} from '../src';

// Each pollutant's range runs a bit beyond its top cap so the 500 cap path is exercised.
function concentration(p: Pollutant): fc.Arbitrary<number> {
  return fc.double({ min: 0, max: capFor(p) * 1.2, noNaN: true });
}

test('subIndex is monotonic non-decreasing in concentration', () => {
  for (const p of POLLUTANTS) {
    fc.assert(
      fc.property(concentration(p), concentration(p), (x, y) => {
        const [a, b] = x <= y ? [x, y] : [y, x];
        expect(subIndex(p, a)).toBeLessThanOrEqual(subIndex(p, b));
      }),
    );
  }
});

test('subIndex stays within 0..500 for any finite non-negative input', () => {
  for (const p of POLLUTANTS) {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1e12, noNaN: true }), (c) => {
        const i = subIndex(p, c);
        expect(Number.isInteger(i)).toBe(true);
        expect(i).toBeGreaterThanOrEqual(0);
        expect(i).toBeLessThanOrEqual(500);
      }),
    );
  }
});

test('computeAqi.aqi equals max of its subIndices', () => {
  const reading = fc.record(
    Object.fromEntries(
      POLLUTANTS.map((p) => [p, fc.option(concentration(p), { nil: undefined })]),
    ) as Record<Pollutant, fc.Arbitrary<number | undefined>>,
    { requiredKeys: [] },
  );
  fc.assert(
    fc.property(reading, (r) => {
      const result = computeAqi(r);
      if (result === null) {
        expect(Object.values(r).every((v) => v === undefined)).toBe(true);
        return;
      }
      const defined = POLLUTANTS.filter((p) => r[p] !== undefined);
      expect(Object.keys(result.subIndices).sort()).toEqual([...defined].sort());
      for (const p of defined) {
        expect(result.subIndices[p]).toBe(subIndex(p, r[p]!));
      }
      const subs = Object.values(result.subIndices);
      expect(result.aqi).toBe(Math.max(...subs));
      expect(result.subIndices[result.dominant]).toBe(result.aqi);
      const hasPm = defined.includes('pm25') || defined.includes('pm10');
      expect(result.complete).toBe(defined.length >= 3 && hasPm);
    }),
  );
});

test('bandFor(subIndex(p, cHi of row k)) is row k band for every breakpoint row', () => {
  for (const p of POLLUTANTS) {
    BREAKPOINTS[p].forEach((row, k) => {
      expect(bandFor(subIndex(p, row.cHi))).toBe(BANDS[k]!.band);
    });
  }
});
