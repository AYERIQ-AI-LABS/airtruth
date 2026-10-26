// Signed remote config (A3, A4; Task 11b D5, D6, D8). One fetch of
// `/v1/config`, accepted only when its Ed25519 signature verifies and it
// matches RemoteConfigSchema. The last good body is kept in MMKV, and the
// bundled default applies when there is none. Nothing here ever throws.
import {
  CONFIG_MAX_BYTES,
  DEFAULT_REMOTE_CONFIG,
  RemoteConfigSchema,
  type RemoteConfig,
} from '@airtruth/aqi';
import { z } from 'zod';

import type { ApiDeps } from '../api/deps';
import { extra } from '../platform/constants';
import type { KeyValueStore } from '../store/storage';
import { verifyConfigSignature } from './verify';

export const REMOTE_CONFIG_KEY = 'remoteConfig';
/** Per attempt, body included; the download bound (D4). */
export const CONFIG_TIMEOUT_MS = 10_000;
/** After a success or a refused response, the next check is due an hour later. */
export const CONFIG_REFRESH_MS = 3_600_000;
/** While blocked, or after a network failure, it is due 5 minutes later (D8, R7). */
export const SHORT_REFRESH_MS = 300_000;

/** `extra.configPublicKey` from app.config.ts: raw 32 bytes in base64url (Task 9b D6). */
export const CONFIG_PUBLIC_KEY: string | null =
  typeof extra.configPublicKey === 'string' ? extra.configPublicKey : null;

/** `network`: no response arrived. `response`: one arrived and was refused. */
export type ConfigFailure = 'network' | 'response';

export type ConfigDeps = Pick<ApiDeps, 'fetch' | 'store' | 'now' | 'workerUrl'> & {
  publicKey: string | null;
};

export interface CachedConfig {
  /** The cached body under the current schema; null when there is none or it no longer parses. */
  config: RemoteConfig | null;
  /** The last verified body text, exactly as signed. */
  body: string | null;
  /** Epoch ms of the last attempt, successful or not. */
  checkedAt: number;
  failure: ConfigFailure | null;
}

const CacheRecordSchema = z.object({
  body: z.string().nullable(),
  checkedAt: z.number().finite(),
  failure: z.enum(['network', 'response']).nullable(),
});
/** What MMKV key `remoteConfig` holds (D6). */
type CacheRecord = z.infer<typeof CacheRecordSchema>;

