import {
  pointsFromRows,
  trendDay,
  worstStation,
  type SeriesPoint,
  type Station,
  type TrendDay,
} from '@airtruth/aqi';
import { useCallback, useMemo } from 'react';

import { useLast24h } from '../api/queries';
import type { Last24h } from '../api/schemas';
import type { Place } from '../store/places';
import { useNow } from './useNow';
import { useNowReading, type NowState } from './useNowReading';

export type TrendStatus = 'loading' | 'ready' | 'empty' | 'error';
/** Why Trend has nothing to draw; each has its own copy (Task 17, D10). */
export type TrendEmptyReason = 'no_history' | 'no_monitor' | 'no_location';

/** Whose trend is shown: the Now place and the station that stands for it. */
export interface TrendSubject {
  /** null: the current location. */
  place: Place | null;
  station: Station;
  /** For a city place, the city whose worst station this is (D3); else null. */
  city: string | null;
}

export type TrendSubjectResult =
  | { kind: 'subject'; subject: TrendSubject }
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'empty'; reason: TrendEmptyReason };

/** The master plan's `{ status, points, window, climb, summary }`, plus what the tab needs (D9). */
export interface TrendState extends TrendDay<SeriesPoint> {
  status: TrendStatus;
  /** Set only when `status` is `empty`. */
  reason: TrendEmptyReason | null;
  subject: TrendSubject | null;
  /** Cached history is shown because the last refresh failed. */
  offline: boolean;
  refreshing: boolean;
  /** Pull to refresh: refetches the history, ignoring the stale time (#66). */
  refresh(): void;
  /** The minute clock the trend was cut with. */
  now: Date;
}

const LOADING: TrendSubjectResult = { kind: 'loading' };
const ERROR: TrendSubjectResult = { kind: 'error' };
const NO_LOCATION: TrendSubjectResult = { kind: 'empty', reason: 'no_location' };
const NO_MONITOR: TrendSubjectResult = { kind: 'empty', reason: 'no_monitor' };

/** Which station Trend shows for a Now state (D3, D10). */
export function trendSubjectOf(state: NowState): TrendSubjectResult {
  switch (state.kind) {
    case 'loading':
      return LOADING;
    case 'error':
      return ERROR;
    case 'denied':
      return NO_LOCATION;
    case 'no_monitor':
      return NO_MONITOR;
    case 'city': {
      const station = state.group ? worstStation(state.group) : null;
      if (station === null) return NO_MONITOR;
      return { kind: 'subject', subject: { place: state.place, station, city: state.city } };
    }
    case 'reading':
    case 'no_reading':
      // A monitor silent now can still have readings from earlier today.
      if (state.station === null) return NO_MONITOR;
      return {
        kind: 'subject',
        subject: { place: state.place, station: state.station, city: null },
      };
  }
}

const EMPTY_DAY: TrendDay<SeriesPoint> = { points: [], window: null, climb: null, summary: null };

/** The Trend state from its subject and the history query, as of `now` (D10). */
export function deriveTrend(
  subject: TrendSubjectResult,
  query: { status: 'pending' | 'error' | 'success'; data: Last24h | undefined },
  now: Date,
): Omit<TrendState, 'refreshing' | 'refresh'> {
  const base = { ...EMPTY_DAY, now, offline: false, reason: null, subject: null };
  switch (subject.kind) {
    case 'loading':
      return { ...base, status: 'loading' };
    case 'error':
      return { ...base, status: 'error' };
    case 'empty':
      return { ...base, status: 'empty', reason: subject.reason };
    case 'subject':
      break;
  }
  const withSubject = { ...base, subject: subject.subject };
  if (query.data === undefined) {
    return { ...withSubject, status: query.status === 'error' ? 'error' : 'loading' };
  }
  // trendDay cuts to the last 24 hours itself, so weeks-old files come out empty.
  const day = trendDay(pointsFromRows(query.data.meta.columns, query.data.data), now);
  const offline = query.status === 'error';
  if (day.points.length === 0) {
    return { ...withSubject, ...day, offline, status: 'empty', reason: 'no_history' };
  }
  return { ...withSubject, ...day, offline, status: 'ready' };
}

/**
 * The Trend tab's state: the station `useNowReading` resolves (a city's worst), its
 * last 24 hours from `useLast24h` (direct OAQ until #74), cut with the minute clock.
 */
export function useTrend(): TrendState {
  const state = useNowReading();
  const now = useNow();
  const subject = useMemo(() => trendSubjectOf(state), [state]);
  const station = subject.kind === 'subject' ? subject.subject.station : null;
  const query = useLast24h(station?.provider ?? null, station?.id ?? null);
  const { status, data, refetch, isRefetching } = query;
  const derived = useMemo(
    () => deriveTrend(subject, { status, data }, now),
    [subject, status, data, now],
  );
  const hasStation = station !== null;
  const refresh = useCallback(() => {
    // A query with no station has no queryFn (skipToken); refetching it would throw.
    if (hasStation) void refetch();
  }, [hasStation, refetch]);
  return useMemo(
    () => ({ ...derived, refreshing: isRefetching, refresh }),
    [derived, isRefetching, refresh],
  );
}
