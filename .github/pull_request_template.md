## What changed

<!-- One or two sentences. Link the issue if there is one: Closes #123 -->

## Why

<!-- The user-facing reason, or the plan task this implements (e.g. Task 7). -->

## How I tested it

<!-- Commands run and what you saw. Device/emulator for app changes. -->

- [ ] `pnpm -r typecheck`
- [ ] `pnpm lint` and `pnpm format:check`
- [ ] `pnpm -r test` (new or changed behaviour has a test that failed first)

## Checklist

- [ ] Title follows Conventional Commits (`feat(app): ...`, `fix(worker): ...`, `chore: ...`)
- [ ] No `expo-*` import outside `app/src/platform/` (except `expo-router`)
- [ ] App code builds for both Android and iOS (no Android-only guard without an iOS path)
- [ ] Every new user-visible string is in `app/src/i18n/en.json`
- [ ] Colour never carries meaning alone; bands are named in text

## Does this PR change any of the following?

| Area                                               | Yes/No | Notes                                           |
| -------------------------------------------------- | ------ | ----------------------------------------------- |
| Health-advice content (`packages/aqi/src/advice/`) |        | Source cited in the file?                       |
| Data sent off-device or stored by the worker       |        | Privacy policy updated?                         |
| Worker API contract (`/v1/*`)                      |        | Backward compatible with released app versions? |
| Dependencies                                       |        | Licence and maintenance checked?                |
