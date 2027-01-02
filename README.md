# AirTruth

**The Indian AQI near you, from open data, with advice you can act on.**

AirTruth is a free, open-source air quality app for India. It shows the
Indian National AQI (CPCB scale) at the monitor nearest to you, health advice
for your situation (children, asthma or COPD, elderly, heart conditions,
pregnancy), saved places, a live map of every monitor in the country, a
24-hour trend, and push alerts: a morning digest and a warning when the air
turns Very Poor. Android ships first; the code builds for iOS from day one.

There are no ads, no purchases, no accounts and no analytics. Readings come
from OAQ to your phone, and the app works out the AQI there. Those requests
carry no coordinates, and the AirTruth server keeps nothing about you unless
you turn alerts on; then the app sends it an alert registration.

<p>
  <img src="docs/store/screenshots/1-now-severe-light.png" alt="Now: Ayodhya, AQI 432, Severe, with the day's advice" width="240">
  <img src="docs/store/screenshots/2-now-satisfactory-dark.png" alt="Now in the dark theme: Hyderabad, AQI 68, Satisfactory" width="240">
</p>

## Your privacy

AirTruth asks for location and notifications, and works without either. Your
exact location stays on your phone unless you turn on alerts; then the only
locations sent are your saved places, rounded to about 110 m. No account, no
analytics, no ads, no trackers. "Delete my alert registration" in Settings
removes everything the server holds about you. The code is open, so anyone
can check.

Full policy: <https://airtruth.ayeriq.com/privacy-policy>.

## Data by OAQ (Rainmatter Foundation and Aurassure)

Every reading in AirTruth comes from [OAQ](https://oaq.notf.in), India's Open
Air Quality Platform, built by the Rainmatter Foundation and Aurassure. OAQ
aggregates five monitoring networks:

| Network                                | Type                                  |
| -------------------------------------- | ------------------------------------- |
| CPCB regulatory stations               | Reference-grade monitors across India |
| Google AirView+                        | Community sensors in metros           |
| OAQ Bengaluru                          | Hyperlocal sensors                    |
| CSTEP Airnet                           | Hyperlocal sensors                    |
| Aurassure University Clean Air Network | Campus sensors                        |

The official attribution strings are fetched live from OAQ's providers
endpoint and shown on the Welcome screen, the About screen and the share
image. AirTruth is a client for this data, not a data source of its own.

## Licences

| What                                  | Licence                                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Code in this repository               | [AGPL-3.0](LICENSE)                                                                                           |
| Air quality data displayed by the app | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), see [DATA-LICENSE.md](DATA-LICENSE.md) |

The code licence means a fork stays open source under the same licence,
including a modified worker that others use over the network. The data
licence is why AirTruth is non-commercial, and why forks that keep OAQ as the
source must stay non-commercial and keep the attribution.

## Repository layout

```
packages/aqi/   Pure TypeScript domain logic shared by app and worker:
                CPCB breakpoints, computeAqi, station validity, nearest
                monitor, trend helpers, health advice content.
worker/         Cloudflare Worker (Hono + D1): OAQ handshake proxy, alert
                registration, 15-minute scheduler, Expo push.
app/            Expo Router app (TypeScript, TanStack Query, Zustand, MMKV,
                MapLibre behind a map abstraction; Google Maps comes in 1.1).
docs/           Design spec, technology ADRs, production-readiness review,
                implementation plan, mockups, OAQ request.
docs/site/      The public site: privacy policy and licences, published at
                https://airtruth.ayeriq.com by .github/workflows/site.yml.
```

The privacy policy is at <https://airtruth.ayeriq.com/privacy-policy>.

## Running it

Requirements: Node 22 or 24 and pnpm. On Node 22 and 24, `corepack enable`
installs the pinned pnpm; on newer Node without corepack, use `npm i -g pnpm`.

```bash
pnpm install
pnpm -r typecheck
pnpm -r test
pnpm lint
```

Per-workspace instructions are added as each workspace lands:

- `packages/aqi`: `pnpm --filter @airtruth/aqi test`
- `worker`: `pnpm --filter @airtruth/worker test`; running it locally and deploying it are in [worker/README.md](worker/README.md)
- `app`: `pnpm --filter @airtruth/app test`; running it in an EAS development build is in
  [app/README.md](app/README.md) (MapLibre needs no key; the Google Maps
  engine comes in 1.1)

## Running your own worker: getting an OAQ key

The app fetches OAQ feeds directly using a signed session that the worker
obtains with an OAQ API key. If you deploy your own worker:

1. Sign in at <https://oaq.notf.in> and generate an API key on the account
   page, under "API & Developer Access". OAQ states 100 requests per minute
   per key, and a key expires one year after it is generated.
   [docs/oaq-request.md](docs/oaq-request.md) records what AirTruth found
   about keys and acceptable use.
2. Store the key as a Cloudflare Worker secret (`OAQ_API_KEY`). It is never
   committed and never shipped in the app.
3. Point the app at your worker URL in its config.

Without a key the app still works: it falls back to OAQ's keyless handshake,
which OAQ may rate-limit.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to run tests, the rules for
health-advice content (sourced, cited, schema-checked) and what we expect in
a pull request. Please read the [Code of Conduct](CODE_OF_CONDUCT.md). To
report a security problem, see [SECURITY.md](SECURITY.md).

## Status

Version 1.0 is live on Google Play for Android (launched December 2026). The
plan it was built from is at
[docs/superpowers/plans/2026-10-22-airtruth-1.0.md](docs/superpowers/plans/2026-10-22-airtruth-1.0.md).

---

Made by AYERIQ AI LABS. Data by OAQ (Rainmatter Foundation and Aurassure).
