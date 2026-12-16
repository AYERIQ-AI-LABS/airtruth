# AirTruth: Production Readiness and Enterprise Gap Analysis

| | |
|---|---|
| Status | Proposed, for review |
| Date | 22 October 2026 |
| Author | Architecture review of the 1.0 design, technology document and plan |
| Scope | What separates the current 1.0 design from an enterprise-grade, production-ready system, and the order in which to close each gap |

## 1. Summary

The 1.0 design is a sound consumer product: clear domain logic, honest data handling, a small backend, and a sensible stack. It is not yet an enterprise-grade system. The gaps are not in features; they are in the things that keep a product alive after launch: operability, resilience to the one external dependency, security posture of the alert API, observability with alerting, release engineering with a rollback path, quality gates that catch regressions, compliance with Indian data protection law, accessibility, and governance of an open-source project that other people will touch.

Forty gaps were found. They are sorted into three tiers by when they must close:

| Tier | Meaning | Count | Added effort |
|---|---|---|---|
| 0 | Must be in place before the 15 November production rollout. Without these, the launch is a liability. | 17 | About 5 builder-days, folded into the plan |
| 1 | Hardening in 1.1, within four weeks of launch | 13 | About 6 builder-days |
| 2 | Enterprise maturity over the following quarter | 10 | Ongoing |

The 15 November date holds with Tier 0 included, because most Tier 0 items are configuration, documentation and small code, and the builder is an agent working in parallel across workspaces. The honest risk is that Tier 0 pushes feature-complete from 11 to 12 November, eating one of the two buffer days.

## 2. Architecture principles adopted

These are the standards the gaps are measured against. Accepted by the owner on 22 October 2026; they are binding on the technology document and every future ADR.

1. **The user's reading never depends on our backend.** Readings come from OAQ directly with a keyless fallback; the backend adds alerts, config and protection, never a hard dependency.
2. **Every external contract is validated and versioned.** OAQ responses pass through zod; our own worker API is versioned under `/v1/`; breaking changes get a new version and a deprecation window.
3. **Change without a store release.** Remote config and over-the-air JavaScript updates allow kill switches, copy fixes and data-path flips in minutes, with rollback.
4. **Observe before you are told.** Health checks, structured logs, metrics and alerting exist before the first user, and every runbook names the signal that triggers it.
5. **Least data, least privilege.** No personal data; registrations are authenticated with a per-install secret; secrets are rotated on a schedule; keys are restricted.
6. **Content is governed like code.** Health advice changes require a named reviewer; the schema is enforced in CI; sources are cited.
7. **Accessible by default.** Colour is never the only carrier of meaning; screen readers get full labels; the largest font size works.
8. **Reproducible, auditable builds.** Locked dependencies, SBOM, signed tags, CI-only release builds, Play App Signing.

## 3. Gap register

Each row: the gap, why it matters, the fix, and the tier. "Plan" names the task in `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` where the fix lands.

### 3.1 Architecture and data

| # | Gap | Why it matters | Fix | Tier | Plan |
|---|---|---|---|---|---|
| A1 | The app fetches five OAQ feeds directly with no alternative data path | If OAQ throttles or asks us to proxy, every user fails until a store release | Worker endpoint `GET /v1/feeds/latest` serving the merged, validated, client-cached feed (`max-age=300, stale-while-revalidate=600`; `workers.dev` has no edge cache); app chooses the path from remote config (A3) with the direct path as default. In 1.0 the proxy covers the station feeds; trend and attribution follow in #74 (accepted-risks) | 0 | 9b, 11b |
| A2 | No contract tests against the live API | Schema drift is discovered by users | Nightly CI job fetching real OAQ responses and validating every zod schema; failure opens a GitHub issue automatically | 0 | 23 |
| A3 | No remote configuration or kill switches | Any behaviour change needs a store release and review time | `GET /v1/config` returning JSON signed with an Ed25519 private key held only in the worker (the app holds the public key; decided 23 October, replacing the earlier HMAC-in-1.0 plan): `minAppVersion`, `dataPath: 'direct' \| 'proxy'`, `defaultMapEngine`, `maintenanceMessage`, `featureFlags`; cached 1 h on device with last-known-good fallback | 0 | 9b, 11b |
| A4 | No minimum-version enforcement | A broken old build keeps running against changed APIs | `minAppVersion` in config; a blocking "Please update" screen when below | 0 | 11b |
| A5 | Scheduler processes every registration in one run with no lock | Overlapping cron runs can double-send; one slow run blocks the next | `cron_lock` row in `meta` with expiry; cursor-based batches of 500 registrations; idempotency keys per digest (`install_id + local date`) | 0 | 9b |
| A6 | Worker API is unversioned | Cannot evolve the contract once apps are in the field | All routes under `/v1/`; deprecation policy in `docs/api/` | 0 | 6, 9b |
| A7 | No plausibility filtering of sensor values | A sensor stuck at 999 or 0 produces a confident wrong number | Range checks per pollutant (PM2.5 above 1,000 µg/m³ or below 0 is invalid); flatline detection (same value for 6 h) marks the station suspect | 0 (range), 1 (flatline) | 3, 1.1 |
| A8 | D1 is single-region with no documented backup | Losing registrations silently breaks alerts for everyone | D1 Time Travel enabled; weekly export to R2; RTO 1 h, RPO 24 h documented | 1 | 24 |
| A9 | No OpenAPI description of the worker | Contributors and future clients guess the contract | `docs/api/openapi.yaml` generated from the Hono routes with zod-openapi; served at `/v1/openapi.json` | 1 | 9b |
| A10 | Branding, provider list and city coverage are hard-coded | Other cities or NGOs forking the app must edit code | Config-driven branding and provider list for white-label forks | 2 | later |