function parseConfig(text: string): RemoteConfig | null {
  try {
    const parsed = RemoteConfigSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The stored record, or null; a blob that is not JSON or has the wrong shape is removed. */
function readRecord(store: KeyValueStore): CacheRecord | null {
  try {
    const raw = store.getString(REMOTE_CONFIG_KEY);
    if (raw === undefined) return null;
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      json = undefined;
    }
    const parsed = CacheRecordSchema.safeParse(json);
    if (parsed.success) return parsed.data;
    store.remove(REMOTE_CONFIG_KEY);
    return null;
  } catch {
    return null;
  }
}

/**
 * The cached record with its body parsed under the current schema. The body
 * is not re-verified: it was verified before it was written, and MMKV is
 * app-private.
 */
export function readCachedConfig(store: KeyValueStore): CachedConfig | null {
  const record = readRecord(store);
  if (record === null) return null;
  const { body, checkedAt, failure } = record;
  return { config: body === null ? null : parseConfig(body), body, checkedAt, failure };
}

/**
 * Only the attempt time and failure kind, for the refresh rule: no body parse
 * on every foreground (first code review, M5).
 */
export function readCachedRecord(
  store: KeyValueStore,
): Pick<CachedConfig, 'checkedAt' | 'failure'> | null {
  const record = readRecord(store);
  return record === null ? null : { checkedAt: record.checkedAt, failure: record.failure };
}

/**
 * The config to start with, synchronously. With no worker the cache is
 * ignored: no fetch could ever replace it, so a cached block would stick (R11).
 */
export function initialConfig(deps: Pick<ConfigDeps, 'store' | 'workerUrl'>): RemoteConfig {
  if (deps.workerUrl === null) return DEFAULT_REMOTE_CONFIG;
  return readCachedConfig(deps.store)?.config ?? DEFAULT_REMOTE_CONFIG;
}

/**
 * Whether a check is due at `now`: with no record; when the clock moved back;
 * an hour after the last attempt; or 5 minutes after it while blocked or after
 * a network failure (D8).
 */
export function isRefreshDue(
  record: Pick<CachedConfig, 'checkedAt' | 'failure'> | null,
  now: number,
  blocked: boolean,
): boolean {
  if (record === null || record.checkedAt > now) return true;
  const interval = blocked || record.failure === 'network' ? SHORT_REFRESH_MS : CONFIG_REFRESH_MS;
  return now - record.checkedAt >= interval;
}

type Outcome =
  { ok: true; body: string; config: RemoteConfig } | { ok: false; failure: ConfigFailure };

const refused: Outcome = { ok: false, failure: 'response' };
const unreachable: Outcome = { ok: false, failure: 'network' };

async function discard(res: Response): Promise<void> {
  await res.body?.cancel().catch(() => undefined);
}

async function fetchVerified(deps: ConfigDeps, workerUrl: string, now: number): Promise<Outcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONFIG_TIMEOUT_MS);
  try {
    let res: Response;
    try {
      // Expo SDK 58 replaces the global fetch with expo/fetch, whose handling of
      // the `cache` option on each platform's HTTP cache is not something to
      // rely on. The query string busts any cache whatever the fetch does
      // (plan P8, R5; second code review, M9). The worker ignores it.
      res = await deps.fetch(`${workerUrl}/v1/config?t=${now}`, { signal: controller.signal });
    } catch {
      return unreachable;
    }
    const signature = res.headers.get('X-Config-Signature');
    // A declared length over the limit is refused before the download (second
    // code review, N14); a missing or malformed one is checked after reading.
    const declared = Number(res.headers.get('Content-Length') ?? NaN);
    const tooLong = Number.isFinite(declared) && declared > CONFIG_MAX_BYTES;
    // Refused before the body is read (first code review, M3).
    if (res.status !== 200 || signature === null || tooLong) {
      await discard(res);
      return refused;
    }
    let text: string;
    try {
      text = await res.text();
    } catch {
      return unreachable; // aborted or cut off mid-body
    }
    // UTF-16 units never exceed UTF-8 bytes, so a long string fails before encoding.
    if (text.length > CONFIG_MAX_BYTES) return refused;
    // Encoded once, for both the size check and the signature (first code review, M4).
    const bytes = new TextEncoder().encode(text);
    if (bytes.length > CONFIG_MAX_BYTES) return refused;
    if (!verifyConfigSignature(bytes, signature, deps.publicKey)) return refused;
    const config = parseConfig(text);
    return config === null ? refused : { ok: true, body: text, config };
  } finally {
    clearTimeout(timer);
  }
}

function write(store: KeyValueStore, record: CacheRecord): void {
  try {
    store.set(REMOTE_CONFIG_KEY, JSON.stringify(record));
  } catch {
    // Storage full or failing: the config still applies for this session.
  }
}

/**
 * The config to use now: a freshly verified one, else the cached one, else the
 * bundled default. With no worker URL it makes no request and ignores the
 * cache (D5). Never rejects.
 */
export async function loadRemoteConfig(deps: ConfigDeps): Promise<RemoteConfig> {
  const workerUrl = deps.workerUrl;
  if (workerUrl === null) return DEFAULT_REMOTE_CONFIG;
  try {
    const cached = readCachedConfig(deps.store);
    const now = deps.now();
    let outcome: Outcome;
    try {
      outcome = await fetchVerified(deps, workerUrl, now);
    } catch {
      outcome = unreachable;
    }
    if (outcome.ok) {
      write(deps.store, { body: outcome.body, checkedAt: now, failure: null });
      return outcome.config;
    }
    write(deps.store, { body: cached?.body ?? null, checkedAt: now, failure: outcome.failure });
    return cached?.config ?? DEFAULT_REMOTE_CONFIG;
  } catch {
    return DEFAULT_REMOTE_CONFIG;
  }
}
