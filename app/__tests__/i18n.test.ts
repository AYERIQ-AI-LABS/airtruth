import en from '../src/i18n/en.json';
import i18n from '../src/i18n';

function leaves(node: unknown, path: string): [string, unknown][] {
  if (node !== null && typeof node === 'object') {
    return Object.entries(node).flatMap(([key, value]) =>
      leaves(value, path ? `${path}.${key}` : key),
    );
  }
  return [[path, node]];
}

test('every en.json value is a non-empty string', () => {
  const bad = leaves(en, '').filter(([, v]) => !(typeof v === 'string' && v.trim() !== ''));
  expect(bad).toEqual([]);
});

test('i18n is ready synchronously in English', () => {
  expect(i18n.isInitialized).toBe(true);
  expect(i18n.t('tabs.now')).toBe('Now');
});

// Task 14, D19: keys are typed from en.json, so a typo fails `tsc`, not just a test
// that happens to render it.
test('a mistyped key fails the type check and renders as itself', () => {
  // @ts-expect-error: 'tabs.nwo' is not a key of en.json.
  expect(i18n.t('tabs.nwo')).toBe('tabs.nwo');
});