### 3.2 Reliability and resilience

| # | Gap | Why it matters | Fix | Tier | Plan |
|---|---|---|---|---|---|
| R1 | No backoff or retry budget in the app client | A partial OAQ outage turns 10,000 phones into a retry storm | Exponential backoff with jitter (base 1 s, cap 30 s, 3 attempts), retry budget per 10 minutes, respect `Retry-After` | 0 | 11 |
| R2 | No health endpoint, no uptime monitoring | The owner learns the worker is down from a one-star review | `GET /v1/health` reporting D1 reachability, age of last successful feed fetch, age of last cron run; external check every 5 min (Cloudflare Health Checks or UptimeRobot free tier) emailing and messaging the owner | 0 | 9b, 24 |
| R3 | Push tickets are fire-and-forget | Invalid tokens accumulate; delivery failures invisible | Store Expo ticket ids; fetch receipts on the next cron; purge `DeviceNotRegistered`; count failures as a metric | 0 | 9b |
| R4 | Digest behaviour when feeds fail is undefined | Silence on a smog morning is the worst outcome | When no saved place has a fresh reading (which includes every feed failing), send "No fresh air quality reading is available right now. Open AirTruth to retry." once; otherwise use what is available and list the places without a reading as "(no reading)" | 0 | 9 |
| R5 | No circuit breaker in the worker against OAQ | A slow OAQ makes every cron run hit its CPU limit | Per-provider timeout 8 s, breaker opens after 3 consecutive failures for 15 minutes | 1 | 9b |
| R6 | No chaos or failure-mode tests | Fallback paths are untested until the day they are needed | Tests that simulate worker down, OAQ 403, OAQ 500, partial feeds, and offline, asserting the documented behaviour | 0 | 13, 23 |

### 3.3 Security and privacy

