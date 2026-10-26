import type { Band } from '@airtruth/aqi';

export { BAND_COLORS } from '@airtruth/aqi';

export type ThemeName = 'dark' | 'light';
export type ThemeSetting = 'system' | ThemeName;

export interface Tokens {
  bg: string;
  surface: string;
  surface2: string;
  border: string;
  text: string;
  muted: string;
  tabBar: string;
  skeleton: string;
  /** The amber "stale" banner: tint, border and text (Task 14, D21). */
  warnBg: string;
  warnBorder: string;
  warnText: string;
}

const dark: Tokens = Object.freeze({
  bg: '#0f1115',
  surface: '#171a22',
  surface2: '#1e2230',
  border: '#2b3040',
  text: '#ffffff',
  muted: '#9aa0ad',
  tabBar: '#0b0d12',
  skeleton: '#232735',
  warnBg: '#ff990022',
  warnBorder: '#ff990055',
  warnText: '#ffb84d',
});

const light: Tokens = Object.freeze({
  bg: '#f4f5f8',
  surface: '#ffffff',
  surface2: '#eef0f4',
  border: '#dfe3ea',
  text: '#111318',
  muted: '#5f6673',
  tabBar: '#ffffff',
  skeleton: '#e3e6ec',
  warnBg: '#ff990022',
  warnBorder: '#ff990055',
  // The mockup's #c67600 is about 3:1 on the tint; this is 5.5:1 (Task 14, D21).
  warnText: '#8a5200',
});

export const TOKENS: Readonly<Record<ThemeName, Tokens>> = Object.freeze({ dark, light });

const INK = '#111318';
const WHITE = '#ffffff';

/**
 * Text on each band colour, whichever of near-black and white reaches 4.5:1
 * (Q5, Task 14 D3). White on the two greens is only 2.9:1 and 2.2:1, so it is
 * used on Very Poor and Severe only. Same in both themes: the band colours are.
 */
export const BAND_TEXT: Readonly<Record<Band, string>> = Object.freeze({
  good: INK,
  satisfactory: INK,
  moderate: INK,
  poor: INK,
  very_poor: WHITE,
  severe: WHITE,
});

/** Content under the "could not refresh" banner; 0.45 (the mockup) drops body text under 4.5:1 (D8). */
export const DIM_OPACITY = 0.6;
