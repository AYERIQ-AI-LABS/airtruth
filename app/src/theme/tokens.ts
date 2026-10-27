import { BAND_COLORS as BANDS_HEX, type Band } from '@airtruth/aqi';

import { composite } from './contrast';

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
  /** The Delete button behind a swiped Places row (Task 15, D3); contrast.test.ts checks it. */
  dangerBg: string;
  dangerText: string;
  /** Destructive text on the screen background, 4.5:1 or more (Task 18; contrast.test.ts). */
  dangerInk: string;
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
  dangerBg: '#b42318',
  dangerText: '#ffffff',
  dangerInk: '#ff6b6b',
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
  // The mockup's #c67600 is 2.90:1 on the tint; this is 5.29:1 (Task 14, D21; contrast.test.ts).
  warnText: '#8a5200',
  dangerBg: '#b42318',
  dangerText: '#ffffff',
  dangerInk: '#b42318',
});

export const TOKENS: Readonly<Record<ThemeName, Tokens>> = Object.freeze({ dark, light });

const INK = '#111318';
const WHITE = '#ffffff';

/**
 * Text on each band colour, whichever of near-black and white reaches 4.5:1
 * (Q5, Task 14 D3, owner-approved). White on the two greens is only 2.87:1 and
 * 2.17:1, so it is used on Very Poor (4.72:1) and Severe (9.46:1) only; near-black
 * gives 6.48 to 9.56:1 on the other four (contrast.test.ts pins every ratio). Same in
 * both themes: the band colours are.
 */
export const BAND_TEXT: Readonly<Record<Band, string>> = Object.freeze({
  good: INK,
  satisfactory: INK,
  moderate: INK,
  poor: INK,
  very_poor: WHITE,
  severe: WHITE,
});

/** The band colour's share of the dimmed fill: hex alpha 0x40, about 25%. */
const DIM_ALPHA = '40';

/**
 * The AQI block's fill while a refresh failed (Task 14, D8; review pass 1, #1): a tint
 * of the band colour over the surface, so the theme's text keeps 4.5:1 on it. Group
 * opacity would fade the text as well.
 */
export function dimmedFill(band: Band, surface: string): string {
  return composite(`${BANDS_HEX[band]}${DIM_ALPHA}`, surface);
}

/** The map's "you are here" dot and its ring, as the mockup (Task 16, D8); same in both themes. */
export const USER_DOT = Object.freeze({ fill: '#3b82f6', ring: '#ffffff' });

/** The dimmed backdrop behind a sheet, both themes (Task 16, D12). */
export const SCRIM = 'rgba(0,0,0,0.4)';
