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
