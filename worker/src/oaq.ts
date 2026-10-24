// The five OAQ station feeds: fetched with the worker's signed session,
// cached in D1, and turned into per-station AQI for widgets and alerts.
// Every rule (AQI, staleness, usable values) comes from @airtruth/aqi.
import {
  ageMinutes,
  computeAqi,
  concentrationsOf,
  isStale,
  ProviderId,
  type Band,
  type Pollutant,
  type Station,
} from '@airtruth/aqi';

/** The app's fetch order. */
export const PROVIDERS: readonly ProviderId[] = ProviderId.options;

export interface StationAqi {
  provider: ProviderId;
  id: string;
  name: string;
  aqi: number | null;
  band: Band | null;
  dominant: Pollutant | null;
  capped: boolean;
  complete: boolean;
  stale: boolean;
  /** Whole minutes since `last_seen`; null when it is more than 10 minutes in the future. */
  ageMinutes: number | null;
  lastSeen: string;
}

/**
 * The widget payload for one station. The number is kept when the reading is
 * stale (Now shows it under a stale banner); `stale` says so, because the
 * 1.1 widgets cannot run @airtruth/aqi to work it out.
 */
export function stationAqi(s: Station, now: Date): StationAqi {
  const r = computeAqi(concentrationsOf(s));
  const age = ageMinutes(s, now);
  return {
    provider: s.provider,
    id: s.id,
    name: s.name,
    aqi: r?.aqi ?? null,
    band: r?.band ?? null,
    dominant: r?.dominant ?? null,
    capped: r?.capped ?? false,
    complete: r?.complete ?? false,
    stale: isStale(s, now),
    // ageMinutes is Infinity for a reading from the future, which JSON would
    // silently turn into null anyway; say it explicitly.
    ageMinutes: age == null || !Number.isFinite(age) ? null : Math.floor(age),
    lastSeen: s.last_seen,
  };
}
