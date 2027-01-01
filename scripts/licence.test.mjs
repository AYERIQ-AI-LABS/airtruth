// The code licence is AGPL-3.0 (owner, 5 November 2026; Task 22 step 3 plan, O2, D1).
// These tests fail if a package, the LICENSE file or a page a user or forker reads
// still names the old MIT licence.
// Run: node --test scripts/licence.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

const PACKAGES = [
  'package.json',
  'app/package.json',
  'worker/package.json',
  'packages/aqi/package.json',
];

// Every file that states AirTruth's own licence to a user, a contributor or a forker.
const USER_FACING = [
  'README.md',
  'DATA-LICENSE.md',
  'CONTRIBUTING.md',
  'docs/site/licence.md',
  'docs/site/terms.md',
  'app/src/i18n/en.json',
  'docs/store/play-listing.md',
  // Contributors tick a licence box in the translation template (final review I1).
  '.github/ISSUE_TEMPLATE/bug.yml',
  '.github/ISSUE_TEMPLATE/translation.yml',
  '.github/ISSUE_TEMPLATE/wrong-advice.yml',
];

test('every workspace package is AGPL-3.0-only', () => {
  for (const path of PACKAGES) {
    assert.equal(JSON.parse(read(path)).license, 'AGPL-3.0-only', path);
  }
});

test('LICENSE is the GNU AGPL v3', () => {
  const text = read('LICENSE');
  assert.match(text, /^\s*AirTruth\r?\nCopyright \(C\) 2026 AYERIQ AI LABS\r?\n/);
  assert.match(text, /GNU AFFERO GENERAL PUBLIC LICENSE\r?\n\s*Version 3, 19 November 2007/);
});

test('no user-facing file still says MIT', () => {
  for (const path of USER_FACING) {
    assert.doesNotMatch(read(path), /\bMIT\b/, path);
  }
});

test('the site names the AGPL and links the full text', () => {
  const page = read('docs/site/licence.md');
  assert.match(page, /AGPL-3\.0/);
  assert.ok(page.includes('https://www.gnu.org/licenses/agpl-3.0.html'));
});

// site.yml fails the build on any "/airtruth/" in the site, its guard against GitHub
// Pages paths, so the licence page links the repository root (PR #106 CI).
test('the site licence page links the repository root, not a path inside it', () => {
  assert.doesNotMatch(read('docs/site/licence.md'), /\/airtruth\//);
});
