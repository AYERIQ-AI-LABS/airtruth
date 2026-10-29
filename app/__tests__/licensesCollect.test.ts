/**
 * @jest-environment node
 */
import {
  collectLicences,
  serialise,
  toPosix,
  type LicenceEntry,
  type LicenceFs,
} from '../scripts/licenses';

// Task 21b, Task 1: the licence collector over an in-memory, pnpm-shaped tree.
// Each package lives at /repo/node_modules/.pnpm/<name>@<version>/node_modules/<name>,
// and its dependencies are links beside it, as pnpm lays them out.

interface Pkg {
  name: string;
  version: string;
  /** Dependency name → the `name@version` its link points at. */
  links?: Record<string, string>;
  manifest?: Record<string, unknown>;
  files?: Record<string, string>;
}

const APP = '/repo/app';
const store = (id: string) => {
  const at = id.lastIndexOf('@');
  return `/repo/node_modules/.pnpm/${id}/node_modules/${id.slice(0, at)}`;
};

function makeFs(
  app: { dependencies: Record<string, string>; devDependencies?: Record<string, string> },
  pkgs: Pkg[],
): LicenceFs {
  const files = new Map<string, string>();
  const dirs = new Set<string>();
  const links = new Map<string, string>();
  const put = (path: string, content: string) => {
    files.set(path, content);
    dirs.add(path.slice(0, path.lastIndexOf('/')));
  };
  put(`${APP}/package.json`, JSON.stringify({ name: '@airtruth/app', ...app }));
  for (const [name, spec] of Object.entries({ ...app.dependencies, ...app.devDependencies })) {
    links.set(`${APP}/node_modules/${name}`, store(spec));
  }
  for (const p of pkgs) {
    const dir = store(`${p.name}@${p.version}`);
    put(`${dir}/package.json`, JSON.stringify({ name: p.name, version: p.version, ...p.manifest }));
    for (const [file, text] of Object.entries(p.files ?? {})) put(`${dir}/${file}`, text);
    const siblings = dir.slice(0, dir.length - p.name.length);
    for (const [dep, id] of Object.entries(p.links ?? {}))
      links.set(`${siblings}${dep}`, store(id));
  }
  return {
    readFile: (path) => files.get(path) ?? null,
    readdir: (dir) =>
      [...files.keys()]
        .filter((f) => f.slice(0, f.lastIndexOf('/')) === dir)
        .map((f) => f.slice(dir.length + 1)),
    realpath: (path) => links.get(path) ?? (dirs.has(path) ? path : null),
  };
}

const names = (entries: LicenceEntry[]) => entries.map((e) => `${e.name}@${e.version}`);

test('walks production dependencies only', () => {
  const fs = makeFs({ dependencies: { a: 'a@1.0.0' }, devDependencies: { jest: 'jest@30.0.0' } }, [
    {
      name: 'a',
      version: '1.0.0',
      manifest: { devDependencies: { b: '1' } },
      links: { b: 'b@1.0.0' },
    },
    { name: 'b', version: '1.0.0' },
    { name: 'jest', version: '30.0.0' },
  ]);
  expect(names(collectLicences(APP, fs).file.packages)).toEqual(['a@1.0.0']);
});

test('resolves the way Node does, from the parent’s real folder', () => {
  const fs = makeFs({ dependencies: { a: 'a@1.0.0' } }, [
    {
      name: 'a',
      version: '1.0.0',
      manifest: { dependencies: { b: '^2' } },
      links: { b: 'b@2.1.0' },
    },
    { name: 'b', version: '2.1.0' },
  ]);
  expect(names(collectLicences(APP, fs).file.packages)).toEqual(['a@1.0.0', 'b@2.1.0']);
});

test('diamond and two versions: each name and version once, sorted', () => {
  const fs = makeFs({ dependencies: { b: 'b@1.0.0', a: 'a@1.0.0', d: 'd@1.0.0' } }, [
    {
      name: 'a',
      version: '1.0.0',
      manifest: { dependencies: { c: '1' } },
      links: { c: 'c@1.0.0' },
    },
    {
      name: 'b',
      version: '1.0.0',
      manifest: { dependencies: { c: '2' } },
      links: { c: 'c@2.0.0' },
    },
    {
      name: 'd',
      version: '1.0.0',
      manifest: { dependencies: { c: '10' } },
      links: { c: 'c@10.0.0' },
    },
    { name: 'c', version: '1.0.0' },
    { name: 'c', version: '2.0.0' },
    { name: 'c', version: '10.0.0' },
  ]);
  expect(names(collectLicences(APP, fs).file.packages)).toEqual([
    'a@1.0.0',
    'b@1.0.0',
    'c@1.0.0',
    'c@2.0.0',
    'c@10.0.0',
    'd@1.0.0',
  ]);
});

