// The app's open-source licence list (Task 21b, S11). A pure walk of the app's
// production dependency tree through an injected file system, so the same tree
// gives the same file on Windows and on CI's Linux. `generate-licenses.mjs` runs
// it over node:fs; `pnpm licenses list` was not used, because on pnpm 12 it
// reports store paths that do not exist and lists platform binaries (plan, P1).

export interface LicenceEntry {
  name: string;
  version: string;
  license: string;
  repository: string | null;
  /** A key into `texts`, or null when the package ships no licence file. */
  text: string | null;
}
export interface LicenceFile {
  texts: Record<string, string>;
  packages: LicenceEntry[];
}
/** Paths use `/`. `realpath` is null when the path does not exist. */
export interface LicenceFs {
  readFile(path: string): string | null;
  readdir(dir: string): string[];
  realpath(path: string): string | null;
}

/** Licences the app may ship (plan, D7). An `OR` passes when one side is here. */
export const ALLOWED_LICENCES: readonly string[] = [
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'CC-BY-4.0',
  'CC0-1.0',
  'ISC',
  'MIT',
  'MPL-2.0',
  'Python-2.0',
  'Unlicense',
];

interface Manifest {
  name?: string;
  version?: string;
  license?: unknown;
  licenses?: unknown;
  repository?: unknown;
  homepage?: unknown;
  os?: unknown;
  cpu?: unknown;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}

const LICENCE_FILE = /^(un)?(licen[cs]e|copying)([.-].*)?$/i;

export function toPosix(path: string): string {
  return path.replace(/\\/g, '/');
}

function parentDir(dir: string): string | null {
  const cut = dir.lastIndexOf('/');
  return cut <= 0 ? null : dir.slice(0, cut);
}

/** Node's lookup: `<dir>/node_modules/<name>` from `from` up to the root. */
function resolve(fs: LicenceFs, from: string, name: string): string | null {
  for (let dir: string | null = from; dir; dir = parentDir(dir)) {
    if (dir.endsWith('/node_modules')) continue;
    const found = fs.realpath(`${dir}/node_modules/${name}`);
    if (found) return toPosix(found);
  }
  return null;
}

function readManifest(fs: LicenceFs, dir: string): Manifest | null {
  const raw = fs.readFile(`${dir}/package.json`);
  return raw === null ? null : (JSON.parse(raw) as Manifest);
}

function licenceOf(m: Manifest): string {
  const one = (l: unknown): string | null =>
    typeof l === 'string'
      ? l
      : l && typeof l === 'object' && typeof (l as { type?: unknown }).type === 'string'
        ? (l as { type: string }).type
        : null;
  const direct = one(m.license);
  if (direct) return direct;
  if (Array.isArray(m.licenses)) {
    const all = m.licenses.map(one).filter((l): l is string => l !== null);
    if (all.length > 0) return all.join(' OR ');
  }
  return 'UNKNOWN';
}

function repositoryOf(m: Manifest): string | null {
  const raw =
    typeof m.repository === 'string'
      ? m.repository
      : m.repository && typeof m.repository === 'object'
        ? (m.repository as { url?: unknown }).url
        : undefined;
  if (typeof raw === 'string' && raw !== '') {
    const shorthand = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(raw);
    if (shorthand) return `https://github.com/${shorthand[1]}`;
    return raw
      .replace(/^git\+/, '')
      .replace(/^(?:git|ssh):\/\/(?:git@)?/, 'https://')
      .replace(/^git@([^:]+):/, 'https://$1/')
      .replace(/\.git$/, '');
  }
  return typeof m.homepage === 'string' && m.homepage !== '' ? m.homepage : null;
}

