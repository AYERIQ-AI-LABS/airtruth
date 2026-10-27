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

// Review pass 1, #16: the ratios the Task 14 plan quotes (P1, P2, D3, D21) are these.
test.each([
  ['good', 6.48, 2.87],
  ['satisfactory', 8.56, 2.17],
  ['moderate', 9.56, 1.94],
  ['poor', 8.68, 2.14],
  ['very_poor', 3.94, 4.72],
  ['severe', 1.96, 9.46],
] as const)('%s: ink %d:1, white %d:1', (band, ink, white) => {
  expect(contrastRatio('#111318', BAND_COLORS[band])).toBeCloseTo(ink, 2);
  expect(contrastRatio('#ffffff', BAND_COLORS[band])).toBeCloseTo(white, 2);
});

test('warning text: 5.29:1 light, 8.92:1 dark; the mockup amber was 2.90:1', () => {
  const light = composite(TOKENS.light.warnBg, TOKENS.light.bg);
  expect(contrastRatio(TOKENS.light.warnText, light)).toBeCloseTo(5.29, 2);
  expect(
    contrastRatio(TOKENS.dark.warnText, composite(TOKENS.dark.warnBg, TOKENS.dark.bg)),
  ).toBeCloseTo(8.92, 2);
  expect(contrastRatio('#c67600', light)).toBeCloseTo(2.9, 2);
});

// Device check, 26 October: the bar's outline must stand out from the block it sits on
// (WCAG 1.4.11, 3:1 for graphics), plain and dimmed, both themes.
test.each(['dark', 'light'] as ThemeName[])(
  '%s: the band bar outline meets 3:1 on its block',
  (name) => {
    for (const b of BANDS) {
      expect(contrastRatio(BAND_TEXT[b.band], BAND_COLORS[b.band])).toBeGreaterThanOrEqual(3);
      const t = TOKENS[name];
      expect(contrastRatio(t.text, dimmedFill(b.band, t.surface))).toBeGreaterThanOrEqual(3);
    }
  },
);

// Task 15, D3: the Delete button behind a swiped Places row.
test.each(['dark', 'light'] as const)(
  'delete text on the delete button meets 4.5:1 (%s)',
  (name) => {
    const t = TOKENS[name];
    expect(contrastRatio(t.dangerText, t.dangerBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.dangerText, t.dangerBg)).toBeCloseTo(6.57, 2);
  },
);

// Task 18: "Delete my alert registration" is red text on the screen background,
// which still has to meet 4.5:1 in both themes.
test.each<ThemeName>(['dark', 'light'])('dangerInk on bg meets 4.5:1 in %s', (name) => {
  const { dangerInk, bg } = TOKENS[name];
  expect(contrastRatio(dangerInk, bg)).toBeGreaterThanOrEqual(4.5);
});
