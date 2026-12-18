// The images uploaded to Google Play (Task 22 step 3, D7, D8, D10). Play rejects a
// feature graphic that is not 1024×500 or has alpha, and a screenshot with alpha or
// whose long side is more than twice its short side.
// Run: node --test scripts/store-assets.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const store = join(root, 'docs', 'store');

/** Width, height and colour type (2 RGB, 6 RGBA) from a PNG's IHDR chunk. */
function png(path) {
  assert.ok(existsSync(path), `${path} is missing`);
  const bytes = readFileSync(path);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20), colorType: bytes[25] };
}

test('the feature graphic is 1024×500 with no alpha', () => {
  assert.deepEqual(png(join(store, 'feature-graphic.png')), {
    width: 1024,
    height: 500,
    colorType: 2,
  });
});

// Play takes at most eight phone screenshots, uploaded in this order (D8).
const SCREENSHOTS = [
  '1-now-severe-light.png',
  '2-now-satisfactory-dark.png',
  '3-places-light.png',
  '4-map-dark.png',
  '5-trend-light.png',
  '6-about-dark.png',
  '7-now-severe-dark.png',
  '8-map-light.png',
];
const shots = join(store, 'screenshots');

test('eight phone screenshots, named in listing order', () => {
  const found = existsSync(shots) ? readdirSync(shots).filter((f) => f.endsWith('.png')) : [];
  assert.deepEqual(found.sort(), SCREENSHOTS);
});

// 9:16 at 1080 px: under Play's 2:1 limit, and what promoted placements need (D7).
test('every screenshot is 1080×1920 with no alpha', () => {
  for (const name of SCREENSHOTS) {
    assert.deepEqual(png(join(shots, name)), { width: 1080, height: 1920, colorType: 2 }, name);
  }
});
