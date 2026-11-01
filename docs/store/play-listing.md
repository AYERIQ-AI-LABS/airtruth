# Google Play listing

Task 21b wrote the target audience and data safety answers (S10, and the Play half of S9). Task 22 Step 3 adds the listing text, the content rating answers and the screenshots. Every answer here must match `docs/site/privacy-policy.md` line for line. When the policy changes, change this file in the same PR.

## Target audience and content

- **Target age group:** 18 and over.
- **Designed for children:** no. The app is not directed at children, has no age-gated features, and collects no information about age (policy: Children). The Families policy does not apply.
- **Appeals to children:** no. The listing and the app use no characters, games or child-directed imagery.

## Data safety

**Does the app collect or share any of the required user data types?** Yes, but only once the user turns on alerts (the morning digest or a place's alerts). With alerts off, nothing below is sent.

| Data type                                   | Collected | Shared | Optional | Purpose           | Detail                                                                                                                                                                                                          |
| ------------------------------------------- | --------- | ------ | -------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Location → Precise location                 | Yes       | No     | Yes      | App functionality | Each saved place's position, rounded to about 110 m (3 decimals). That is finer than Play's 3 km² line for "approximate", so it is declared precise. A place saved as a monitor sends the monitor's id instead. |
| Device or other IDs                         | Yes       | No     | Yes      | App functionality | The random install id and the Expo push token.                                                                                                                                                                  |
| App activity → Other user-generated content | Yes       | No     | Yes      | App functionality | The names the user gives saved places ("Home", "Office"), shown in their own pushes.                                                                                                                            |

- **Shared with third parties:** no. Expo's push service, Google's Firebase Cloud Messaging and Cloudflare process data on our behalf, which Play does not count as sharing.
- **Encrypted in transit:** yes (HTTPS only).
- **Users can ask for their data to be deleted:** yes. In the app: Settings → Delete my alert registration, which takes effect at once (or as soon as the phone is back online). By email: privacy@ayeriq.com.
- **Retention:** a registration that the app has not updated for 90 days is deleted automatically.
- **Not collected:** name, email, phone number, contacts, photos, health data, financial data, browsing history, analytics, crash logs and advertising ids. The app's own location use stays on the phone (policy: What stays on your phone).
- **Independent security review:** no.
- **IP address: not collected.** The AirTruth server uses each request's IP address only for rate limiting, in memory while it answers the request, which Play counts as ephemeral processing. Cloudflare's per-request invocation logs are off (`[observability.logs] invocation_logs = false` in `worker/wrangler.toml`, guarded by a test), and the worker's own log lines never contain it (owner, 29 October; policy: What leaves your phone and when).

The answers above describe 1.0. A version that adds Google Maps (Task 16b, moved to 1.1) or a crash reporter updates the policy and this file first.
