// The images uploaded to Google Play (Task 22 step 3, D7, D8, D10). Play rejects a
// feature graphic that is not 1024×500 or has alpha, and a screenshot with alpha or
// whose long side is more than twice its short side.
// Run: node --test scripts/store-assets.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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
