import { BANDS, BREAKPOINTS, capFor, type Band, type Pollutant } from './breakpoints';

export type Concentrations = Partial<Record<Pollutant, number | null>>;

export type AqiResult = {
  aqi: number;
  band: Band;
  dominant: Pollutant;
  capped: boolean;
  subIndices: Partial<Record<Pollutant, number>>;
} | null;

const POLLUTANT_ORDER: readonly Pollutant[] = ['pm25', 'pm10', 'no2', 'so2', 'co', 'o3', 'nh3'];
const MAX_AQI = 500;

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

export function subIndex(pollutant: Pollutant, concentration: number): number {
  if (!Number.isFinite(concentration) || concentration < 0) {
    throw new RangeError(`Invalid ${pollutant} concentration: ${concentration}`);
  }
  // A value in the gap between one row's cHi and the next row's cLo (e.g. PM2.5
  // 30.5) belongs to the next row and is clamped to that row's cLo, so its
  // sub-index is that row's iLo. This keeps the result monotonic.
  const row = BREAKPOINTS[pollutant].find((r) => concentration <= r.cHi);
  if (!row) return MAX_AQI;
  const c = Math.max(concentration, row.cLo);
  const ip = ((row.iHi - row.iLo) / (row.cHi - row.cLo)) * (c - row.cLo) + row.iLo;
  return Math.min(MAX_AQI, Math.round(ip));
}

export function computeAqi(c: Concentrations): AqiResult {
  const subIndices: Partial<Record<Pollutant, number>> = {};
  let dominant: Pollutant | null = null;
  let aqi = -1;
  let capped = false;
  for (const pollutant of POLLUTANT_ORDER) {
    const value = c[pollutant];
    if (value == null || !Number.isFinite(value) || value < 0) continue;
    const sub = subIndex(pollutant, value);
    subIndices[pollutant] = sub;
    if (value > capFor(pollutant)) capped = true;
    if (sub > aqi) {
      aqi = sub;
      dominant = pollutant;
    }
  }
  if (dominant === null) return null;
  return { aqi, band: bandFor(aqi), dominant, capped, subIndices };
}
