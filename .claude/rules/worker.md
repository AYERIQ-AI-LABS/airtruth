---
paths:
  - 'worker/**'
---

# worker rules

- **Write logs as single-line JSON with an `event` field, never free-text `console.log`.** The logs are queried by field.
- **Version every route under `/v1/`.** Installed apps cannot be force-updated, so old clients must keep working.
- **Follow the module split the plan defines** (Tasks 6 to 9b: `session`, `oaq`, `feeds`, `db`, `config`, `push`, `log` and the rest). Pass the D1 handle, `fetch` and `now` in as parameters, so tests run under `@cloudflare/vitest-plugin` without the real network. The HTTP app takes its `fetch` and clock through `createApp({ fetch, now })`.
- **Compute AQI only by calling `@airtruth/aqi`.** Alerts must match what the app shows.
