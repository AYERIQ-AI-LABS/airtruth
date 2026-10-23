/** Every pollutant the AQI uses, in tie-break order. `Pollutant` is derived from it. */
export const POLLUTANTS = ['pm25', 'pm10', 'no2', 'so2', 'co', 'o3', 'nh3'] as const;

export type Pollutant = (typeof POLLUTANTS)[number];

export type Band = 'good' | 'satisfactory' | 'moderate' | 'poor' | 'very_poor' | 'severe';

export const BANDS: readonly { band: Band; min: number; max: number; color: string }[] = [
  { band: 'good', min: 0, max: 50, color: '#00b050' },
  { band: 'satisfactory', min: 51, max: 100, color: '#7cc24a' },
  { band: 'moderate', min: 101, max: 200, color: '#d9b800' },
  { band: 'poor', min: 201, max: 300, color: '#ff9900' },
  { band: 'very_poor', min: 301, max: 400, color: '#e02424' },
  { band: 'severe', min: 401, max: 500, color: '#8f0b0b' },
];

export const BAND_COLORS: Readonly<Record<Band, string>> = Object.fromEntries(
  BANDS.map((b) => [b.band, b.color]),
) as Record<Band, string>;

export interface Breakpoint {
  cLo: number;
  cHi: number;
  iLo: number;
  iHi: number;
}

// Source: CPCB, "National Air Quality Index" technical document (2014), sub-index
// breakpoint table. Concentrations are in ug/m3, except CO which is in mg/m3.
// Rows map to index ranges 0-50, 51-100, 101-200, 201-300, 301-400, 401-500.
// CPCB publishes no upper bound for the top (401-500) row. The row-6 cHi values
// here are this app's chosen caps; anything above them is reported as 500.
function rows(ranges: readonly (readonly [number, number])[]): readonly Readonly<Breakpoint>[] {
  if (ranges.length !== BANDS.length) {
    throw new Error(`Expected ${BANDS.length} breakpoint rows, got ${ranges.length}`);
  }
  return Object.freeze(
    ranges.map(([cLo, cHi], k) => {
      const band = BANDS[k];
      if (!band) throw new Error(`Breakpoint row ${k} has no matching band`);
      return Object.freeze({ cLo, cHi, iLo: band.min, iHi: band.max });
    }),
  );
}

export type BreakpointTable = Readonly<Record<Pollutant, readonly Readonly<Breakpoint>[]>>;

export const BREAKPOINTS: BreakpointTable = Object.freeze({
  pm25: rows([
    [0, 30],
    [31, 60],
    [61, 90],
    [91, 120],
    [121, 250],
    [251, 500],
  ]),
  pm10: rows([
    [0, 50],
    [51, 100],
    [101, 250],
    [251, 350],
    [351, 430],
    [431, 600],
  ]),
  no2: rows([
    [0, 40],
    [41, 80],
    [81, 180],
    [181, 280],
    [281, 400],
    [401, 600],
  ]),
  o3: rows([
    [0, 50],
    [51, 100],
    [101, 168],
    [169, 208],
    [209, 748],
    [749, 1000],
  ]),
  co: rows([
    [0, 1.0],
    [1.1, 2.0],
    [2.1, 10],
    [10.1, 17],
    [17.1, 34],
    [34.1, 50],
  ]),
  so2: rows([
    [0, 40],
    [41, 80],
    [81, 380],
    [381, 800],
    [801, 1600],
    [1601, 2400],
  ]),
  nh3: rows([
    [0, 200],
    [201, 400],
    [401, 800],
    [801, 1200],
    [1201, 1800],
    [1801, 2400],
  ]),
});

/**
 * Decimal places the table is written in: whole numbers, except CO in tenths.
 * A reading is rounded to this to pick its row, so every reading lands inside a
 * row (rows are exactly one step apart, e.g. PM2.5 30 then 31).
 */
export const PRECISION: Readonly<Record<Pollutant, number>> = Object.freeze({
  pm25: 0,
  pm10: 0,
  no2: 0,
  so2: 0,
  co: 1,
  o3: 0,
  nh3: 0,
});

/** The top row's cHi per pollutant: the concentration at and above which the sub-index is 500. */
export const CAPS: Readonly<Record<Pollutant, number>> = Object.freeze(
  Object.fromEntries(
    POLLUTANTS.map((p) => [p, BREAKPOINTS[p].reduce((max, r) => Math.max(max, r.cHi), 0)]),
  ) as Record<Pollutant, number>,
);

export function capFor(pollutant: Pollutant): number {
  return CAPS[pollutant];
}
