// Validates every advice file against the schema; CI runs it as
// `pnpm check:advice`. Usage: check-advice [dir]. dir defaults to the
// package's src/advice; a given dir is resolved from where you ran pnpm.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAdviceDir } from './check-advice-dir';

const arg = process.argv[2];
const dir =
  arg === undefined
    ? fileURLToPath(new URL('../src/advice', import.meta.url))
    : resolve(process.env.INIT_CWD ?? process.cwd(), arg);

const result = checkAdviceDir(dir, {
  list: () => readdirSync(dir),
  read: (file) => readFileSync(join(dir, file), 'utf8'),
});
for (const line of result.out) console.log(line);
for (const line of result.err) console.error(line);
if (!result.ok) process.exitCode = 1;
