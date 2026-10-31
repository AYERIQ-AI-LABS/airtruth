// The two alert routes of the worker (Task 8). One attempt each, no retries:
// the next launch, foreground or store change is the retry (Task 19, D14).
import type { Registration } from '@airtruth/aqi';

import { SESSION_TIMEOUT_MS } from '../api/config';

export interface AlertsApiDeps {
  fetch: typeof fetch;
  workerUrl: string;
}

/** `forbidden`: the id belongs to another secret (403), which only a reset fixes. */
export type AlertsApiResult = 'ok' | 'forbidden' | 'failed';

async function send(
  deps: AlertsApiDeps,
  installId: string,
  secret: string,
  init: { method: 'PUT' | 'DELETE'; body?: string },
): Promise<AlertsApiResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SESSION_TIMEOUT_MS);
  try {
    const res = await deps.fetch(`${deps.workerUrl}/v1/alerts/${installId}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${secret}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init.body,
      signal: controller.signal,
    });
    await res.body?.cancel().catch(() => undefined);
    if (res.status === 204) return 'ok';
    return res.status === 403 ? 'forbidden' : 'failed';
  } catch {
    // Offline or timed out. The message may hold the URL with the id, so it is dropped.
    return 'failed';
  } finally {
    clearTimeout(timer);
  }
}

export function putRegistration(
  deps: AlertsApiDeps,
  installId: string,
  secret: string,
  body: Registration,
): Promise<AlertsApiResult> {
  return send(deps, installId, secret, { method: 'PUT', body: JSON.stringify(body) });
}

export function deleteRegistration(
  deps: AlertsApiDeps,
  installId: string,
  secret: string,
): Promise<AlertsApiResult> {
  return send(deps, installId, secret, { method: 'DELETE' });
}
