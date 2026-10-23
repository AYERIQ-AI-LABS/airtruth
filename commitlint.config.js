// Conventional Commits, scoped to this repository's workspaces.
// Examples: feat(aqi): add CPCB breakpoints | fix(worker): retry Expo push | chore: bump deps
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'type-enum': [
      2,
      'always',
      ['feat', 'fix', 'chore', 'docs', 'test', 'refactor', 'ci', 'perf', 'revert'],
    ],
    'scope-enum': [2, 'always', ['aqi', 'worker', 'app', 'deps', 'ci', 'docs', 'release']],
    'scope-empty': [0],
    'subject-case': [2, 'never', ['sentence-case', 'start-case', 'pascal-case', 'upper-case']],
    'header-max-length': [2, 'always', 100],
    'body-max-line-length': [1, 'always', 100],
  },
};
