---
paths:
  - 'worker/**'
---

# worker rules

- **Write logs as single-line JSON with an `event` field, never free-text `console.log`.** The logs are queried by field.
- **Version every route under `/v1/`.** Installed apps cannot be force-updated, so old clients must keep working.
- **Keep I/O in the `session`, `oaq`, `db` and `push` modules.** Handlers take the D1 handle, `fetch` and `now` as parameters, so tests run under `@cloudflare/vitest-pool-workers` without the real network.
- **Compute AQI only by calling `@airtruth/aqi`.** Alerts must match what the app shows.
