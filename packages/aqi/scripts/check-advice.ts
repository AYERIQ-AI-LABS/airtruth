// Validates every advice file against the schema; CI runs it as
// `pnpm check:advice`. Usage: check-advice [dir]. dir defaults to the
// package's src/advice; a given dir is resolved from where you ran pnpm.
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAdviceFile } from '../src/advice/schema';

const arg = process.argv[2];
const dir =
  arg === undefined
    ? fileURLToPath(new URL('../src/advice', import.meta.url))
    : resolve(process.env.INIT_CWD ?? process.cwd(), arg);

let files: string[] = [];
try {
  files = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
} catch (error) {
  console.error(`advice: cannot read ${dir}: ${error instanceof Error ? error.message : error}`);
}

if (files.length === 0) {
  console.error(`advice: no files in ${dir}`);
  process.exitCode = 1;
}

for (const file of files) {
  const name = basename(file, '.json');
  let problems: string[];
  try {
    problems = checkAdviceFile(name, JSON.parse(readFileSync(join(dir, file), 'utf8')));
  } catch (error) {
    problems = [`(json): ${error instanceof Error ? error.message : String(error)}`];
  }
  if (problems.length === 0) {
    console.log(`advice: ${name} OK`);
  } else {
    console.error([`advice: ${name} FAIL`, ...problems.map((p) => `  ${p}`)].join('\n'));
    process.exitCode = 1;
  }
}
