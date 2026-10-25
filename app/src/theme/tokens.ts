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
});

export const TOKENS: Readonly<Record<ThemeName, Tokens>> = Object.freeze({ dark, light });
