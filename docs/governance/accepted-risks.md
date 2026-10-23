# Accepted risks and deferred gaps

Production-readiness items (ids from
`docs/tech/2026-10-22-airtruth-production-readiness.md`) that a task claimed
to close but that are, as of the date shown, partly open by decision. Each
entry names what is open, why, and when it is revisited. Remove an entry when
it is closed.

| Id     | What is open                                                                                                                                              | Why                                                                                                                                                                    | Revisit                                                                                                                     |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| S4     | Semgrep rules for React Native are not in CI. ESLint (typescript-eslint strict, react, react-hooks, react-native, jsx-a11y), CodeQL and `pnpm audit` are. | Task 1b's text does not include Semgrep; no React Native rule pack was chosen.                                                                                         | Task 22 release checklist, or earlier if a maintained rule pack is found.                                                   |
| Q2, G2 | Required approvals is 0 and code-owner review is off, so the health-advice reviewer's approval is not enforced by GitHub.                                 | GitHub forbids a PR author approving their own PR; with one maintainer any review requirement deadlocks merging. Status checks remain required.                        | The day a second maintainer joins `@ayeriq/maintainers` (Task 24 checklist).                                                |
| Q1     | ESLint is pinned to 9.x and TypeScript to 5.x.                                                                                                            | eslint-plugin-react, eslint-plugin-react-native and eslint-plugin-jsx-a11y crash on ESLint 10; typescript-eslint rejects TypeScript 7. Dependabot ignores both majors. | When the plugins publish support; remove the ignores in `.github/dependabot.yml`.                                           |
| Q1     | jsx-a11y catches little in React Native because its rules key on DOM elements.                                                                            | The plugin is web-first.                                                                                                                                               | Accessibility-label requirements (spec §7.1, Global Constraints) are tested with React Native Testing Library from Task 14. |

Recorded 23 October 2026.
