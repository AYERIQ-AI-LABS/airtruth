# Branch protection and repository settings

These are the exact settings the owner applies to `github.com/ayeriq/airtruth`
once the repository is pushed. They are the GitHub side of the quality gates
in CI; without them the gates are advisory.

## Prerequisite: teams

`ayeriq` is an organisation account, which GitHub does not accept as a code
owner. Before applying the ruleset, create two teams under the organisation
(Settings → Teams), give each **Write** access to this repository, and add the
owner to both:

| Team                       | Purpose                                                        | Members for 1.0                           |
| -------------------------- | -------------------------------------------------------------- | ----------------------------------------- |
| `@ayeriq/maintainers`      | May approve and merge code changes                             | Owner                                     |
| `@ayeriq/advice-reviewers` | Reviews health-advice content under `packages/aqi/src/advice/` | Owner, then a medical reviewer when found |

`.github/CODEOWNERS` refers to these teams.

## Rulesets → New branch ruleset: `main`

| Setting                                                            | Value                                                                                                                                           |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Enforcement status                                                 | Active                                                                                                                                          |
| Target branches                                                    | Include default branch (`main`)                                                                                                                 |
| Restrict deletions                                                 | On                                                                                                                                              |
| Require linear history                                             | On                                                                                                                                              |
| Require a pull request before merging                              | On                                                                                                                                              |
| → Required approvals                                               | **0 while there is one maintainer** (see note). 1 once a second maintainer joins.                                                               |
| → Dismiss stale pull request approvals when new commits are pushed | On                                                                                                                                              |
| → Require review from Code Owners                                  | **Off while there is one maintainer** (see note). On once a second maintainer joins.                                                            |
| → Require approval of the most recent reviewable push              | On                                                                                                                                              |
| → Require conversation resolution before merging                   | On                                                                                                                                              |
| → Allowed merge methods                                            | Squash only (keeps Conventional Commit titles as the history)                                                                                   |
| Require status checks to pass                                      | On                                                                                                                                              |
| → Require branches to be up to date before merging                 | On                                                                                                                                              |
| → Required checks                                                  | `ci` and `codeql` (job names; `codeql` is the aggregate job that fails unless every CodeQL analysis succeeded; add `ios-prebuild` from Task 22) |
| Block force pushes                                                 | On                                                                                                                                              |
| Require signed commits                                             | Off for 1.0 (revisit once a second maintainer joins)                                                                                            |
| Bypass list                                                        | Empty. The owner follows the same rules.                                                                                                        |

**Note on approvals (23 October 2026).** GitHub does not let a pull request
author approve their own PR. With a single maintainer, "Required approvals 1"
or "Require review from Code Owners" would make every PR unmergeable without
turning protection off, which is worse than not requiring review. So for 1.0
the gate is the status checks (`ci`, `codeql`), still required on every PR,
and review is a process rule. The day a second maintainer joins
`@ayeriq/maintainers`, set required approvals to 1 and turn on code-owner
review; this is a checklist item in Task 24.

Repository admins are **not** exempted from the ruleset. An emergency hotfix
still goes through a PR with green checks; do not toggle protection off.

## Settings → General

| Setting                            | Value                                                          |
| ---------------------------------- | -------------------------------------------------------------- |
| Default branch                     | `main`                                                         |
| Allow merge commits                | Off                                                            |
| Allow squash merging               | On, default commit message: pull request title and description |
| Allow rebase merging               | Off                                                            |
| Automatically delete head branches | On                                                             |
| Allow auto-merge                   | On                                                             |
| Issues                             | On, with the templates in `.github/ISSUE_TEMPLATE/`            |
| Discussions                        | Off for 1.0                                                    |
| Wikis                              | Off (docs live in `docs/`)                                     |

## Settings → Code security

| Setting                         | Value                                                         |
| ------------------------------- | ------------------------------------------------------------- |
| Private vulnerability reporting | On (see `SECURITY.md`)                                        |
| Dependency graph                | On                                                            |
| Dependabot alerts               | On                                                            |
| Dependabot security updates     | On                                                            |
| Dependabot version updates      | On (config in `.github/dependabot.yml`)                       |
| Code scanning                   | CodeQL via `.github/workflows/codeql.yml` (not default setup) |
| Secret scanning                 | On                                                            |
| Push protection                 | On                                                            |

## Settings → Actions

| Setting                                                  | Value                                                                                               |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Actions permissions                                      | Allow `ayeriq` actions and reusable workflows, plus actions created by GitHub and verified creators |
| Workflow permissions                                     | Read repository contents and packages permissions                                                   |
| Allow GitHub Actions to create and approve pull requests | Off                                                                                                 |
| Require approval for all outside collaborators           | On                                                                                                  |

## Settings → Environments (from Task 22)

Two environments, `staging` and `production`, each holding the Cloudflare
and EAS secrets for that deployment. `production` has a required reviewer
(the owner) and is limited to the `main` branch.

## Settings → Pages

Source: GitHub Actions, serving `docs/privacy-policy.md` as the published
privacy policy URL used in the store listing (Task 21).

## Checklist for the owner

- [ ] Teams `@ayeriq/maintainers` and `@ayeriq/advice-reviewers` created with write access; owner in both
- [ ] Ruleset `main` created with the table above (approvals 0, code-owner review off, for now)
- [ ] Required checks `ci` and `codeql` selected after the first workflow runs
- [ ] Private vulnerability reporting enabled
- [ ] Secret scanning and push protection enabled
- [ ] Squash-only merging and head-branch deletion enabled
- [ ] When a second maintainer joins: approvals 1, code-owner review on, medical reviewer added to `@ayeriq/advice-reviewers`
