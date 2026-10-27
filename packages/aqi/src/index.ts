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
  isReporting,
  isValidForNearest,
  kindOf,
  NOW_STALE_MINUTES,
  parseFeed,
  parseProxyFeed,
  parseTimestamp,
  PLAUSIBLE_MAX,
  ProviderId,
  ProxyFeedSchema,
  STALE_MINUTES,
  StationSchema,
  validity,
} from './station';
export type { Located, ParsedFeed, ParsedProxyFeed, Station, StationKind } from './station';
export {
  CITY_SPLIT_KM,
  cityKey,
  cityLookup,
  cityRows,
  cityAverage,
  cityGroups,
  findCity,
  haversineKm,
  NEAREST_MAX_KM,
  nearestCity,
  nearestStation,
  sameCity,
  worstStation,
} from './geo';
export type {
  CityAverage,
  CityGroup,
  CityRow,
  LatLon,
  Nearest,
  NearestCity,
  NearestOptions,
  StationFilter,
} from './geo';
export {
  AdviceFileSchema,
  BAND_KEYS,
  checkAdviceFile,
  GENERAL_ADVICE_SUFFIX,
  GROUPS,
  SOURCE_NAMES,
} from './advice/schema';
export type { Advice, AdviceFile, Group } from './advice/schema';
export { DISCLAIMER_EN, getAdvice } from './advice';
export {
  compareVersions,
  CONFIG_MAX_BYTES,
  DEFAULT_REMOTE_CONFIG,
  isUpdateRequired,
  MAP_ENGINES,
  MAX_FLAGS,
  RemoteConfigSchema,
} from './config';
export type { MapEngine, RemoteConfig } from './config';
export {
  DigestTimeSchema,
  InstallIdSchema,
  MAX_PLACES,
  PLACE_NAME_MAX,
  placeName,
  PlaceSchema,
  RegistrationSchema,
  roundCoord,
  THRESHOLD_BANDS,
} from './registration';
export type { Place, Registration } from './registration';
// bestWindow, climbAfter and summarize stay internal: they skip the 24-hour cut, so the app
// reaches them only through trendDay (D10).
export {
  CLIMB_WITHIN_MINUTES,
  dayPeriod,
  IST_OFFSET_MINUTES,
  istClock,
  pointsFromRows,
  recentPoints,
  RUN_GAP_MINUTES,
  splitRuns,
  TREND_MATCH_MINUTES,
  trendArrow,
  trendDay,
} from './trend';
export type { BestWindow, DayPeriod, Point, SeriesPoint, TrendDay, TrendSummary } from './trend';
