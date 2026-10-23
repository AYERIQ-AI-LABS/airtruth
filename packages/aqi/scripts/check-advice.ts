// Validates every advice file against the schema; CI runs it as
// `pnpm check:advice`. Usage: check-advice [dir], where dir defaults to
// src/advice and is resolved from the package root.
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { checkAdviceFile } from '../src/advice/schema';

const dir = resolve(process.argv[2] ?? 'src/advice');
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort();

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
