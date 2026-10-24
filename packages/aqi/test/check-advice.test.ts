import { expect, test } from 'vitest';
import { checkAdviceDir } from '../scripts/check-advice-dir';
import en from '../src/advice/en.json';

const good = JSON.stringify(en);

function dir(files: Record<string, string>) {
  return {
    list: () => Object.keys(files),
    read: (file: string) => files[file]!,
  };
}

test('a valid file passes', () => {
  expect(checkAdviceDir('d', dir({ 'en.json': good, 'SOURCES.md': '' }))).toEqual({
    ok: true,
    out: ['advice: en OK'],
    err: [],
  });
});

test('an unreadable directory fails with one message', () => {
  const io = {
    list: (): string[] => {
      throw new Error('ENOENT');
    },
    read: () => '',
  };
  expect(checkAdviceDir('d', io)).toEqual({
    ok: false,
    out: [],
    err: ['advice: cannot read d: ENOENT'],
  });
});

test('a directory with no json fails', () => {
  expect(checkAdviceDir('d', dir({ 'SOURCES.md': '' }))).toEqual({
    ok: false,
    out: [],
    err: ['advice: no files in d'],
  });
});

test('a JSON syntax error fails', () => {
  const r = checkAdviceDir('d', dir({ 'en.json': '{' }));
  expect(r.ok).toBe(false);
  expect(r.err).toEqual([expect.stringMatching(/^advice: en FAIL\n {2}\(json\): /)]);
});

test('a bad entry fails with its path, and other files still run', () => {
  const bad = JSON.parse(good) as typeof en;
  delete (bad.entries.severe as Partial<typeof bad.entries.severe>).heart;
  const r = checkAdviceDir('d', dir({ 'hi.json': good, 'en.json': JSON.stringify(bad) }));
  expect(r.ok).toBe(false);
  expect(r.err).toEqual([
    expect.stringMatching(/^advice: en FAIL\n {2}entries\.severe\.heart: /),
    'advice: hi FAIL\n  language: expected "hi", got "en"',
  ]);
});
