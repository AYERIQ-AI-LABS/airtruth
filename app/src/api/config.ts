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
/** Per attempt, for data files (the cpcb feed is about 240 KB). */
export const FETCH_TIMEOUT_MS = 30_000;
/** Per attempt, for the worker session and the handshake. */
export const SESSION_TIMEOUT_MS = 10_000;

/** `extra.workerUrl` as an https origin without a trailing slash; null when absent or invalid. */
export function workerUrlFrom(extra: Record<string, unknown>): string | null {
  const raw = extra.workerUrl;
  if (typeof raw !== 'string') return null;
  try {
    if (new URL(raw).protocol !== 'https:') return null;
  } catch {
    return null;
  }
  return raw.replace(/\/+$/, '');
}

export const WORKER_URL = workerUrlFrom(extra);
