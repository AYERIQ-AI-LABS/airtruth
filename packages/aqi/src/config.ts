// Remote config (A3): what `GET /v1/config` serves, signed by the worker and
// verified by the app (Task 11b). One schema, imported by both. A plain
// z.object strips unknown keys, so a newer worker never breaks an older app.
import { z } from 'zod';

export const RemoteConfigSchema = z.object({
  version: z.literal(1),
  minAppVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  dataPath: z.enum(['direct', 'proxy']),
  defaultMapEngine: z.enum(['google', 'maplibre']),
  maintenanceMessage: z.string().min(1).max(280).nullable(),
  // Flag names are identifiers. zod drops a __proto__ key (prototype
  // pollution guard), so such a flag reads as unset.
  flags: z.record(z.string().regex(/^[a-z][a-zA-Z0-9_]{0,39}$/), z.boolean()),
});
export type RemoteConfig = z.infer<typeof RemoteConfigSchema>;
