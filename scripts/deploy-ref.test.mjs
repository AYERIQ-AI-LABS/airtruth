// Tests for scripts/deploy-ref.mjs: which worker a deploy-worker.yml run
// deploys, and whether a tagged commit is on main (Task 22 step 0, final review).
// Run: node --test scripts/deploy-ref.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { chooseTarget, isOnMain } from './deploy-ref.mjs';

const onMain = () => true;
const offMain = () => false;

test('a push to main deploys staging', () => {
  assert.equal(
    chooseTarget({ event: 'push', ref: 'refs/heads/main', input: '', onMain }),
    'staging',
  );
});

test('a v tag on main deploys production', () => {
  assert.equal(
    chooseTarget({ event: 'push', ref: 'refs/tags/v1.0.0', input: '', onMain }),
    'production',
  );
});

// Final review I2: a tag can sit on a commit no PR or CI run checked.
test('a v tag whose commit is not on main is refused', () => {
  assert.throws(
    () => chooseTarget({ event: 'push', ref: 'refs/tags/v1.0.0', input: '', onMain: offMain }),
    /refs\/tags\/v1\.0\.0 is not on main/,
  );
});

test('a manual run deploys the chosen target from main', () => {
  for (const input of ['staging', 'production']) {
    assert.equal(
      chooseTarget({ event: 'workflow_dispatch', ref: 'refs/heads/main', input, onMain }),
      input,
    );
  }
});

test('a manual staging run from a branch deploys staging', () => {
  assert.equal(
    chooseTarget({
      event: 'workflow_dispatch',
      ref: 'refs/heads/feat/x',
      input: 'staging',
      onMain,
    }),
    'staging',
  );
});

test('a manual production run from a branch is refused', () => {
  assert.throws(
    () =>
      chooseTarget({
        event: 'workflow_dispatch',
        ref: 'refs/heads/feat/x',
        input: 'production',
        onMain,
      }),
    /only from main or a v\* tag, not refs\/heads\/feat\/x/,
  );
});

// Final review I1: started from a tag with "staging" chosen, the old code
// deployed production because the tag rule came first.
test('a manual run from a tag is refused, whichever target is chosen', () => {
  for (const input of ['staging', 'production']) {
    assert.throws(
      () => chooseTarget({ event: 'workflow_dispatch', ref: 'refs/tags/v1.0.0', input, onMain }),
      /not refs\/tags\/v1\.0\.0/,
    );
  }
});

test('an unknown target or event is refused', () => {
  assert.throws(
    () =>
      chooseTarget({ event: 'workflow_dispatch', ref: 'refs/heads/main', input: 'prod', onMain }),
    /Unknown target "prod"/,
  );
  assert.throws(
    () => chooseTarget({ event: 'pull_request', ref: 'refs/heads/main', input: '', onMain }),
    /No deploy for a pull_request run/,
  );
});

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

test('isOnMain is true for commits reachable from origin/main and false otherwise', () => {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-ref-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'test');
  git(dir, 'config', 'commit.gpgsign', 'false');
  const commit = (name) => {
    writeFileSync(join(dir, name), name);
    git(dir, 'add', name);
    git(dir, 'commit', '-q', '-m', name);
    return git(dir, 'rev-parse', 'HEAD');
  };
  const first = commit('a');
  const tip = commit('b');
  git(dir, 'update-ref', 'refs/remotes/origin/main', tip);
  git(dir, 'checkout', '-q', '-b', 'side', first);
  const side = commit('c');

  assert.equal(isOnMain(first, dir), true);
  assert.equal(isOnMain(tip, dir), true);
  assert.equal(isOnMain(side, dir), false);
});
