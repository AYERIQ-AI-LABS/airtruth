# Worker API, v1

The AirTruth Cloudflare Worker (`worker/`). The app is its only intended client. Every route lives under `/v1/`. Responses are JSON unless stated otherwise.

On 1.0 the host is `https://airtruth.<account>.workers.dev`. The app reads the worker URL from its config, so moving to a custom domain later needs an app update and nothing else here.

## Common behaviour

- **Rate limits (S2):** per IP, keyed by `CF-Connecting-IP`.
  - `/v1/alerts/*`: 60 requests a minute.
  - `/v1/session`, `/v1/aqi/*`, `/v1/feeds/*`, `/v1/config` and `/v1/health`: 300 a minute.
  - Over the limit: `429 {"error":"rate_limited"}` with `Retry-After: 60` and `Cache-Control: no-store`.
  - If the limiter itself fails, requests go through: the limits guard against abuse and must not cause an outage.
  - The limits are approximate. `docs/governance/cloudflare-rate-limits.md` explains why.
- **Unexpected errors:** `500 {"error":"internal"}`, `no-store`. The log line carries the error's name only.
- **Error bodies:** every error is `{"error": "<code>"}`, plus `issues` (zod issues) on a 400 `invalid registration`, and is never cached.

## Routes

### `GET /v1/session`

The OAQ session for the app's direct data path. The worker does the handshake with its API key, so the key never reaches the app.

| Status | Body                                                                                                              | Cache                                                                                       |
| ------ | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 200    | `{ "baseUrl": string, "signature": string, "expiresAt": unix seconds }`                                           | `public, max-age=<at most 300>`, never past the point where the session has 30 minutes left |
| 502    | `{"error":"upstream"}`: no session with more than 30 minutes left. The app falls back to OAQ's keyless handshake. | `no-store`                                                                                  |

### `GET /v1/aqi/{provider}/{stationId}`

One station's computed AQI, for the home screen widgets. It refreshes the feed cache when that is more than 15 minutes old.

| Status | Body                                                                                                                                                                 | Cache                 |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| 200    | `{ provider, id, name, aqi, band, dominant, capped, complete, stale, ageMinutes, lastSeen }` (`aqi`, `band` and `dominant` are null when there is no usable reading) | `public, max-age=300` |
| 404    | `{"error":"unknown station"}`: unknown provider, or no such station in that provider's feed                                                                          | `no-store`            |
| 502    | `{"error":"upstream"}`: that provider has never been fetched                                                                                                         | `no-store`            |

### `PUT /v1/alerts/{installId}`

Stores or replaces an alert registration.

- **Auth:** `Authorization: Bearer <secret>`, where the secret is 43 base64url characters made on the phone. The worker keeps only its SHA-256, and the first PUT claims the id.
- **Body:** `RegistrationSchema` from `@airtruth/aqi`, at most 16 KiB.
- **Order of checks:** id, bearer, owner, then body. A stranger learns nothing from validation.

| Status | Meaning                                                                                                          |
| ------ | ---------------------------------------------------------------------------------------------------------------- |
| 204    | Saved                                                                                                            |
| 400    | `invalid install id` (not `[A-Za-z0-9_-]{16,64}`), `invalid json`, or `invalid registration` (with zod `issues`) |
| 401    | No or malformed bearer. Sent with `WWW-Authenticate: Bearer`.                                                    |
| 403    | The id belongs to another secret                                                                                 |
| 413    | Body over 16 KiB                                                                                                 |

All responses are `no-store`.

### `DELETE /v1/alerts/{installId}`

Removes the registration and its threshold state. The auth is the same as for PUT.

| Status | Meaning                                                       |
| ------ | ------------------------------------------------------------- |
| 204    | Deleted. An unknown id also returns 204, whatever the secret. |
| 400    | Invalid install id                                            |
| 401    | No or malformed bearer                                        |
| 403    | Wrong secret for an existing id                               |

### `GET /v1/feeds/latest`

Every cached station in one response (A1). The app uses it when remote config says `dataPath: "proxy"` (Task 11b). It refreshes the cache when that is due, like `/v1/aqi`.

| Status | Body                                                                                                                                                                                                  | Cache                                             |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| 200    | `{ "generatedAt": ISO 8601, "stations": Station[] }`. `generatedAt` is the last successful refresh round. Stations come in provider order (cpcb, airview, oaq, airnet, aurassure), already validated. | `public, max-age=300, stale-while-revalidate=600` |
| 502    | `{"error":"upstream"}`: no refresh round has ever succeeded                                                                                                                                           | `no-store`                                        |

`workers.dev` has no edge cache, so only clients and HTTP caches along the way keep this response.

The app parses it with `parseProxyFeed` from `@airtruth/aqi`, which checks each station and drops a bad one. A provider with no station in the response counts as "no data from it": the app keeps that provider's previous stations and lists it in `failed`. A response with no station at all is an error, as five failed direct feeds are (Task 11b D16). In 1.0 only the station feeds go through the proxy. The 24-hour trend and the provider list stay direct until #74.

### `GET /v1/config`

The signed remote config (A3).

