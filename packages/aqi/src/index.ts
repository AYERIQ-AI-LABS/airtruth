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
export { FeedSchema, kindOf, parseFeed, ProviderId, StationSchema } from './station';
export type { ParsedFeed, Station, StationKind } from './station';