| # | Gap | Why it matters | Fix | Tier | Plan |
|---|---|---|---|---|---|
| S1 | `PUT /v1/alerts/:installId` is unauthenticated | Anyone who guesses or captures an id can overwrite or delete another user's registration, or point pushes at a victim token | Per-install secret generated on device (32 random bytes) and kept in the Android Keystore or iOS Keychain via `expo-secure-store`, never in plain storage (decided 23 October); sent as `Authorization: Bearer`, stored on the worker as a SHA-256 hash; first PUT claims the id; mismatches return 403. **Closed by Task 19** (31 October 2026, #24): the app keeps the secret in `expo-secure-store` and sends it as `Bearer`; a 403 resets the install id and secret | 0 | 8, 19 |
| S2 | Rate limiting is described but not specified | Abuse of registration or feed endpoints runs up cost | Workers Rate Limiting binding in the worker (dashboard WAF rules need a zone, and `workers.dev` has none): 60 req/min per IP on `/v1/alerts/*`, 300 req/min on `/v1/feeds/*`, `/v1/config`, `/v1/session` and `/v1/aqi/*`; 429 with `Retry-After` | 0 | 9b |
| S3 | No secret rotation procedure | A leaked OAQ or Google key stays live | Rotation runbook; keys rotated every 180 days or on suspicion; Google key restricted by package and SHA-1 with usage alerts | 0 | 24 |
| S4 | No dependency or static analysis in CI | Known-vulnerable packages ship unnoticed | Dependabot, `pnpm audit --prod` gate, CodeQL (free for public repos), Semgrep rules for React Native | 0 | 1b |
| S5 | No SBOM | Enterprise consumers and auditors expect one | CycloneDX SBOM generated per release and attached to the GitHub release | 1 | 22 |
| S6 | Android hardening unspecified | Cleartext traffic, debuggable builds, unobfuscated code | `network_security_config` with cleartext disabled; R8 minification and resource shrinking in release; `allowBackup=false`; Play App Signing | 0 | 22 |
| S7 | No threat model | Security decisions are ad hoc | One-page STRIDE table in `docs/security/threat-model.md` covering app, worker, push, build pipeline | 0 | 24 |
| S8 | No vulnerability disclosure policy | Researchers have nowhere to report | `SECURITY.md` with contact, scope, 90-day disclosure window | 0 | 1b |
| S9 | Privacy policy not aligned to Indian law | India's Digital Personal Data Protection Act 2023 applies to any app processing Indian users' data | Policy states purpose, consent moment (the alerts toggle), retention (90 days idle), the right to erasure (Settings → Delete), and a grievance contact; consent is recorded with a timestamp in the registration | 0 | 8 (consent field), 21b |
| S10 | Children's data not addressed | Play Families policy and DPDP both ask | App declared not directed at children; no age-gated features; stated in policy and Play questionnaire | 0 | 21b |
| S11 | No Terms of Use and no third-party licence notices | Store and OSS compliance | Terms page; generated open-source licences screen in About | 0 | 21b |

### 3.4 Observability and operations

| # | Gap | Why it matters | Fix | Tier | Plan |
|---|---|---|---|---|---|
| O1 | Logs are unstructured `console.log` | Cannot query or alert | JSON log lines with `event`, `installId` hash, `durationMs`, `error`; Workers Logpush or Logs tail for incidents | 0 | 9b |
| O2 | No metrics | Cannot see trends: digests sent, failures, feed latency, registrations | Workers Analytics Engine datapoints per cron run and per request; a simple dashboard (Cloudflare GraphQL or a Grafana Cloud free tier) | 0 | 9b |
| O3 | No SLOs or alert thresholds | "Is it working?" has no definition | SLOs: `/v1/session` availability 99.9% monthly; digest sent within 15 minutes of the chosen time 99% of days; feed fetch success 99.5%; app crash-free sessions 99.5%. Alerts on burn rate | 0 | 24 |
| O4 | No runbooks | The first incident is improvised at 7 am on a smog day | Runbooks: OAQ down, worker down, push failures, feed schema change, bad advice content, key leak, Play rollout halt | 0 | 24 |
| O5 | App crash reporting is opt-in only, with no release health | Crashes in a new release are invisible until Play vitals update a day later | Keep opt-in for the detailed reporter; add a privacy-safe crash counter (no payload, just a count by version) sent to the worker with the config fetch | 1 | 1.1 |
| O6 | No status page | Users and OAQ cannot see our state | Public status page (Cloudflare or Instatus free tier) fed by the health check | 1 | 1.1 |
| O7 | No cost monitoring | A spike on Cloudflare or Google Cloud surprises the owner | Budget alerts on both accounts at USD 10 and USD 25 | 0 | 24 |

### 3.5 Quality engineering

