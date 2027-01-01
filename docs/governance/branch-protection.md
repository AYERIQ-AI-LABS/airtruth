# Branch protection and repository settings

These are the exact settings the owner applies to `github.com/AYERIQ-AI-LABS/airtruth`
once the repository is pushed. They are the GitHub side of the quality gates
in CI; without them the gates are advisory.

## Code owners

The repository belongs to the `AYERIQ-AI-LABS` organisation. The owner's
GitHub user account is `ayeriq`, which has admin access to the repository.
For 1.0, `.github/CODEOWNERS` names `@ayeriq` directly as the owner of every
path, including the health-advice content. A user account with write access
is a valid code owner, so nothing has to be created first.

When a second maintainer or a medical reviewer joins, create two teams under
the organisation (Settings → Teams), give each **Write** access to this
repository, and switch `.github/CODEOWNERS` to them:

| Team                               | Purpose                                                        | Members                                   |
| ---------------------------------- | -------------------------------------------------------------- | ----------------------------------------- |
| `@AYERIQ-AI-LABS/maintainers`      | May approve and merge code changes                             | Owner and the second maintainer           |
| `@AYERIQ-AI-LABS/advice-reviewers` | Reviews health-advice content under `packages/aqi/src/advice/` | Owner, then a medical reviewer when found |

## Prerequisite: labels

The issue templates and Dependabot config apply labels that GitHub does not
create by default. Create them under Issues → Labels: `triage`,
`advice-content`, `translation`, `dependencies`, `ci`.

## Rulesets → New branch ruleset: `main`

**Applied on 1 January 2027**, the day the repository went public (ruleset
id 31027799). Until then `main` was unprotected: the `AYERIQ-AI-LABS`
organisation is on the free plan, and GitHub rejects rulesets on a private
repository on that plan. The two required checks are pinned to the GitHub
Actions app, so no other integration can report them.

