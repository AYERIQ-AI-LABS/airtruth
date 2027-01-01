// Every external URL the app opens (Task 21, D1–D2). The policy and the licence
// are on our own site, so they resolve whether or not the repository is public.
export const SITE_URL = 'https://airtruth.ayeriq.com';
export const PRIVACY_URL = `${SITE_URL}/privacy-policy`;
export const LICENCE_URL = `${SITE_URL}/licence`;
export const TERMS_URL = `${SITE_URL}/terms`;
/** The public source repository (owner, 5 November 2026; Task 22 step 3, D6). */
export const REPO_URL = 'https://github.com/AYERIQ-AI-LABS/airtruth';
export const DATA_LICENCE_URL = 'https://creativecommons.org/licenses/by-nc-sa/4.0/';
/** OAQ's page for hosting a monitor (spec §7.6). */
export const HOST_URL = 'https://oaq.notf.in/own';
export const SUPPORT_EMAIL = 'airtruth@ayeriq.com';

/** "Report a problem": an email, until the repository's issue templates are public (D2). */
export function reportProblemUrl(version: string | null): string {
  const app = version ? `AirTruth ${version}` : 'AirTruth';
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`${app}: problem report`)}`;
}