| # | Gap | Why it matters | Fix | Tier | Plan |
|---|---|---|---|---|---|
| Q1 | No lint, format, or commit conventions | Open-source contributions arrive in every style | ESLint (typescript-eslint, react, react-native, jsx-a11y), Prettier, commitlint with Conventional Commits, Husky pre-commit; all enforced in CI | 0 | 1b |
| Q2 | No branch protection or review requirement | Anyone with push can break main | Protected `main`: PR required, CI required, one review, linear history, signed commits recommended; `CODEOWNERS` routes advice content to a named reviewer | 0 | 1b |
| Q3 | No property-based tests for the AQI math | Edge values between breakpoint rows can slip | fast-check properties: monotonic in concentration, sub-index within band bounds, round-trip of band boundaries | 0 | 2 |
| Q4 | No visual regression for the two themes and two map engines | Theme and map parity drift silently | Storybook-style screenshot tests of key components via react-native-owl or Maestro screenshots compared in CI | 1 | 1.1 |
| Q5 | No accessibility testing | TalkBack users get unlabeled numbers; colour-blind users cannot read band colours | jsx-a11y lint; RNTL assertions on labels; manual TalkBack pass in the checklist; band meaning carried by name and a pattern, never colour alone | 0 | 14, 22 |
| Q6 | No performance budget | Cold start and bundle grow unnoticed | Budgets: JS bundle under 3 MB, cold start to reading under 3 s on a Pixel 6a-class device measured by a Maestro flow in CI on an emulator | 1 | 1.1 |
| Q7 | No load test for the scheduler | Cron behaviour at 10,000 registrations is a guess | Vitest with a 10,000-registration D1 fixture asserting one run completes under 20 s CPU and sends the right count | 0 | 23 |
| Q8 | Device coverage undefined | Android fragmentation | Test matrix: Android 10, 12, 14, 15; one low-RAM device; one Xiaomi or Samsung for notification behaviour; Play pre-launch report reviewed | 0 | 22 |

### 3.6 Release engineering

