---
paths:
  - 'packages/aqi/**'
---

# packages/aqi rules

- **Keep this package free of React and platform APIs.** The worker and the app both run it, and `tsconfig` (`lib: ES2022`, `types: []`) rejects DOM and Node globals in `src/` and `test/`. The one exception is `scripts/` (dev tooling, not shipped: `files` is `src` only), which has its own `tsconfig` with Node types. Never import from `scripts/` into `src/`.
- **Export everything public through `src/index.ts`.** Consumers import only `@airtruth/aqi`, never deep paths, so internals can move.
- **Round to the table's `PRECISION` only to pick the breakpoint row and to decide `capped`. Interpolate on the raw value.** This was settled in PR #52. CPCB publishes no rounding rule, so do not "fix" it without an owner decision.
- **Keep the two staleness limits separate.** `STALE_MINUTES` (120) decides whether a station counts at all. The Now banner shows at 90 minutes because CPCB publishes about an hour behind (spec §7.1, owner decision in PR #53). Do not unify them.
- **Keep `parseFeed` per-record.** A malformed station is dropped and counted; only a malformed envelope throws. Settled in PR #53, so that one bad record cannot hide a provider's other stations.
- **Store health advice (`src/advice/`) as data validated by its zod schema.** Every entry cites CPCB, MoHFW or WHO in `source`. Never invent advice or word an entry as a diagnosis or prescription. It is health guidance shipped to the public.
