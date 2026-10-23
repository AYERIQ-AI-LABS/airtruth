// CodeQL gate: reads the SARIF files CodeQL wrote and fails the job on any
// security finding or any error-level finding. Used by
// .github/workflows/codeql.yml because the repository is private without
// GitHub Advanced Security, so results cannot be uploaded to the code
// scanning dashboard; this script is the gate instead. When the repository
// goes public, switch the workflow back to uploading and drop this script.
//
// Run: node scripts/codeql-gate.mjs <sarif-directory>
// Tests: node --test scripts/codeql-gate.test.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Index rules by id from the driver and every extension pack in a run. */
function rulesOf(run) {
  const byId = new Map();
  const packs = [run.tool?.driver, ...(run.tool?.extensions ?? [])];
  for (const pack of packs) {
    for (const rule of pack?.rules ?? []) byId.set(rule.id, rule);
  }
  return byId;
}

function describe(result, rule, file) {
  const loc = result.locations?.[0]?.physicalLocation;
  return {
    file,
    ruleId: result.ruleId ?? '(no rule id)',
    level: result.level ?? rule?.defaultConfiguration?.level ?? 'warning',
    securitySeverity: rule?.properties?.['security-severity'] ?? null,
    where: loc ? `${loc.artifactLocation?.uri ?? '?'}:${loc.region?.startLine ?? '?'}` : '?',
    message: result.message?.text ?? '',
  };
}

/**
 * @param {string} dir directory holding *.sarif files
 * @returns {{ files: number, all: object[], blocking: object[] }}
 */
export function gate(dir) {
  const names = readdirSync(dir).filter((n) => n.endsWith('.sarif'));
  if (names.length === 0) throw new Error(`no .sarif files in ${dir}: did the analysis run?`);

  const all = [];
  for (const name of names) {
    const sarif = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    for (const run of sarif.runs ?? []) {
      const rules = rulesOf(run);
      for (const result of run.results ?? []) {
        all.push(describe(result, rules.get(result.ruleId), name));
      }
    }
  }
  const blocking = all.filter((r) => r.level === 'error' || r.securitySeverity !== null);
  return { files: names.length, all, blocking };
}

function line(r) {
  const sev = r.securitySeverity === null ? '' : ` security-severity=${r.securitySeverity}`;
  return `  [${r.level}${sev}] ${r.ruleId} at ${r.where}: ${r.message}`;
}

function main(argv) {
  const dir = argv[2];
  if (!dir) {
    console.error('usage: node scripts/codeql-gate.mjs <sarif-directory>');
    return 2;
  }
  const { files, all, blocking } = gate(dir);
  console.log(`CodeQL gate: ${files} SARIF file(s), ${all.length} result(s).`);
  for (const r of all) console.log(line(r));
  if (blocking.length > 0) {
    console.error(
      `\n${blocking.length} blocking finding(s) (security query or error level). Fix them or document an exception in docs/governance/accepted-risks.md.`,
    );
    for (const r of blocking) console.error(line(r));
    return 1;
  }
  console.log('No security or error-level findings.');
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv);
}