| # | Gap | Why it matters | Fix | Tier | Plan |
|---|---|---|---|---|---|
| E1 | Only local and production environments | No place to test the worker or config changes safely | `staging` worker (`airtruth-staging`) with its own D1; EAS `preview` builds pointed at staging; `production` builds at production. **Done 30 October 2026** (Task 22 step 0): `airtruth-staging` and `airtruth` on workers.dev, each with its own D1, rate-limit namespaces, metrics dataset and config signing key; `APP_VARIANT` per EAS profile | 0 | 22 |
| E2 | No over-the-air update path | A copy or logic bug needs a full store release | EAS Update with `preview` and `production` channels; runtime version policy `appVersion`; rollback by republishing the previous update; native changes still go through the store | 0 | 22 |
| E3 | No release process | Versions, changelogs and tags are manual | Changesets for versioning and CHANGELOG; signed `v*` tags trigger EAS production builds; GitHub Release with SBOM and notes | 0 | 22 |
| E4 | Play policy requirements not called out | Rejection on submission | Target SDK 36 (Play requires it for new apps since 31 August 2026; React Native 0.88's default); 16 KB page size compatibility for native libraries (required for new apps on Android 15 and later); Play App Signing; Data safety and content rating completed | 0 | 22 |
| E5 | No rollback drill | Rollback is theoretical | Pre-launch drill: halt a staged rollout, publish an OTA rollback, roll back the worker with `wrangler rollback` | 0 | 22 |
| E6 | Worker deploys are manual | Drift between repo and production | GitHub Actions deploys the worker on merge to `main` (staging) and on `v*` tags (production) with `wrangler deploy`. **Closed by Task 22 step 0** (30 October 2026): `deploy-worker.yml` applies D1 migrations, deploys and checks `/v1/health`; production also by a manual run from `main`. CI deployed staging and production for the first time on 30 October | 0 | 22 |

### 3.7 Governance, documentation, people

| # | Gap | Why it matters | Fix | Tier | Plan |
|---|---|---|---|---|---|
| G1 | No support process | Users with wrong-advice reports get no answer | Support email in the policy; issue triage labels; 72-hour first-response target for wrong-advice reports; monthly content review | 0 | 24 |
| G2 | No content governance | Advice edits merge like any other change | `CODEOWNERS` on `packages/aqi/src/advice/**` requiring the content reviewer; PR template asks for the source citation | 0 | 1b |
| G3 | No maintainers, versioning or deprecation policy | Contributors do not know how decisions are made | `GOVERNANCE.md`: maintainers, decision process, semantic versioning, worker API deprecation window of 90 days | 1 | 1.1 |
| G4 | Documentation scattered | Onboarding cost | `docs/README.md` index linking PRD, design, technology, ADRs, API, runbooks, security; architecture diagram kept current | 0 | 24 |
| G5 | Bus factor of one | Everything lives in one person's head | This document set, runbooks and CI-only releases reduce it; a second maintainer is a 1.1 goal | 1 | 1.1 |

## 4. Revised architecture

```
┌─────────────────────────────┐      direct (default) or proxy, chosen by remote config
│ AirTruth app                │ ───────────────────────────────▶ OAQ CDN  /v1/*
│ • zod at every boundary     │                                   ▲
│ • backoff + retry budget    │   GET /v1/config  (signed)        │ handshake (key)
│ • remote config cache       │   GET /v1/session                 │
│ • EAS Update (OTA)          │   GET /v1/feeds/latest (proxy)    │
│ • min-version gate          │   PUT/DELETE /v1/alerts/:id       │
│ • per-install secret        │   (Bearer per-install secret)     │
└─────────────┬───────────────┘                                   │
              │ push                                              │
┌─────────────▼───────────────┐   ┌──────────────────────────────┴────────┐
│ Expo Push API               │◀──│ AirTruth worker (prod + staging)       │
│ tickets → receipts          │   │ • Hono, /v1 versioned, OpenAPI         │
└─────────────────────────────┘   │ • D1 (Time Travel, weekly R2 export)   │
                                  │ • cron */15 with lock + batches        │
┌─────────────────────────────┐   │ • circuit breaker per provider         │
│ Observability               │◀──│ • JSON logs, Analytics Engine metrics  │
│ • /v1/health + uptime check │   │ • rate limits at the edge              │
│ • SLO alerts to owner       │   └────────────────────────────────────────┘
│ • budget alerts             │
└─────────────────────────────┘
```

Changes from the 1.0 technology document: versioned worker API; remote config with kill switches and min-version; optional proxy data path; per-install authentication; cron lock and batching; push receipts; health, logs, metrics; staging environment; OTA updates; CI-driven deploys.

## 5. Service level objectives

| SLO | Target | Measured by | Alert |
|---|---|---|---|
| `/v1/session` and `/v1/config` availability | 99.9% per month | External uptime check | 2 failures in 10 minutes |
| Digest delivered within 15 minutes of chosen time | 99% of registration-days | Scheduler metric `digest_sent` versus due | Fewer than 95% in any run |
| Feed fetch success per provider | 99.5% | Scheduler metric `feed_ok` | 3 consecutive failures (breaker open) |
| App crash-free sessions | 99.5% | Play vitals | Below 99% on a new version |
| Cold start to reading | p50 under 3 s | Maestro timing in CI | Regression over 3.5 s |

## 6. Roadmap

| When | What |
|---|---|
| Now to 15 Nov (1.0) | All Tier 0 items, folded into the plan as Tasks 1b, 9b, 11b, 21b, 23, 24 and amendments to 2, 3, 8, 9, 11, 13, 14, 19, 22 |
| 1.1 (by mid December) | Tier 1: flatline detection, D1 backups, OpenAPI, circuit breaker, crash counter, status page, visual regression, performance budget, SBOM, governance doc, second maintainer |
| 2.0 (Q1 2027) | Tier 2: white-label configuration, Hindi, broader observability, external security review |

## 7. What this does not change

The product scope, the screens, the two map engines, the data licence constraints, the non-commercial stance, and the choice of Expo, Cloudflare and the shared package all stand. This document adds the scaffolding around them that a production system needs.

## 8. Decisions requested from the owner

1. ~~Accept the eight architecture principles in section 2.~~ Accepted by the owner, 22 October 2026.
2. Accept Tier 0 into the 1.0 scope, knowing it consumes one buffer day.
3. ~~Name the health-advice content reviewer for `CODEOWNERS`.~~ Decided 22 October: the owner (GitHub `ayeriq`) is the reviewer for 1.0, keeping every entry strictly to its cited source. Finding a reviewer with a medical or public health background is a 1.1 goal and is recorded as a risk.
4. ~~Provide the support and grievance contact email.~~ Decided 22 October: `airtruth@ayeriq.com` and `privacy@ayeriq.com`; created 29 October as aliases on the Zoho Mail mailbox `hello@ayeriq.com`.
5. ~~Approve creating a staging Cloudflare worker and an uptime-check account.~~ Deferred by the owner, 22 October: the Cloudflare account (staging and production workers, D1), the uptime-check account and the Google Cloud project (Maps key) are created when the plan first needs them. Worker tasks 6 to 9b run entirely locally with Miniflare and `wrangler dev`; the first deploy is needed at Task 19 (alerts end-to-end) and Task 22 step 0 (environments), around 31 October. The Google Cloud project is needed at Task 16b. The staging and production workers and their D1 databases were created on 30 October (Task 22 step 0).