test('ends on a cycle', () => {
  const fs = makeFs({ dependencies: { a: 'a@1.0.0' } }, [
    {
      name: 'a',
      version: '1.0.0',
      manifest: { dependencies: { b: '1' } },
      links: { b: 'b@1.0.0' },
    },
    {
      name: 'b',
      version: '1.0.0',
      manifest: { dependencies: { a: '1' } },
      links: { a: 'a@1.0.0' },
    },
  ]);
  expect(names(collectLicences(APP, fs).file.packages)).toEqual(['a@1.0.0', 'b@1.0.0']);
});

test('follows optional and peer dependencies that resolve, and skips ones that do not', () => {
  const fs = makeFs({ dependencies: { a: 'a@1.0.0' } }, [
    {
      name: 'a',
      version: '1.0.0',
      manifest: {
        optionalDependencies: { o: '1', gone: '1' },
        peerDependencies: { p: '1', absent: '1' },
      },
      links: { o: 'o@1.0.0', p: 'p@1.0.0' },
    },
    { name: 'o', version: '1.0.0' },
    { name: 'p', version: '1.0.0' },
  ]);
  expect(names(collectLicences(APP, fs).file.packages)).toEqual(['a@1.0.0', 'o@1.0.0', 'p@1.0.0']);
});

// expo-router's optional testing peer would otherwise pull in Jest and its tree.
test('skips optional peers, which a production install need not have', () => {
  const fs = makeFs({ dependencies: { a: 'a@1.0.0' } }, [
    {
      name: 'a',
      version: '1.0.0',
      manifest: {
        peerDependencies: { p: '1', jest: '30' },
        peerDependenciesMeta: { jest: { optional: true } },
      },
      links: { p: 'p@1.0.0', jest: 'jest@30.0.0' },
    },
    { name: 'p', version: '1.0.0' },
    { name: 'jest', version: '30.0.0' },
  ]);
  expect(names(collectLicences(APP, fs).file.packages)).toEqual(['a@1.0.0', 'p@1.0.0']);
});

test('skips platform binaries', () => {
  const fs = makeFs({ dependencies: { a: 'a@1.0.0' } }, [
    {
      name: 'a',
      version: '1.0.0',
      manifest: { optionalDependencies: { 'a-win32-x64': '1', 'a-linux-x64': '1' } },
      links: { 'a-win32-x64': 'a-win32-x64@1.0.0', 'a-linux-x64': 'a-linux-x64@1.0.0' },
    },
    { name: 'a-win32-x64', version: '1.0.0', manifest: { os: ['win32'] } },
    { name: 'a-linux-x64', version: '1.0.0', manifest: { cpu: ['x64'] } },
  ]);
  expect(names(collectLicences(APP, fs).file.packages)).toEqual(['a@1.0.0']);
});

test('skips the workspace packages but walks their dependencies', () => {
  const fs = makeFs({ dependencies: { '@airtruth/aqi': '@airtruth/aqi@0.0.0' } }, [
    {
      name: '@airtruth/aqi',
      version: '0.0.0',
      manifest: { dependencies: { zod: '4' } },
      links: { zod: 'zod@4.6.7' },
    },
    { name: 'zod', version: '4.6.7' },
  ]);
  expect(names(collectLicences(APP, fs).file.packages)).toEqual(['zod@4.6.7']);
});

test('licence fields', () => {
  const fs = makeFs({ dependencies: { a: 'a@1.0.0', b: 'b@1.0.0', c: 'c@1.0.0', d: 'd@1.0.0' } }, [
    { name: 'a', version: '1.0.0', manifest: { license: 'MIT' } },
    {
      name: 'b',
      version: '1.0.0',
      manifest: { licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] },
    },
    { name: 'c', version: '1.0.0', manifest: { license: { type: 'ISC' } } },
    { name: 'd', version: '1.0.0' },
  ]);
  expect(collectLicences(APP, fs).file.packages.map((e) => e.license)).toEqual([
    'MIT',
    'MIT OR Apache-2.0',
    'ISC',
    'UNKNOWN',
  ]);
});

test('repository urls', () => {
  const repos: [Record<string, unknown>, string | null][] = [
    [{ repository: 'git+https://github.com/x/y.git' }, 'https://github.com/x/y'],
    [{ repository: 'github:x/y' }, 'https://github.com/x/y'],
    [{ repository: 'x/y' }, 'https://github.com/x/y'],
    [{ repository: { type: 'git', url: 'git://github.com/x/y' } }, 'https://github.com/x/y'],
    [{ repository: { url: 'git+ssh://git@github.com/x/y.git' } }, 'https://github.com/x/y'],
    [{ homepage: 'https://example.org/z' }, 'https://example.org/z'],
    [{}, null],
  ];
  const pkgs = repos.map(([manifest], i) => ({ name: `p${i}`, version: '1.0.0', manifest }));
  const fs = makeFs(
    { dependencies: Object.fromEntries(pkgs.map((p) => [p.name, `${p.name}@1.0.0`])) },
    pkgs,
  );
  expect(collectLicences(APP, fs).file.packages.map((e) => e.repository)).toEqual(
    repos.map(([, url]) => url),
  );
});

