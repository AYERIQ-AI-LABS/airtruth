-- Edited in place until the first deploy of any environment; after that,
-- every change is a new numbered file.

CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE registrations (
  install_id TEXT PRIMARY KEY,
  -- SHA-256 (hex) of the per-install bearer secret; the first PUT claims the id (S1).
  secret_hash TEXT NOT NULL,
  push_token TEXT NOT NULL,
  tz TEXT NOT NULL,
  digest_time TEXT NOT NULL,
  digest_enabled INTEGER NOT NULL,
  threshold_band INTEGER NOT NULL,
  places_json TEXT NOT NULL,
  last_digest_date TEXT,
  -- When the user turned alerts on, as the app sent it (S9).
  consent_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- deleteIdleRegistrations scans by age.
CREATE INDEX registrations_updated_at ON registrations (updated_at);

CREATE TABLE place_state (
  install_id TEXT NOT NULL,
  place_key TEXT NOT NULL,
  last_band INTEGER,
  armed INTEGER NOT NULL DEFAULT 1,
  last_push_at TEXT,
  PRIMARY KEY (install_id, place_key)
);

-- Expo push tickets awaiting their receipts (R3): checked 15 minutes after
-- the push, gone within 24 hours, when Expo drops the receipt.
CREATE TABLE push_tickets (
  ticket_id TEXT PRIMARY KEY,
  install_id TEXT NOT NULL,
  -- ISO 8601 (toISOString), the format of registrations.updated_at.
  created_at TEXT NOT NULL
);

CREATE INDEX push_tickets_created_at ON push_tickets (created_at);

-- The default remote config (A3), served signed by GET /v1/config. Updated
-- with `wrangler d1 execute` (docs/api/worker-v1.md).
INSERT INTO meta (key, value) VALUES ('config', '{"version":1,"minAppVersion":"1.0.0","dataPath":"direct","defaultMapEngine":"google","maintenanceMessage":null,"flags":{}}');
