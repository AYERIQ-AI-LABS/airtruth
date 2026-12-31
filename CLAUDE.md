# CLAUDE.md

AirTruth: a free, non-commercial, open-source Indian AQI app. 1.0 is live on Google Play (launched December 2026), so changes must stay compatible with the installed app. Android ships first, but all app code must also build for iOS.

## Commands

pnpm comes from corepack (`corepack enable`), not a global install. The version is pinned in `package.json` `packageManager`. Node 22.

```bash
pnpm install --frozen-lockfile
pnpm check        # the real gate, mirrors CI: typecheck, lint, lint:smoke, format:check, test, check:advice, prod audit
pnpm --filter @airtruth/aqi test                                   # one workspace
pnpm --filter @airtruth/aqi exec vitest run test/aqi.test.ts       # one file
pnpm --filter @airtruth/aqi exec vitest run -t "PM2.5 900 caps"    # by test name
pnpm format       # Prettier owns formatting; CI fails on format:check
```

Run `pnpm check` before calling any change done. Passing `pnpm test` alone is not enough, because CI also runs lint:smoke, format:check, the advice content check and the audit. CI also runs commitlint on the PR title, which `pnpm check` does not, so write the title as a Conventional Commit too.

## Layout

A pnpm monorepo, TypeScript strict throughout. `packages/aqi` (`@airtruth/aqi`) holds the pure domain logic (CPCB AQI, station validity, geo) that the app and the worker share. It ships TS source with no build step, and its public API is the `src/index.ts` barrel. `worker/` (`@airtruth/worker`: Cloudflare Worker, Hono + D1, tested in workerd with `@cloudflare/vitest-plugin`) has the `/v1` app, the D1 migrations and the OAQ session proxy; later plan tasks add feeds, alerts and the scheduler. `app/` (`@airtruth/app`: Expo SDK 58 + Expo Router, Jest with `jest-expo` and React Native Testing Library) has the tab shell, theme tokens and i18n; later plan tasks add the screens. The app fetches the OAQ feeds directly and computes AQI on the device. The worker holds the OAQ key, runs alerts and serves widgets. Specs and plans are in `docs/`, and repo tooling is in `scripts/`. Workspace-specific rules are in `.claude/rules/` and load when you touch those paths.

## Conventions

- **TDD for every code change** unless the owner says to skip it for that change. Write a failing test, watch it fail on an assertion (not an import error), then write the least code that passes it, then refactor. A bug fix starts with a test that reproduces it. Later tasks build on these modules, and tests written afterwards miss the cases that matter.
- **Never weaken or delete a test to make it pass.** If the test itself is wrong, say so and fix it as a separate step, so that a real regression cannot hide inside the fix.
- **Use fast-check property tests where an input range matters**, as `aqi.property.test.ts` does. The plan's Review Focus cases are the minimum, not the target.
- **Keep domain rules in `packages/aqi` only.** Screens and the worker's handlers call into it and never re-derive AQI or validity. If two copies drift, the app and the alerts show different numbers.
- **Pass in the clock (`now`), `fetch`, storage and the D1 handle as parameters.** Then logic can be tested without a network or a device. Do not wrap code in an interface or factory when it has one implementation and no I/O.
- **Keep the plan and spec in sync.** When code changes an interface or behaviour that `docs/superpowers/plans/` or `docs/superpowers/specs/` describes, update those documents in the same PR. Later tasks are written against them.
- **Cite production-readiness gap ids** (S1, R3, ... from `docs/tech/`). Close each gap in the PR of the task that cites it. If you defer a gap, record it in `docs/governance/accepted-risks.md`.

## Hard rules

- **Keep the app non-commercial: no ads, purchases or analytics SDKs.** The OAQ data licence is CC BY-NC-SA 4.0.
- **Never let `OAQ_API_KEY` reach the app or the repo.** It lives only as a Worker secret, and the app gets short-lived signatures from the worker.
- **Do not bump the ESLint (9.x) or TypeScript (5.x) majors.** The React Native ESLint plugins crash on ESLint 10, and typescript-eslint rejects TypeScript 7. Each pin has its own reason, so lift them separately (accepted-risks Q1).
- **Never push to `main`; every change goes through a PR.** GitHub cannot enforce this yet: the org is on the free plan, which has no rulesets for a private repo, so the ruleset in `docs/governance/branch-protection.md` waits until the repo goes public (#51). A PR is the only place CI and CodeQL run before the merge.

## Workflow

- **Keep the main checkout on `main`.** Do all branch work in a worktree under `.claude/worktrees/`. Other sessions use the main checkout, and switching its branch breaks them.
  - New branch: run `git fetch origin`, then `git worktree add --no-track -b <branch> .claude/worktrees/<name> origin/main`, then `git push -u origin <branch>` on the first push. Without the fetch, the branch starts from a stale `origin/main`. `--no-track` stops the branch from tracking `main`.
  - Existing branch: `git worktree add .claude/worktrees/<name> <branch>`.
- **Write commits and PR titles as Conventional Commits.** The types and scopes are in `commitlint.config.js`, and CI also checks the PR title.
- **End every commit with a `Co-Authored-By:` trailer naming the model in this session.** Never copy the trailer from an earlier commit, because it would credit the wrong model.
- **Use the GitHub issues on `AYERIQ-AI-LABS/airtruth` as the tracker.** Read each issue's title for its plan task, its milestone (1.0, 1.1 or Later) and its label (P0, P1 or P2). Issues do not map one-to-one to tasks: some are gap items or owner actions. The plan is `docs/superpowers/plans/2026-10-22-airtruth-1.0.md`, and its Global Constraints and Review Focus are binding.

## Gotchas

- A new worktree has no `node_modules`. Run `pnpm install --frozen-lockfile` before testing.
- The app no longer runs in Expo Go, because MMKV is native. It runs in the EAS development build (`app/README.md`). Only a native change needs a new `eas build`; JavaScript reloads through Metro. Under Jest, `jest.setup.js` mocks `react-native-nitro-modules`, or importing MMKV throws.
- The pre-commit hook runs ESLint and Prettier on staged files and folds its rewrites into the commit. Check them with `git show HEAD`, not `git diff`, which shows nothing afterwards.
- Run `expo install`, `expo install --check` and `expo-doctor` with `EXPO_OFFLINE=1` set on the same command line. Online, they take Expo's newest patches, which can be under pnpm's one-day release age, and pnpm then quietly writes `minimumReleaseAgeExclude` entries. Never commit those (Task 10 plan, D4).
- After you edit `eslint.config.js`, run `pnpm lint:smoke`. It proves the config on app-, worker- and package-shaped files that do not exist in the repo yet.