| Setting                                                            | Value                                                                                                                                           |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Enforcement status                                                 | Active                                                                                                                                          |
| Target branches                                                    | Include default branch (`main`)                                                                                                                 |
| Restrict deletions                                                 | On                                                                                                                                              |
| Require linear history                                             | Off (merge method is the maintainer's choice, see note)                                                                                         |
| Require a pull request before merging                              | On                                                                                                                                              |
| → Required approvals                                               | **0 while there is one maintainer** (see note). 1 once a second maintainer joins.                                                               |
| → Dismiss stale pull request approvals when new commits are pushed | On                                                                                                                                              |
| → Require review from Code Owners                                  | **Off while there is one maintainer** (see note). On once a second maintainer joins.                                                            |
| → Require approval of the most recent reviewable push              | **Off while there is one maintainer** (it demands approval by someone other than the pusher). On once a second maintainer joins.                |
| → Require conversation resolution before merging                   | On                                                                                                                                              |
| → Allowed merge methods                                            | Merge, squash and rebase all allowed (see note on merge method)                                                                                 |
| Require status checks to pass                                      | On                                                                                                                                              |
| → Require branches to be up to date before merging                 | On                                                                                                                                              |
| → Required checks                                                  | `ci` and `codeql` (job names; `codeql` is the aggregate job that fails unless every CodeQL analysis succeeded; add `ios-prebuild` from Task 22) |
| Block force pushes                                                 | On                                                                                                                                              |
| Require signed commits                                             | Off for 1.0 (revisit once a second maintainer joins)                                                                                            |
| Bypass list                                                        | Empty. The owner follows the same rules.                                                                                                        |

**Note on approvals (23 October 2026).** GitHub does not let a pull request
author approve their own PR. With a single maintainer, any review requirement
would make every PR unmergeable without turning protection off, which is
worse than not requiring review. So for 1.0 the gate is the status checks
(`ci`, `codeql`), still required on every PR, and review is a process rule.
The day a second maintainer joins, set required
approvals to 1 and turn on code-owner review and most-recent-push approval;
this is a checklist item in Task 24 and is recorded in
[accepted-risks.md](accepted-risks.md).

**Note on merge method (owner decision, 23 October 2026).** There is no hard
rule on how a PR lands: merge commit, squash or rebase are all allowed, and
the maintainer picks per PR. Commit conventions are still enforced where
they already are: the commit-msg hook checks every commit a contributor
makes, and CI checks the PR title, so `main` reads cleanly whichever method
is used. A rough guide, not a rule: squash a PR whose branch is
work-in-progress noise; merge a PR whose individual commits are meaningful
and you want to keep them; rebase when the branch is already clean and you
want a straight line.

Repository admins are **not** exempted from the ruleset. An emergency hotfix
still goes through a PR with green checks; do not toggle protection off.

## Settings → General

| Setting                            | Value                                                          |
| ---------------------------------- | -------------------------------------------------------------- |
| Default branch                     | `main`                                                         |
| Allow merge commits                | On                                                             |
| Allow squash merging               | On, default commit message: pull request title and description |
| Allow rebase merging               | On                                                             |
| Automatically delete head branches | On                                                             |
| Allow auto-merge                   | On                                                             |
| Issues                             | On, with the templates in `.github/ISSUE_TEMPLATE/`            |
| Discussions                        | Off for 1.0                                                    |
| Wikis                              | Off (docs live in `docs/`)                                     |

## Settings → Code security

| Setting                         | Value                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private vulnerability reporting | On (see `SECURITY.md`)                                                                                                                                                                                                                                                                                                                                                                   |
| Dependency graph                | On                                                                                                                                                                                                                                                                                                                                                                                       |
| Dependabot alerts               | On                                                                                                                                                                                                                                                                                                                                                                                       |
| Dependabot security updates     | On                                                                                                                                                                                                                                                                                                                                                                                       |
| Dependabot version updates      | On (config in `.github/dependabot.yml`)                                                                                                                                                                                                                                                                                                                                                  |
| Code scanning                   | Not switched on yet (#46). The repository has been public since 1 January 2027, so GitHub now accepts CodeQL result uploads, but `.github/workflows/codeql.yml` still writes the SARIF to disk and fails via `scripts/codeql-gate.mjs` on any security or error-level finding (see `accepted-risks.md`, S4). #46 enables code scanning here and switches the workflow back to uploading. |
| Secret scanning                 | On                                                                                                                                                                                                                                                                                                                                                                                       |
| Push protection                 | On                                                                                                                                                                                                                                                                                                                                                                                       |

## Settings → Actions

| Setting                                                  | Value                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Actions permissions                                      | Allow actions created by GitHub, actions by Marketplace verified creators, **and the specified actions** `pnpm/action-setup@*`, `ReactiveCircus/android-emulator-runner@*`, `cloudflare/wrangler-action@*` and `gradle/actions/setup-gradle@*`. These are the third-party actions the workflows use. pnpm's action is not from a verified creator; the other three are listed so that CI does not depend on their verified status |
| Workflow permissions                                     | Read repository contents and packages permissions                                                                                                                                                                                                                                                                                                                                                                                 |
| Allow GitHub Actions to create and approve pull requests | Off                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Require approval for all outside collaborators           | On                                                                                                                                                                                                                                                                                                                                                                                                                                |

When a workflow adds another third-party action, add it to the specified
list in the same PR.

## Settings → Environments (from Task 22)

Not set up yet. GitHub Environments in a private repository need a paid
plan (Task 22 step 0, P3), so while the repository was private the deploy
secrets were made repository secrets. The repository has been public since
1 January 2027 and Environments are now available, but the secrets have not
been moved, because only the owner can enter their values again. Until they
are moved, production is guarded by its ref instead: `deploy-worker.yml` deploys
production only from a `v*` tag on a commit already on `main`, or a manual
run on `main` (`scripts/deploy-ref.mjs`). It refuses a manual production run
from any other branch and any manual run from a tag, and `release.yml`
refuses a tag that is not on `main`. The secrets are set only on the steps
that use them. Nobody has to approve a production deploy (accepted-risks).

Repository secrets:

| Secret                         | Used by                         | What                                                                |
| ------------------------------ | ------------------------------- | ------------------------------------------------------------------- |
| `CLOUDFLARE_WORKERS_API_TOKEN` | `deploy-worker.yml`             | a custom token, this account only: Workers Scripts Edit and D1 Edit |
| `CLOUDFLARE_ACCOUNT_ID`        | `deploy-worker.yml`, `site.yml` | the account id                                                      |
| `EXPO_TOKEN`                   | `release.yml`                   | an Expo robot or personal token for `ayeriq-ai-labs`                |

To finish this, move them into `staging` and `production` environments, give `production` the owner as required reviewer and limit it
to `main` and `v*` tags.

## Settings → Pages

Not used. GitHub Pages cannot serve this repository while it is private on
the free plan, so the public site (`docs/site/`: privacy policy and licences)
is deployed to the Cloudflare Pages project `airtruth-site` by
`.github/workflows/site.yml` and served at `https://airtruth.ayeriq.com`
(Task 21, D1). It went live on 29 October 2026. It needed, once:

- the Pages project `airtruth-site` (production branch `main`) and an API token
  with _Account → Cloudflare Pages → Edit_;
- the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`;
- the custom domain `airtruth.ayeriq.com` on the project, and the CNAME
  `airtruth` → `airtruth-site.pages.dev` in ayeriq.com's DNS.

## Checklist for the owner

- [x] The CODEOWNERS file shows no errors (the API reports none, 1 January 2027)
- [x] Labels `triage`, `advice-content`, `translation`, `dependencies`, `ci` created (23 October 2026)
- [x] Ruleset `main` created with the table above (approvals 0, code-owner review and most-recent-push approval off, for now) (1 January 2027)
- [x] Required checks `ci` and `codeql` selected (1 January 2027)
- [x] Actions policy includes `pnpm/action-setup@*` (1 January 2027)
- [x] Private vulnerability reporting enabled (1 January 2027)
- [x] Secret scanning and push protection enabled (1 January 2027)
- [x] All three merge methods allowed; head-branch deletion enabled (1 January 2027)
- [ ] When a second maintainer joins: teams `@AYERIQ-AI-LABS/maintainers` and `@AYERIQ-AI-LABS/advice-reviewers` created and CODEOWNERS switched to them; approvals 1, code-owner review on, most-recent-push approval on; medical reviewer added to `@AYERIQ-AI-LABS/advice-reviewers`
