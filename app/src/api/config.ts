import { ProviderId } from '@airtruth/aqi';

import { extra } from '../platform/constants';

export const OAQ_BASE = 'https://oaq.notf.in/v1/';
/** The keyless handshake. The keyed one (`&token=`) exists only in the worker. */
export const HANDSHAKE_URL =
  'https://us-central1-oaqdms.cloudfunctions.net/brokerData?action=api_session';
/** The app's fetch order. */
export const PROVIDERS: readonly ProviderId[] = ProviderId.options;
/** A session this close to its `Expires` is refreshed. */
export const REFRESH_MARGIN_SECONDS = 1800;
/**
 * Per attempt, for data files, body included. A hang guard, not a speed
 * target: the five feeds are about 455 KB uncompressed, downloaded in
 * parallel, so a congested link needs well over 30 s (Task 11 final review).
 */
export const FETCH_TIMEOUT_MS = 60_000;
/** Per attempt, for the worker session and the handshake. */
export const SESSION_TIMEOUT_MS = 10_000;
/** After a failed refresh, a still-valid stored session serves without retrying for this long. */
export const REFRESH_BACKOFF_MS = 60_000;

/**
 * The origin of `extra.workerUrl` (no path, no trailing slash) when it is an
 * https URL; null when absent or invalid. A path would double `/v1/` in every
 * route (Task 11b D17, #73).
 */
export function workerUrlFrom(extra: Record<string, unknown>): string | null {
  const raw = extra.workerUrl;
  if (typeof raw !== 'string') return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

export const WORKER_URL = workerUrlFrom(extra);
