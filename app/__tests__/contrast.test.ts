import { BANDS, bandFor, type Band } from '@airtruth/aqi';
import fc from 'fast-check';

import en from '../src/i18n/en.json';
import { composite, contrastRatio } from '../src/theme/contrast';
import { BAND_COLORS, BAND_TEXT, dimmedFill, TOKENS, type ThemeName } from '../src/theme/tokens';

// WCAG 2.x reference pairs.
test.each([
  ['#000000', '#ffffff', 21],
  ['#ffffff', '#ffffff', 1],
  ['#777777', '#ffffff', 4.48],
  ['#ffffff', '#e02424', 4.7],
] as const)('contrastRatio(%s, %s) is %d', (a, b, ratio) => {
  expect(contrastRatio(a, b)).toBeCloseTo(ratio, 1);
  expect(contrastRatio(b, a)).toBeCloseTo(ratio, 1);
});

test('composite lays a translucent colour over an opaque one', () => {
  expect(composite('#ff000080', '#ffffff')).toBe('#ff7f7f');
  expect(composite('#123456', '#ffffff')).toBe('#123456');
  expect(composite('#00000000', '#abcdef')).toBe('#abcdef');
});

// Q5 (Task 14, D3): text on every band colour meets 4.5:1. White fails on both
// greens (2.9:1 and 2.2:1), so only Very Poor and Severe carry white text.
test('property: the text on every AQI band colour meets 4.5:1', () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 520 }), (aqi) => {
      const band = bandFor(Math.min(aqi, 500));
      return contrastRatio(BAND_TEXT[band], BAND_COLORS[band]) >= 4.5;
    }),
  );
});

test('white text only on Very Poor and Severe', () => {
  const white = BANDS.filter((b) => BAND_TEXT[b.band] === '#ffffff').map((b) => b.band);
  expect(white).toEqual<Band[]>(['very_poor', 'severe']);
});

test.each(['dark', 'light'] as ThemeName[])('%s theme text meets 4.5:1', (name) => {
  const t = TOKENS[name];
  for (const surface of [t.bg, t.surface, t.surface2]) {
    expect(contrastRatio(t.text, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.muted, surface)).toBeGreaterThanOrEqual(4.5);
  }
  expect(contrastRatio(t.warnText, composite(t.warnBg, t.bg))).toBeGreaterThanOrEqual(4.5);
});

// Review pass 1, #1: the could-not-refresh AQI block shows the theme's text on a
// band tint over the surface; every band, both themes.
test.each(['dark', 'light'] as ThemeName[])(
  '%s theme text on every dimmed band fill meets 4.5:1',
  (name) => {
    const t = TOKENS[name];
    for (const b of BANDS) {
      const fill = dimmedFill(b.band, t.surface);
      expect(contrastRatio(t.text, fill)).toBeGreaterThanOrEqual(4.5);
    }
  },
);

test('the dimmed fill is a tint: between the surface and the band colour', () => {
  expect(dimmedFill('severe', '#ffffff')).toBe(composite('#8f0b0b40', '#ffffff'));
  expect(dimmedFill('good', '#171a22')).not.toBe(BAND_COLORS.good);
});

test('every band has a one-letter glyph, all six distinct, Severe is X', () => {
  const glyphs = BANDS.map((b) => en.bands[b.band].glyph);
  expect(glyphs).toEqual(['G', 'S', 'M', 'P', 'V', 'X']);
  expect(new Set(glyphs).size).toBe(6);
});
