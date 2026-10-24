// Bindings and secrets of the worker. This hand-written type is the one source
// of truth; later tasks extend it. Secrets are optional so local runs work
// without them (the OAQ handshake falls back to keyless).
export interface Env {
  DB: D1Database;
  OAQ_API_KEY?: string;
  EXPO_ACCESS_TOKEN?: string;
}
