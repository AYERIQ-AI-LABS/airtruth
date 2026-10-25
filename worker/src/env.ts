// Bindings and secrets of the worker. This hand-written type is the one source
// of truth; later tasks extend it. Secrets and bindings are optional so local
// runs and tests work without them (the OAQ handshake falls back to keyless,
// metrics and rate limits are skipped).
export interface Env {
  DB: D1Database;
  OAQ_API_KEY?: string;
  EXPO_ACCESS_TOKEN?: string;
  /** Ed25519 private key, PKCS8 in standard base64, for /v1/config. */
  CONFIG_SIGNING_KEY?: string;
  METRICS?: AnalyticsEngineDataset;
  RL_ALERTS?: RateLimit;
  RL_READ?: RateLimit;
}
