// Tests for the deploy workflows' shape (Task 22 step 0, final review): which
// steps see a deploy secret, and that the ref checks run before anything ships.
// Run: node --test scripts/workflows.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const workflow = (name) => parse(readFileSync(join(root, '.github', 'workflows', name), 'utf8'));
const usesSecret = (value) => JSON.stringify(value ?? {}).includes('secrets.');

// Final review I3: install and test steps run third-party code, so a deploy
// secret is set only on the steps that need it.
const SECRET_STEPS = {
  'deploy-worker.yml': ['Look for the deploy token', 'Apply D1 migrations', 'Deploy'],
  'release.yml': ['Look for the Expo token', 'Queue the production build'],
};

for (const [file, allowed] of Object.entries(SECRET_STEPS)) {
  test(`${file}: only ${allowed.join(', ')} see a secret`, () => {
    const wf = workflow(file);
    assert.equal(usesSecret(wf.env), false, 'workflow-level env');
    for (const job of Object.values(wf.jobs)) {
      assert.equal(usesSecret(job.env), false, 'job-level env');
      const withSecrets = job.steps
        .filter((s) => usesSecret(s.env) || usesSecret(s.with) || usesSecret(s.run))
        .map((s) => s.name);
      assert.deepEqual(withSecrets, allowed);
    }
  });

  test(`${file}: the checkout fetches main's history and keeps no git credentials`, () => {
    const { steps } = Object.values(workflow(file).jobs)[0];
    const checkout = steps.find((s) => s.uses?.startsWith('actions/checkout@'));
    assert.deepEqual(checkout.with, { 'fetch-depth': 0, 'persist-credentials': false });
  });
}

test('deploy-worker.yml chooses its target with deploy-ref.mjs before deploying', () => {
  const { steps } = workflow('deploy-worker.yml').jobs.deploy;
  const names = steps.map((s) => s.name ?? s.uses ?? s.run);
  const target = steps.find((s) => s.id === 'target');
  assert.match(target.run, /node scripts\/deploy-ref\.mjs worker-target/);
  assert.equal(target.env.INPUT_TARGET, '${{ inputs.target }}');
  const at = (name) => names.indexOf(name);
  assert.ok(names.findIndex((n) => String(n).startsWith('actions/checkout@')) < at(target.name));
  assert.ok(at(target.name) < at('Apply D1 migrations'));
  assert.ok(at('Apply D1 migrations') < at('Deploy'));
});

// Final review I1: only a tag push is production; a manual run from a tag is
// refused by deploy-ref.mjs, so it must not take production's group either.
test("deploy-worker.yml's concurrency group treats only a tag push as production", () => {
  const { group } = workflow('deploy-worker.yml').concurrency;
  assert.match(group, /github\.event_name == 'push' && startsWith\(github\.ref, 'refs\/tags\/v'\)/);
});

test('release.yml refuses a tag that is not on main before it builds', () => {
  const { steps } = workflow('release.yml').jobs.release;
  const names = steps.map((s) => s.name ?? s.uses ?? s.run);
  const guard = steps.find((s) => /deploy-ref\.mjs require-on-main/.test(s.run ?? ''));
  assert.ok(guard, 'a require-on-main step');
  assert.ok(names.indexOf(guard.name) < names.indexOf('Queue the production build'));
});

// Task 22 step 3, D9: a manual smoke run also hands over the preview APK it built,
// for the store screenshots; scheduled and push runs do not keep it.
test('smoke.yml uploads the preview APK on manual runs only, after building it', () => {
  const { steps } = Object.values(workflow('smoke.yml').jobs)[0];
  const names = steps.map((s) => s.name ?? s.uses ?? s.run);
  const upload = steps.find((s) => s.name === 'Keep the preview APK');
  assert.ok(upload, 'no "Keep the preview APK" step');
  assert.match(upload.uses, /^actions\/upload-artifact@/);
  assert.equal(upload.if, "github.event_name == 'workflow_dispatch'");
  assert.equal(upload.with.path, '${{ runner.temp }}/airtruth.apk');
  assert.ok(names.indexOf('Build the preview APK') < names.indexOf('Keep the preview APK'));
});

// The listing promises two permissions; a library can add more through its own
// manifest, so the built APK is checked before the emulator starts.
test("smoke.yml checks the built APK's permissions against the allowed list", () => {
  const { steps } = Object.values(workflow('smoke.yml').jobs)[0];
  const names = steps.map((s) => s.name ?? s.uses ?? s.run);
  const check = steps.find((s) => s.name === 'Check the declared permissions');
  assert.ok(check, 'no "Check the declared permissions" step');
  assert.match(check.run, /dump permissions "\$RUNNER_TEMP\/airtruth\.apk"/);
  assert.match(check.run, /node scripts\/apk-permissions\.mjs/);
  assert.ok(names.indexOf('Build the preview APK') < names.indexOf(check.name));
  assert.ok(names.indexOf(check.name) < names.indexOf('Install Maestro'));
});
