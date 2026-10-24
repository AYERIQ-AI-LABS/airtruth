import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('../src/advice/en.json');
  vi.resetModules();
});

test('a bad advice file does not break importing the package', async () => {
  vi.doMock('../src/advice/en.json', () => ({ default: { language: 'en' } }));
  const aqi = await import('../src');
  expect(aqi.computeAqi({ pm25: 70.82, pm10: null })).not.toBeNull();
  expect(aqi.DISCLAIMER_EN).toBe('General guidance, not medical advice.');
  expect(() => aqi.getAdvice('good', 'general')).toThrow();
});
