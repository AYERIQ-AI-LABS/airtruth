import type { ThemeName } from '../theme/tokens';

// OpenFreeMap's keyless OpenStreetMap styles (ADR-2, Task 16 D15).
export const MAPLIBRE_STYLES: Readonly<Record<ThemeName, string>> = Object.freeze({
  light: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark',
});

/** The font both styles serve glyphs for; marker glyphs and cluster counts use it. */
export const MAPLIBRE_FONT = ['Noto Sans Bold'];
