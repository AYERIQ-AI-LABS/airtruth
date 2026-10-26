// Remote config (A3): what `GET /v1/config` serves, signed by the worker and
// verified by the app (Task 11b). One schema, imported by both. A plain
// z.object strips unknown keys, so a newer worker never breaks an older app.
import { z } from 'zod';

/**
 * The longest config body, in UTF-8 bytes, that the worker signs and the app
 * accepts (Task 11b D4). The largest valid config is under half of it.
 */
export const CONFIG_MAX_BYTES = 8192;
/** At most this many flags, so every valid config fits CONFIG_MAX_BYTES. */
export const MAX_FLAGS = 32;

/**
 * The two map engines (ADR-2): the app's engine setting and the remote config's
 * default both take one of these (Task 16, D10).
 */
export const MAP_ENGINES = ['google', 'maplibre'] as const;
export type MapEngine = (typeof MAP_ENGINES)[number];

export const RemoteConfigSchema = z.object({
  version: z.literal(1),
  minAppVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  dataPath: z.enum(['direct', 'proxy']),
  defaultMapEngine: z.enum(MAP_ENGINES),
  maintenanceMessage: z.string().min(1).max(280).nullable(),
  // Flag names are identifiers. zod drops a __proto__ key (prototype
  // pollution guard), so such a flag reads as unset.
  flags: z
    .record(z.string().regex(/^[a-z][a-zA-Z0-9_]{0,39}$/), z.boolean())
    .refine((f) => Object.keys(f).length <= MAX_FLAGS, `at most ${MAX_FLAGS} flags`),
});
export type RemoteConfig = z.infer<typeof RemoteConfigSchema>;

/**
 * The app's bundled config, used before any signed config has been fetched.
 * Equal to the seed in worker/migrations/0001_init.sql (a worker test checks).
 */
export const DEFAULT_REMOTE_CONFIG: RemoteConfig = Object.freeze({
  version: 1,
  minAppVersion: '1.0.0',
  dataPath: 'direct',
  defaultMapEngine: 'google',
  maintenanceMessage: null,
  flags: Object.freeze({}),
} as const);

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

type Parts = readonly [string, string, string];

// Leading zeros stripped, keeping one digit, so parts compare as decimals.
const trim = (p: string): string => p.replace(/^0+(?=\d)/, '');

function parts(v: string): Parts | null {
  const m = VERSION.exec(v);
  if (m === null) return null;
  // The regex has exactly three groups, so all three are set on a match.
  const [, major = '', minor = '', patch = ''] = m;
  return [trim(major), trim(minor), trim(patch)];
}

/**
 * Orders two strict `x.y.z` versions numerically, part by part, without
 * converting to Number (so 20-digit parts keep their precision). Null when
 * either is not of that form.
 */
export function compareVersions(a: string, b: string): -1 | 0 | 1 | null {
  const x = parts(a);
  const y = parts(b);
  if (x === null || y === null) return null;
  for (const [p, q] of [
    [x[0], y[0]],
    [x[1], y[1]],
    [x[2], y[2]],
  ] as const) {
    if (p.length !== q.length) return p.length < q.length ? -1 : 1;
    if (p !== q) return p < q ? -1 : 1;
  }
  return 0;
}

/**
 * True when `current` is below `min` (A4). A missing or malformed current
 * version never blocks: blocking is the one harmful action (Task 11b D10).
 */
export function isUpdateRequired(current: string | null, min: string): boolean {
  return current !== null && compareVersions(current, min) === -1;
}
