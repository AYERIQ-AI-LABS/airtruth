import {
  BANDS,
  BREAKPOINTS,
  CAPS,
  POLLUTANTS,
  PRECISION,
  type Band,
  type Pollutant,
} from './breakpoints';

export type Concentrations = Partial<Record<Pollutant, number | null>>;

export interface AqiResult {
  aqi: number;
  band: Band;
  dominant: Pollutant;
  capped: boolean;
  /**
   * True when the reading meets CPCB's minimum: at least three pollutants, one of
   * them PM2.5 or PM10. A false result is still a valid number but must be shown
   * as partial, since a missing PM sensor can hide the worst pollutant.
   */
  complete: boolean;
  subIndices: Partial<Record<Pollutant, number>>;
}

const MAX_AQI = 500;
const MIN_POLLUTANTS_FOR_COMPLETE = 3;

export function bandFor(aqi: number): Band {
  if (!Number.isFinite(aqi) || aqi < 0) {
    throw new RangeError(`Invalid AQI: ${aqi}`);
  }
  for (const b of BANDS) {
    if (aqi <= b.max) return b.band;
  }
  return 'severe';
}

export function bandIndex(band: Band): number {
  return BANDS.findIndex((b) => b.band === band);
}

/**
 * Rounds a reading to the precision its breakpoint table is written in (PM2.5 30.2 -> 30).
 * Used only to pick the row and decide `capped`; interpolation uses the raw value.
 */
function toTablePrecision(pollutant: Pollutant, concentration: number): number {
  const scale = 10 ** PRECISION[pollutant];
  return Math.round(concentration * scale) / scale;
}

export function subIndex(pollutant: Pollutant, concentration: number): number {
  if (!Number.isFinite(concentration) || concentration < 0) {
    throw new RangeError(`Invalid ${pollutant} concentration: ${concentration}`);
  }
  // The row is picked at table precision, so no reading falls between one row's
  // cHi and the next row's cLo: PM2.5 30.2 picks row 1, 30.5 picks row 2. The
  // raw reading, clamped to that row, is then interpolated, so CO 0.42 stays 21
  // instead of being coarsened to 0.4.
  const rounded = toTablePrecision(pollutant, concentration);
  const row = BREAKPOINTS[pollutant].find((r) => rounded <= r.cHi);
  if (!row) return MAX_AQI;
  const c = Math.min(Math.max(concentration, row.cLo), row.cHi);
  const ip = ((row.iHi - row.iLo) / (row.cHi - row.cLo)) * (c - row.cLo) + row.iLo;
  return Math.round(ip);
}

export function computeAqi(c: Concentrations): AqiResult | null {
  const subIndices: Partial<Record<Pollutant, number>> = {};
  let dominant: Pollutant | null = null;
  let aqi = -1;
  let capped = false;
  let used = 0;
  for (const pollutant of POLLUTANTS) {
    const value = c[pollutant];
    if (value == null || !Number.isFinite(value) || value < 0) continue;
    const sub = subIndex(pollutant, value);
    subIndices[pollutant] = sub;
    used += 1;
    if (toTablePrecision(pollutant, value) > CAPS[pollutant]) capped = true;
    if (sub > aqi) {
      aqi = sub;
      dominant = pollutant;
    }
  }
  if (dominant === null) return null;
  const hasPm = subIndices.pm25 !== undefined || subIndices.pm10 !== undefined;
  const complete = used >= MIN_POLLUTANTS_FOR_COMPLETE && hasPm;
  return { aqi, band: bandFor(aqi), dominant, capped, complete, subIndices };
}
