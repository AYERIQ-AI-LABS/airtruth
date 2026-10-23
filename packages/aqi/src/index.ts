// @airtruth/aqi: pure domain logic shared by the app and the worker.
// Modules are added task by task (breakpoints, aqi, station, geo, trend, advice).
export {
  BAND_COLORS,
  BANDS,
  BREAKPOINTS,
  CAPS,
  capFor,
  POLLUTANTS,
  PRECISION,
} from './breakpoints';
export type { Band, Breakpoint, BreakpointTable, Pollutant } from './breakpoints';
export { bandFor, bandIndex, computeAqi, subIndex } from './aqi';
export type { AqiResult, Concentrations } from './aqi';
export {
  ageMinutes,
  CLOCK_SKEW_MINUTES,
  concentrationsOf,
  FeedSchema,
  hasLocation,
  isStale,
  isValidForNearest,
  kindOf,
  parseFeed,
  PLAUSIBLE_MAX,
  ProviderId,
  STALE_MINUTES,
  StationSchema,
  validity,
} from './station';
export type { Located, ParsedFeed, Station, StationKind } from './station';
export { cityAverage, cityCentroid, haversineKm, NEAREST_MAX_KM, nearestStation } from './geo';
export type { CityAverage, LatLon, Nearest } from './geo';