- **Body:** the stored JSON, byte for byte, matching `RemoteConfigSchema` in `@airtruth/aqi`:
  - `version: 1`;
  - `minAppVersion`;
  - `dataPath`: `direct` or `proxy`;
  - `defaultMapEngine`: `google` or `maplibre`;
  - `maintenanceMessage`: a string of 1–280 characters, or null;
  - `flags`: a map from an identifier to a boolean, at most 32 entries (`MAX_FLAGS`).
- **Size:** at most `CONFIG_MAX_BYTES` (8,192) bytes of UTF-8. A longer stored body is refused with 503 (logged `config_invalid`, reason `size`), because the app would reject it (Task 11b D4).
- **Version:** `/v1/config` serves `version: 1` for the life of `/v1`. An app accepts only the version it knows, so a `version: 2` body would leave every installed app on its last good config, and `minAppVersion` could never reach them again. A new shape goes to `/v2/config` (Task 11b, Fable review R9).
- **Signature:** `X-Config-Signature` is the base64url Ed25519 signature of the exact response bytes. The private key is the worker secret `CONFIG_SIGNING_KEY`, and the app checks the signature with the public key in `app/app.json` `expo.extra.configPublicKey`.

| Status | Body                                                                                                                                                                                                                                 | Cache                  |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| 200    | The config, `Content-Type: application/json; charset=utf-8`                                                                                                                                                                          | `public, max-age=3600` |
| 503    | `{"error":"config unavailable"}`: the stored config is missing, too long, invalid JSON or off-schema, or the signing key is missing or unusable. Nothing unsigned or invalid is ever served, and the app keeps its last good config. | `no-store`             |

### `GET /v1/health`

For the uptime monitor (R2, Task 24).

| Status | Body                                                                                                                                                                                                  |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 200    | `{ "ok": true, "d1": "ok", "lastFeedAgeSec": n, "lastCronAgeSec": n }`                                                                                                                                |
| 503    | `ok: false` in any of these cases: <br>• D1 failed (`"d1": "error"`, both ages null); <br>• either age is over 1,800 s; <br>• the feeds were never fetched, or the cron never ran (that age is null). |

Always `no-store`. Right after a deploy it reads 503 until the first cron tick, at most 15 minutes, so the monitor alerts only after 2 failed checks.

## Updating the remote config

Config changes go through `wrangler` in 1.0. An authenticated admin route is planned for 1.1.

1. Write the new JSON on one line, and check it against the fields above.
2. Put the statement in a file, say `config.sql`, with single quotes in the JSON doubled:

   ```sql
   UPDATE meta SET value = '{"version":1,"minAppVersion":"1.0.0","dataPath":"direct","defaultMapEngine":"google","maintenanceMessage":null,"flags":{}}' WHERE key = 'config';
   ```

3. Run `pnpm exec wrangler d1 execute airtruth --remote --file config.sql` from `worker/`.
4. Run `curl -i https://<worker>/v1/config` and expect `200` with the new body. A bad edit shows at once as `503`. Phones keep their last good config meanwhile. They check when they come to the foreground: at most hourly after a success or a refused response, and every 5 minutes after a network failure or while blocked by `minAppVersion`. Each check sends a `?t=` cache-busting query, so `max-age=3600` does not add to that delay (Task 11b D5, D8).

## Metrics (Workers Analytics Engine)

Dataset `airtruth`, binding `METRICS`. Each data point uses fixed positions:

| Field     | Holds                                                                                                                                                         |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index1`  | Metric name: `request`, `rate_limited`, `feed_ok`, `feed_fail`, `cron_run`, `digest_sent`, `threshold_sent` or `push_fail`                                    |
| `blob1`   | Route label: `session`, `aqi`, `alerts`, `feeds`, `config`, `health` or `other`. Never a path.                                                                |
| `blob2`   | HTTP status, for `request`                                                                                                                                    |
| `blob3`   | Provider, for `feed_ok` and `feed_fail`                                                                                                                       |
| `blob4`   | Reason: for example `timeout`, `http` or `no_session` for feeds, and `DeviceNotRegistered`, `send_failed`, `receipt_missing` or an Expo error code for pushes |
| `double1` | Value: 1, or a count for `digest_sent`, `threshold_sent` and `push_fail`                                                                                      |
| `double2` | Duration in ms, for `request` and `cron_run`                                                                                                                  |

No data point carries an install id, a token, an IP or a place.

## Versioning and deprecation (A6)

- **Additive changes stay in `/v1/`.** A new optional field, a new route or a new status code that old apps treat as an error are all additive. Clients ignore unknown fields: `RemoteConfigSchema` strips them, and the app's feed parsing does the same.
- **Breaking changes ship as `/v2/`.** Removing or renaming a field, changing a type or a meaning, or tightening validation of an existing request are all breaking. `/v1/` then keeps working unchanged.
- **Retiring `/v1/`:** it is kept for at least 6 months after the app's `minAppVersion` (remote config) has moved past every version that uses it. During that time its responses carry two headers:
  - `Deprecation: @<unix seconds>` (RFC 9745), giving when it was deprecated;
  - `Sunset: <HTTP-date>` (RFC 8594), giving the earliest removal date.
- **Installed apps cannot be force-updated.** The 6-month floor and the `minAppVersion` gate (Task 11b) are what make retiring a version safe.
