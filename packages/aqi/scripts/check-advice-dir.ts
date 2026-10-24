// The checks behind `check-advice`, with the directory passed in so tests
// need no filesystem.
import { checkAdviceFile } from '../src/advice/schema';

export interface AdviceDir {
  /** File names in the directory; throws if it cannot be read. */
  list(): string[];
  read(file: string): string;
}

export interface AdviceDirResult {
  ok: boolean;
  out: string[];
  err: string[];
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Validates every `*.json` advice file in `dir`; `label` names it in messages. */
export function checkAdviceDir(label: string, dir: AdviceDir): AdviceDirResult {
  const out: string[] = [];
  const err: string[] = [];
  let files: string[];
  try {
    files = dir
      .list()
      .filter((f) => f.endsWith('.json'))
      .sort();
  } catch (error) {
    return { ok: false, out, err: [`advice: cannot read ${label}: ${message(error)}`] };
  }
  if (files.length === 0) return { ok: false, out, err: [`advice: no files in ${label}`] };

  for (const file of files) {
    const name = file.slice(0, -'.json'.length);
    let problems: string[];
    try {
      problems = checkAdviceFile(name, JSON.parse(dir.read(file)));
    } catch (error) {
      problems = [`(json): ${message(error)}`];
    }
    if (problems.length === 0) out.push(`advice: ${name} OK`);
    else err.push([`advice: ${name} FAIL`, ...problems.map((p) => `  ${p}`)].join('\n'));
  }
  return { ok: err.length === 0, out, err };
}
