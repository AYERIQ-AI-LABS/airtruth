---
paths:
  - 'packages/aqi/**'
---

# packages/aqi rules

- **Keep this package free of React and platform APIs.** The worker and the app both run it, and `tsconfig` (`lib: ES2022`, `types: []`) rejects DOM and Node globals.
- **Export everything public through `src/index.ts`.** Consumers import only `@airtruth/aqi`, never deep paths, so internals can move.
- **Round to the table's `PRECISION` only to pick the breakpoint row and to decide `capped`. Interpolate on the raw value.** This was settled in PR #52. CPCB publishes no rounding rule, so do not "fix" it without an owner decision.
- **Store health advice (`src/advice/`) as data validated by its zod schema.** Every entry cites CPCB, MoHFW or WHO in `source`. Never invent advice or word an entry as a diagnosis or prescription. It is health guidance shipped to the public.
