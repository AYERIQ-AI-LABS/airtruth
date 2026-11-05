import {
  DATA_LICENCE_URL,
  HOST_URL,
  LICENCE_URL,
  PRIVACY_URL,
  REPO_URL,
  reportProblemUrl,
  SITE_URL,
  SUPPORT_EMAIL,
  TERMS_URL,
} from '../src/links';

describe('links', () => {
  // The repository is public from 1.0 (owner, 5 November 2026; Task 22 step 3, D6).
  it('links the public source repository', () => {
    expect(REPO_URL).toBe('https://github.com/AYERIQ-AI-LABS/airtruth');
  });

  it('puts the terms on our own site (Task 21b, D14)', () => {
    expect(TERMS_URL).toBe('https://airtruth.ayeriq.com/terms');
  });

  it('reports a problem by email, with the version in the subject', () => {
    expect(reportProblemUrl('1.0.0')).toBe(
      'mailto:airtruth@ayeriq.com?subject=AirTruth%201.0.0%3A%20problem%20report',
    );
  });

  it('leaves the version out when the build has none', () => {
    expect(reportProblemUrl(null)).toBe(
      'mailto:airtruth@ayeriq.com?subject=AirTruth%3A%20problem%20report',
    );
  });

  it('publishes the policy and the licence on the AirTruth site (Task 21, D1–D2)', () => {
    expect(SITE_URL).toBe('https://airtruth.ayeriq.com');
    expect(PRIVACY_URL).toBe('https://airtruth.ayeriq.com/privacy-policy');
    expect(LICENCE_URL).toBe('https://airtruth.ayeriq.com/licence');
    expect(SUPPORT_EMAIL).toBe('airtruth@ayeriq.com');
  });

  it('opens only https or mailto URLs', () => {
    for (const url of [
      SITE_URL,
      PRIVACY_URL,
      LICENCE_URL,
      TERMS_URL,
      DATA_LICENCE_URL,
      HOST_URL,
      reportProblemUrl('1.0.0'),
    ]) {
      expect(url).toMatch(/^(https:\/\/|mailto:)/);
    }
  });
});
