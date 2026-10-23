# Branch protection and repository settings

These are the exact settings the owner applies to `github.com/ayeriq/airtruth`
once the repository is pushed. They are the GitHub side of the quality gates
in CI; without them the gates are advisory.

## Rulesets → New branch ruleset: `main`

| Setting                                                            | Value                                                               |
| ------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Enforcement status                                                 | Active                                                              |
| Target branches                                                    | Include default branch (`main`)                                     |
| Restrict deletions                                                 | On                                                                  |
| Require linear history                                             | On                                                                  |
| Require a pull request before merging                              | On                                                                  |
| → Required approvals                                               | 1                                                                   |
| → Dismiss stale pull request approvals when new commits are pushed | On                                                                  |
| → Require review from Code Owners                                  | On                                                                  |
| → Require approval of the most recent reviewable push              | On                                                                  |
| → Require conversation resolution before merging                   | On                                                                  |
| → Allowed merge methods                                            | Squash only (keeps Conventional Commit titles as the history)       |
| Require status checks to pass                                      | On                                                                  |
| → Require branches to be up to date before merging                 | On                                                                  |
| → Required checks                                                  | `ci` and `codeql` (both job names; add `ios-prebuild` from Task 22) |
| Block force pushes                                                 | On                                                                  |
| Require signed commits                                             | Off for 1.0 (revisit once a second maintainer joins)                |
| Bypass list                                                        | Empty. The owner follows the same rules.                            |

Repository admins are **not** exempted. If an emergency hotfix must land,
open the PR, let CI run, and self-merge with the approval of the other
maintainer; do not toggle protection off.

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

- [ ] Ruleset `main` created with the table above
- [ ] Required checks `ci` and `codeql` selected after the first workflow runs
- [ ] CODEOWNERS reviewed; medical reviewer added when found
- [ ] Private vulnerability reporting enabled
- [ ] Secret scanning and push protection enabled
- [ ] Squash-only merging and head-branch deletion enabled
