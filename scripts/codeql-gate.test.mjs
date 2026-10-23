// Tests for scripts/codeql-gate.mjs against hand-written SARIF fixtures.
// Run: node --test scripts/codeql-gate.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { gate } from './codeql-gate.mjs';

function sarif({ driverRules = [], extensionRules = [], results = [] }) {
  return {
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: { name: 'CodeQL', rules: driverRules },
          extensions: [{ name: 'codeql/javascript-queries', rules: extensionRules }],
        },
        results,
      },
    ],
  };
}

function result(ruleId, extra = {}) {
  return {
    ruleId,
    message: { text: `message for ${ruleId}` },
    locations: [
      {
        physicalLocation: {
          artifactLocation: { uri: 'worker/src/index.ts' },
          region: { startLine: 12 },
        },
      },
    ],
    ...extra,
  };
}

function dirWith(files) {
  const dir = mkdtempSync(join(tmpdir(), 'codeql-gate-'));
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(dir, name), JSON.stringify(body));
  }
  return dir;
}

test('no results: passes', () => {
  const dir = dirWith({ 'javascript.sarif': sarif({}) });
  const report = gate(dir);
  assert.equal(report.blocking.length, 0);
  assert.equal(report.all.length, 0);
  assert.equal(report.files, 1);
});

test('warning-level quality result without security severity: reported, not blocking', () => {
  const dir = dirWith({
    'javascript.sarif': sarif({
      extensionRules: [
        { id: 'js/unused-local-variable', defaultConfiguration: { level: 'warning' } },
      ],
      results: [result('js/unused-local-variable')],
    }),
  });
  const report = gate(dir);
  assert.equal(report.all.length, 1);
  assert.equal(report.all[0].level, 'warning');
  assert.equal(report.blocking.length, 0);
});

test('error level taken from the rule default when the result has none: blocking', () => {
  const dir = dirWith({
    'javascript.sarif': sarif({
      extensionRules: [{ id: 'js/syntax-error', defaultConfiguration: { level: 'error' } }],
      results: [result('js/syntax-error')],
    }),
  });
  const report = gate(dir);
  assert.equal(report.blocking.length, 1);
  assert.equal(report.blocking[0].ruleId, 'js/syntax-error');
});

test('explicit result level overrides the rule default', () => {
  const dir = dirWith({
    'javascript.sarif': sarif({
      driverRules: [{ id: 'js/x', defaultConfiguration: { level: 'warning' } }],
      results: [result('js/x', { level: 'error' })],
    }),
  });
  assert.equal(gate(dir).blocking.length, 1);
});

test('security query result is blocking at any level', () => {
  const dir = dirWith({
    'javascript.sarif': sarif({
      extensionRules: [
        {
          id: 'js/log-injection',
          defaultConfiguration: { level: 'warning' },
          properties: { 'security-severity': '6.1', tags: ['security'] },
        },
      ],
      results: [result('js/log-injection')],
    }),
  });
  const report = gate(dir);
  assert.equal(report.blocking.length, 1);
  assert.equal(report.blocking[0].securitySeverity, '6.1');
});

test('rules are resolved per run, across every .sarif file in the directory', () => {
  const dir = dirWith({
    'javascript.sarif': sarif({
      extensionRules: [{ id: 'js/fine', defaultConfiguration: { level: 'note' } }],
      results: [result('js/fine')],
    }),
    'actions.sarif': sarif({
      extensionRules: [
        {
          id: 'actions/untrusted-checkout',
          properties: { 'security-severity': '9.3' },
        },
      ],
      results: [result('actions/untrusted-checkout')],
    }),
    'notes.txt': {},
  });
  const report = gate(dir);
  assert.equal(report.files, 2);
  assert.equal(report.all.length, 2);
  assert.deepEqual(
    report.blocking.map((r) => r.ruleId),
    ['actions/untrusted-checkout'],
  );
});

test('a result with no matching rule and no level defaults to warning', () => {
  const dir = dirWith({ 'javascript.sarif': sarif({ results: [result('js/unknown')] }) });
  const report = gate(dir);
  assert.equal(report.all[0].level, 'warning');
  assert.equal(report.blocking.length, 0);
});

test('an empty directory is an error: the scan did not produce output', () => {
  const dir = dirWith({});
  assert.throws(() => gate(dir), /no \.sarif files/);
});
