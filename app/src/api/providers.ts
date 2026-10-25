import type { ProviderId } from '@airtruth/aqi';

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  attribution: string;
}

/**
 * Used for any provider `meta/providers.json` does not list, and when it
 * cannot be fetched. cpcb, airnet and aurassure are the live strings of
 * 25 October. The live file has no airview or oaq entry, so those two are
 * provisional, from the spec's wording, until OAQ gives the official ones (#50).
 */
export const BUNDLED_PROVIDERS: readonly ProviderInfo[] = [
  {
    id: 'cpcb',
    name: 'CPCB',
    attribution: 'State & Central Pollution Control Board, Government of India',
  },
  { id: 'airview', name: 'AirView+', attribution: 'Google AirView+ community sensors' },
  { id: 'oaq', name: 'OAQ Bengaluru', attribution: 'OAQ Bengaluru' },
  {
    id: 'airnet',
    name: 'Airnet',
    attribution: 'Center for Study of Science, Technology and Policy (CSTEP)',
  },
  { id: 'aurassure', name: 'Aurassure', attribution: "Aurassure's University Clean Air Network" },
];

/**
 * One entry per provider in `PROVIDERS` order (the bundled list's order):
 * live wins per id, bundled fills the gaps, and unknown live ids are dropped.
 */
export function mergeProviders(
  live: readonly { id: string; name: string; attribution: string }[],
): ProviderInfo[] {
  return BUNDLED_PROVIDERS.map((bundled) => {
    const found = live.find((p) => p.id === bundled.id);
    return found ? { id: bundled.id, name: found.name, attribution: found.attribution } : bundled;
  });
}
