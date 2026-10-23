// Conventional Commits, scoped to this repository's workspaces.
// Examples: feat(aqi): add CPCB breakpoints | fix(worker): retry Expo push | chore: bump deps
// Subjects may start with a capital where the word is a proper noun or acronym
// (CPCB, Expo), as the plan's own commit messages do; only ALL-CAPS subjects are rejected.
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'type-enum': [
      2,
      'always',
      ['feat', 'fix', 'chore', 'docs', 'test', 'refactor', 'ci', 'perf', 'revert'],
    ],
    'scope-enum': [2, 'always', ['aqi', 'worker', 'app', 'deps', 'ci', 'docs', 'ops', 'release']],
    'scope-empty': [0],
    'subject-case': [2, 'never', ['upper-case']],
    'header-max-length': [2, 'always', 100],
    'body-max-line-length': [1, 'always', 100],
  },
};
