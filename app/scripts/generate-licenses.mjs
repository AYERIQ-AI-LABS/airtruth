// Writes app/src/data/licenses.json from the app's production dependency tree
// (Task 21b, S11). With --check, exits 1 when the committed file is stale or a
// licence is outside the allowlist; CI runs that. Run it through jiti
// (`pnpm --filter @airtruth/app run licenses:write`), which loads the TypeScript collector.
import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { collectLicences, serialise, toPosix } from './licenses';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(appDir, 'src', 'data', 'licenses.json');
const check = process.argv.includes('--check');

const orNull = (fn) => {
  try {
    return fn();
  } catch {
    return null;
  }
};
const fs = {
  readFile: (path) => orNull(() => readFileSync(path, 'utf8')),
  readdir: (dir) => orNull(() => readdirSync(dir)) ?? [],
  realpath: (path) => orNull(() => toPosix(realpathSync.native(path))),
};

const { file, disallowed } = collectLicences(toPosix(appDir), fs);
for (const e of disallowed)
  console.error(`licence not allowed: ${e.name}@${e.version}: ${e.license}`);
const text = serialise(file);

if (check) {
  const committed = orNull(() => readFileSync(out, 'utf8'));
  if (committed !== text) {
    console.error('licenses.json is stale: run pnpm --filter @airtruth/app run licenses:write');
    process.exit(1);
  }
  if (disallowed.length > 0) process.exit(1);
  console.log(`licenses.json is current (${file.packages.length} packages)`);
} else {
  writeFileSync(out, text);
  console.log(`wrote ${file.packages.length} packages to src/data/licenses.json`);
  if (disallowed.length > 0) process.exit(1);
}
