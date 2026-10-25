// Signed OAQ fetches with the R1 retry policy: one re-sign on 403, full-jitter
// backoff on network errors, 5xx and 429, Retry-After honoured up to the cap,
// and a retry budget shared by every call so an outage cannot become a storm.
import type { ZodType } from 'zod';

import { FETCH_TIMEOUT_MS } from './config';
import type { ApiDeps } from './deps';
import { ApiError } from './errors';
import { getSignature } from './session';

export const MAX_ATTEMPTS = 3;
export const BACKOFF_BASE_MS = 1000;
export const BACKOFF_CAP_MS = 30_000;

/** At most `limit` retries in any sliding `windowMs`; kept in memory only. */
export class RetryBudget {
  private readonly taken: number[] = [];

  constructor(
    readonly limit = 20,
    readonly windowMs = 600_000,
  ) {}

  /** Records a retry at `now` and returns true, or returns false when the budget is spent. */
  take(now: number): boolean {
    const start = now - this.windowMs;
    while ((this.taken[0] ?? Infinity) <= start) this.taken.shift();
    if (this.taken.length >= this.limit) return false;
    this.taken.push(now);
    return true;
  }
}

type Outcome =
  | { kind: 'ok'; body: string }
  | { kind: 'network' }
  | { kind: 'http'; status: number; retryAfter: string | null };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function attempt(deps: ApiDeps, url: string): Promise<Outcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await deps.fetch(url, { signal: controller.signal });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return { kind: 'http', status: res.status, retryAfter: res.headers.get('Retry-After') };
    }
    return { kind: 'ok', body: await res.text() };
  } catch {
    // A timeout is an abort; either way the message may hold the URL, so drop it.
    return { kind: 'network' };
  } finally {
    clearTimeout(timer);
  }
}

/** Milliseconds a `Retry-After` asks for (seconds or HTTP-date); null when absent or unreadable. */
function retryAfterMs(value: string | null, now: number): number | null {
  if (value == null) return null;
  if (/^\d+$/.test(value.trim())) return Number(value.trim()) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

/**
 * Fetches `path` and validates it with `schema`. `oaq` (the default) signs
 * the URL with the current session; `proxy` goes through the worker (Task 11b).
 * Throws `ApiError`; see D4 and D5 of the Task 11 plan for the exact rules.
 */
export async function fetchJson<T>(
  deps: ApiDeps,
  path: string,
  schema: ZodType<T>,
  opts: { base?: 'oaq' | 'proxy' } = {},
): Promise<T> {
  const proxy = opts.base === 'proxy';
  if (proxy && deps.workerUrl == null) throw new ApiError(0, 'no worker');

  let session = proxy ? null : await getSignature(deps);
  let resigned = false;
  let backoffs = 0;

  for (let n = 1; ; n++) {
    const url = session
      ? `${session.baseUrl}${path}?${session.signature}`
      : `${deps.workerUrl}/v1/${path}`;
    const outcome = await attempt(deps, url);

    if (outcome.kind === 'ok') {
      let body: unknown;
      try {
        body = JSON.parse(outcome.body);
      } catch {
        throw new ApiError(0, 'invalid feed');
      }
      const parsed = schema.safeParse(body);
      if (!parsed.success) throw new ApiError(0, 'invalid feed');
      return parsed.data;
    }

    const error =
      outcome.kind === 'network'
        ? new ApiError(0, 'network')
        : new ApiError(outcome.status, `HTTP ${outcome.status}`);
    if (n >= MAX_ATTEMPTS) throw error;

    // A refused signature: one new session and one more try, outside the budget.
    if (outcome.kind === 'http' && outcome.status === 403 && session && !resigned) {
      resigned = true;
      session = await getSignature(deps, session.signature);
      continue;
    }

    const retryable = outcome.kind === 'network' || outcome.status >= 500 || outcome.status === 429;
    if (!retryable) throw error;

    let delay = deps.random() * Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** backoffs);
    if (outcome.kind === 'http' && (outcome.status === 429 || outcome.status === 503)) {
      const asked = retryAfterMs(outcome.retryAfter, deps.now());
      if (asked != null) {
        // Never sleep past the cap, and never retry before the server allows.
        if (asked > BACKOFF_CAP_MS) throw error;
        delay = asked;
      }
    }
    if (!deps.budget.take(deps.now())) throw error;
    backoffs += 1;
    await sleep(delay);
  }
}