/** FNV-1a, 32 bit: a stable key with no Node crypto. */
function textKey(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Every licence file, joined: a dual-licensed package ships one per licence. */
function licenceText(fs: LicenceFs, dir: string): string | null {
  const parts = fs
    .readdir(dir)
    .filter((f) => LICENCE_FILE.test(f))
    .sort()
    .map((f) => (fs.readFile(`${dir}/${f}`) ?? '').replace(/\r\n?/g, '\n').trim())
    .filter((t) => t !== '');
  return parts.length === 0 ? null : parts.join('\n\n');
}

/**
 * Evaluates an SPDX expression against the allowlist: parentheses group, AND
 * binds tighter than OR, and `X WITH exception` counts as X. Anything that does
 * not parse is not allowed (final review I1).
 */
export function isAllowed(license: string): boolean {
  const tokens = license.match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  const isOp = (word: string) => tokens[at]?.toUpperCase() === word;
  // Each returns null when the expression does not parse.
  const factor = (): boolean | null => {
    const token = tokens[at++];
    if (token === undefined || token === ')') return null;
    if (token === '(') {
      const inner = expr();
      return tokens[at++] === ')' ? inner : null;
    }
    if (isOp('WITH')) at += 2;
    return ALLOWED_LICENCES.includes(token);
  };
  const chain = (
    word: string,
    next: () => boolean | null,
    join: (a: boolean, b: boolean) => boolean,
  ) => {
    let ok = next();
    while (ok !== null && isOp(word)) {
      at++;
      const right = next();
      ok = right === null ? null : join(ok, right);
    }
    return ok;
  };
  const term = () => chain('AND', factor, (a, b) => a && b);
  function expr(): boolean | null {
    return chain('OR', term, (a, b) => a || b);
  }
  return expr() === true && at === tokens.length;
}

function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.+-]/);
  const pb = b.split(/[.+-]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? '';
    const y = pb[i] ?? '';
    if (x === y) continue;
    const nx = Number(x);
    const ny = Number(y);
    if (x !== '' && y !== '' && !Number.isNaN(nx) && !Number.isNaN(ny)) return nx - ny;
    return x < y ? -1 : 1;
  }
  return 0;
}

export function collectLicences(
  appDir: string,
  fs: LicenceFs,
): { file: LicenceFile; disallowed: LicenceEntry[] } {
  const root = toPosix(appDir);
  const app = readManifest(fs, root);
  if (!app) throw new Error(`no package.json in ${root}`);
  const entries = new Map<string, LicenceEntry>();
  const texts: Record<string, string> = {};
  const visited = new Set<string>();
  const queue: { from: string; names: string[] }[] = [
    { from: root, names: Object.keys(app.dependencies ?? {}) },
  ];
  for (let job = queue.shift(); job; job = queue.shift()) {
    for (const name of job.names) {
      const dir = resolve(fs, job.from, name);
      if (!dir || visited.has(dir)) continue;
      visited.add(dir);
      const m = readManifest(fs, dir);
      // Platform binaries differ by OS, so listing them would break the CI check (D5).
      if (!m || m.os !== undefined || m.cpu !== undefined) continue;
      queue.push({
        from: dir,
        names: [
          ...Object.keys(m.dependencies ?? {}),
          ...Object.keys(m.optionalDependencies ?? {}),
          // An optional peer (expo-router's testing helper, say) is there only for dev.
          ...Object.keys(m.peerDependencies ?? {}).filter(
            (peer) => m.peerDependenciesMeta?.[peer]?.optional !== true,
          ),
        ],
      });
      const pkgName = m.name ?? name;
      // Our own workspace packages are walked for their dependencies, not listed.
      if (pkgName.startsWith('@airtruth/')) continue;
      const version = m.version ?? '0.0.0';
      const id = `${pkgName}@${version}`;
      if (entries.has(id)) continue;
      const text = licenceText(fs, dir);
      const key = text === null ? null : textKey(text);
      if (key !== null && text !== null) texts[key] = text;
      entries.set(id, {
        name: pkgName,
        version,
        license: licenceOf(m),
        repository: repositoryOf(m),
        text: key,
      });
    }
  }
  const packages = [...entries.values()].sort((a, b) =>
    a.name === b.name ? compareVersions(a.version, b.version) : a.name < b.name ? -1 : 1,
  );
  const sortedTexts = Object.fromEntries(
    Object.keys(texts)
      .sort()
      .map((k) => [k, texts[k] as string]),
  );
  return {
    file: { texts: sortedTexts, packages },
    disallowed: packages.filter((e) => !isAllowed(e.license)),
  };
}

/** Two-space JSON and a final newline: the committed file's exact bytes. */
export function serialise(file: LicenceFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}