test('licence texts: found by name, shared, LF and trimmed', () => {
  const fs = makeFs(
    { dependencies: { a: 'a@1.0.0', b: 'b@1.0.0', c: 'c@1.0.0', d: 'd@1.0.0', e: 'e@1.0.0' } },
    [
      { name: 'a', version: '1.0.0', files: { LICENSE: 'MIT text\r\nline two\r\n' } },
      { name: 'b', version: '1.0.0', files: { 'LICENCE.md': '  MIT text\nline two  ' } },
      { name: 'c', version: '1.0.0', files: { 'license.txt': 'C text', 'index.js': '' } },
      { name: 'd', version: '1.0.0', files: { COPYING: 'D text' } },
      { name: 'e', version: '1.0.0', files: { 'README.md': 'not a licence' } },
    ],
  );
  const { packages, texts } = collectLicences(APP, fs).file;
  const text = (name: string) => {
    const key = packages.find((e) => e.name === name)?.text;
    return key ? texts[key] : null;
  };
  expect(text('a')).toBe('MIT text\nline two');
  expect(packages[0]?.text).toBe(packages[1]?.text);
  expect(text('c')).toBe('C text');
  expect(text('d')).toBe('D text');
  expect(text('e')).toBeNull();
  expect(Object.keys(texts)).toHaveLength(3);
  for (const key of Object.keys(texts)) expect(key).toMatch(/^[0-9a-f]{8}$/);
});

test('no paths leak into the file', () => {
  const fs = makeFs({ dependencies: { a: 'a@1.0.0' } }, [
    { name: 'a', version: '1.0.0', manifest: { license: 'MIT' }, files: { LICENSE: 'x' } },
  ]);
  const out = serialise(collectLicences(APP, fs).file);
  expect(out).not.toContain('/repo');
  expect(out).not.toContain('node_modules');
  expect(out.endsWith('}\n')).toBe(true);
  expect(JSON.parse(out)).toEqual(collectLicences(APP, fs).file);
});

test('windows paths become posix', () => {
  expect(toPosix('D:\\a\\b')).toBe('D:/a/b');
  expect(toPosix('/already/posix')).toBe('/already/posix');
});

test('the allowlist reports copyleft and unknown licences', () => {
  const licences = [
    'GPL-3.0',
    'UNKNOWN',
    '(BSD-3-Clause OR GPL-2.0)',
    'MIT OR Apache-2.0',
    'MIT AND GPL-2.0',
    // Final review I1: parentheses group, and AND binds tighter than OR.
    'GPL-3.0 AND (MIT OR Apache-2.0)',
    '(MIT OR GPL-2.0) AND GPL-3.0',
    '(MIT',
  ];
  const pkgs = licences.map((license, i) => ({
    name: `p${i}`,
    version: '1.0.0',
    manifest: { license },
  }));
  const fs = makeFs(
    { dependencies: Object.fromEntries(pkgs.map((p) => [p.name, `${p.name}@1.0.0`])) },
    pkgs,
  );
  expect(collectLicences(APP, fs).disallowed.map((e) => e.license)).toEqual([
    'GPL-3.0',
    'UNKNOWN',
    'MIT AND GPL-2.0',
    'GPL-3.0 AND (MIT OR Apache-2.0)',
    '(MIT OR GPL-2.0) AND GPL-3.0',
    '(MIT',
  ]);
});

// Final review I5: an Unlicense file is found, and a dual-licensed package that
// ships one file per licence keeps both notices.
test('licence texts: UNLICENSE and one file per licence', () => {
  const fs = makeFs({ dependencies: { a: 'a@1.0.0', b: 'b@1.0.0' } }, [
    { name: 'a', version: '1.0.0', files: { UNLICENSE: 'Public domain text' } },
    {
      name: 'b',
      version: '1.0.0',
      files: { 'LICENSE-MIT': 'MIT notice', 'LICENSE-APACHE': 'Apache notice' },
    },
  ]);
  const { packages, texts } = collectLicences(APP, fs).file;
  const text = (name: string) => texts[packages.find((e) => e.name === name)?.text ?? ''];
  expect(text('a')).toBe('Public domain text');
  expect(text('b')).toBe(['Apache notice', 'MIT notice'].join('\n\n'));
});
