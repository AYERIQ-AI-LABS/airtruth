// The Google Play listing text in docs/store/play-listing.md (Task 22 step 3).
// Play rejects a title over 30 characters, a short description over 80 and a full
// description over 4,000. Each lives in the first ```text fence under its heading.
// Run: node --test scripts/play-listing.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const listing = readFileSync(join(root, 'docs', 'store', 'play-listing.md'), 'utf8').replace(
  /\r\n/g,
  '\n',
);

/** The contents of the first ```text fence after `### <heading>`, or null. */
function block(heading) {
  const at = listing.indexOf(`\n### ${heading}\n`);
  if (at === -1) return null;
  const match = /```text\n([\s\S]*?)\n```/.exec(listing.slice(at));
  return match ? match[1] : null;
}

test('the title is AirTruth, within 30 characters', () => {
  const title = block('Title');
  assert.equal(title, 'AirTruth');
  assert.ok(title.length <= 30);
});

test('the short description is the plan text, within 80 characters', () => {
  const short = block('Short description');
  assert.equal(short, "Live air quality near you, from India's open monitors, with health advice.");
  assert.ok(short.length <= 80, `${short.length} characters`);
});

test('the full description fits 4,000 characters', () => {
  const full = block('Full description');
  assert.ok(full, 'no full description');
  assert.ok(full.length <= 4000, `${full.length} characters`);
});

test('the full description carries the privacy paragraph, the licences and both links', () => {
  const full = block('Full description') ?? '';
  for (const needle of [
    'Privacy and security',
    'https://airtruth.ayeriq.com/privacy-policy',
    'https://github.com/AYERIQ-AI-LABS/airtruth',
    'CC BY-NC-SA 4.0',
    'AGPL-3.0',
  ]) {
    assert.ok(full.includes(needle), needle);
  }
});

// Play's metadata policy: no emoji, no shouting (Task 22 step 3, D12).
test('the listing text has no emoji and no all-caps lines', () => {
  for (const heading of ['Title', 'Short description', 'Full description']) {
    const text = block(heading);
    assert.ok(text, `no ${heading}`);
    assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, heading);
    for (const line of text.split('\n')) {
      assert.doesNotMatch(line, /^[A-Z][A-Z &]{5,}$/, `${heading}: ${line}`);
    }
  }
});
