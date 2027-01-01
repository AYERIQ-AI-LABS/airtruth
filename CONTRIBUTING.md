# Contributing to AirTruth

Thank you for helping. AirTruth is a small, non-commercial project; the rules
below exist to keep it correct, honest and easy to build.

## Setting up

```bash
corepack enable          # Node 22 or 24: installs the pnpm pinned in package.json
                         # (newer Node without corepack: npm i -g pnpm)
pnpm install
pnpm -r typecheck
pnpm -r test
pnpm lint
```

No paid accounts or keys are needed to build and test. The map works with
MapLibre and OpenFreeMap out of the box; Google Maps activates only when a
key is supplied at build time.

## Repository layout

- `packages/aqi`: pure TypeScript, no React, no platform code. Vitest.
- `worker`: Cloudflare Worker (Hono, D1). Vitest with the Workers pool.
- `app`: Expo Router app. Jest (`jest-expo`) and React Native Testing Library.

Run one workspace's tests with `pnpm --filter <name> test`, for example
`pnpm --filter @airtruth/aqi test`.

## Rules that apply to every change

- **TypeScript strict.** No `any`. `@ts-ignore` is banned by lint; where a
  suppression is unavoidable use `@ts-expect-error` with a description.
- **Tests first.** Behaviour changes come with a test that failed before the
  change. `pnpm -r typecheck`, `pnpm lint` and `pnpm -r test` must be green.
- **Cross-platform.** App code builds for Android and iOS. Nothing is guarded
  by `Platform.OS === 'android'` unless the iOS path is implemented in the
  same change.
- **Expo modules through wrappers.** Every `expo-*` module except `expo-router`
  is imported only via `app/src/platform/`. ESLint enforces this.
- **Strings through i18n.** Every user-visible string lives in
  `app/src/i18n/en.json`.
- **Colour never carries meaning alone.** Every band is named in text next to
  its colour.
- **No telemetry.** No analytics SDKs, no ads, no purchases. Crash reporting
  stays opt-in and off by default.
- **Logs from the worker** are single-line JSON with an `event` field.

## Health advice content

The advice shown for each AQI band and group (`packages/aqi/src/advice/en.json`)
is the most sensitive content in the app. Changes to it must be:

1. **Sourced.** Every entry traces to a quote in
   [`packages/aqi/src/advice/SOURCES.md`](packages/aqi/src/advice/SOURCES.md):
   CPCB's health advisory for the band, the Ministry of Health and Family
   Welfare (NPCCHH) air pollution advisory, or WHO guidance. Nothing is
   invented; add the quote there before an entry relies on it. Where an entry
   repeats the general advice, its `source` ends `(general advice)`.
2. **Cited in the file.** The citation lives next to the text, in the schema's
   `source` field, not only in the pull request.
3. **Schema-checked.** `pnpm check:advice` (part of `pnpm check` and CI)
   validates every advice file against the zod schema. It fails on a missing
   group or band, an unknown key, an over-long field, an uncited source, or a
   `(general advice)` suffix that does not match whether the entry repeats the
   general precautions.
4. **Reviewed by the content owner.** `CODEOWNERS` requests review from the
   advice reviewers for anything under `packages/aqi/src/advice/`; a
   maintainer does not merge such a change without that review (enforced by
   GitHub once a second maintainer joins, see `docs/governance/`).
5. **Not medical advice.** Every card shows "General guidance, not medical
   advice." Do not word entries as diagnoses or prescriptions.

If you believe an advice entry is wrong, open an issue with the
**Wrong advice** template rather than a pull request; it asks for the band,
the group, what is wrong and the source you are relying on.

## Pull requests

- One topic per PR. Small is good.
- Commit messages follow Conventional Commits. Types: `feat`, `fix`, `chore`,
  `docs`, `test`, `refactor`, `ci`, `perf`, `revert`. Optional scopes: `aqi`,
  `worker`, `app`, `deps`, `ci`, `docs`, `ops`, `release`. The commit-msg hook
  and the PR-title check enforce this (`commitlint.config.js`).
  Example: `fix(aqi): treat future last_seen as stale`.
- The PR template asks what changed, why, how you tested it and whether any
  user-visible string, advice entry or privacy behaviour changed.
- CI must pass: typecheck, lint, tests, dependency audit and CodeQL.
- A maintainer reviews every PR. Expect questions about tests and edge cases.

## Licensing of contributions

AirTruth's code is released under the GNU AGPL-3.0 (see [LICENSE](LICENSE)).
By opening a pull request, you agree that:

1. your contribution is licensed under the AGPL-3.0-only, like the rest of
   the code;
2. you also grant AYERIQ AI LABS a perpetual, worldwide, non-exclusive,
   royalty-free and irrevocable licence to use, change and distribute your
   contribution, and to release it under other licence terms as well. This
   keeps AirTruth able to ship on app stores whose terms conflict with the
   AGPL and to offer the code under other terms in future;
3. the contribution is your own work, or you otherwise have the right to
   grant the above.

You keep the copyright in your contribution.

## Translations

1.0 ships in English. Translation contributions are welcome through the
**Translation** issue template so we can plan them in; the string file and
the advice file are the two things to translate.

## Reporting problems

- Bugs: the **Bug** issue template (device, Android version, steps).
- Security: see [SECURITY.md](SECURITY.md). Please do not open a public issue.
- Conduct: see [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
