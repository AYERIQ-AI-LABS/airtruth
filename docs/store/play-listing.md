# Google Play listing

Task 21b wrote the target audience and data safety answers (S10, and the Play half of S9). Task 22 Step 3 added the listing text, the store settings, the content rating answers, the feature graphic and the screenshots (task plan `docs/superpowers/plans/2026-11-05-task-22-step-3-store-listing.md`). Every answer here must match `docs/site/privacy-policy.md` line for line. When the policy changes, change this file in the same PR.

The text in each `text` block below is pasted into Play Console as it stands. `scripts/play-listing.test.mjs` checks Play's limits: title 30 characters, short description 80, full description 4,000.

## Store listing

### Title

```text
AirTruth
```

### Short description

```text
Live air quality near you, from India's open monitors, with health advice.
```

### Full description

```text
AirTruth shows the air quality where you are, right now, and what it means for you.

Open the app to see the Indian National AQI from the monitor nearest to you: the band and its colour, the pollutant driving it, how far away the monitor is and how old the reading is. Below it is plain advice, taken from CPCB's health statements and the MoHFW air pollution advisory, for the people it matters to: children, older adults, people with asthma, COPD or a heart condition, and pregnant women.

What you get
• Now: the AQI near you and what to do about it
• Places: home, office or a parent's city, side by side
• Map: every reporting monitor around you, with reference stations and community sensors marked apart
• Trend: the last 24 hours, and the best window of the day to be outdoors
• Morning digest and alerts, if you want them: one push at the time you choose, and an alert when a saved place gets worse than your limit
• Share: a clean image of the reading to send to family and friends

Honest numbers
AirTruth computes the AQI on your phone with CPCB's breakpoints, from the latest 15-minute readings rather than CPCB's 24-hour average, and says so. It always tells you whether you are reading a regulatory reference station or a nearby community sensor, and it tells you when a reading is old instead of hiding it.

Privacy and security
AirTruth asks for two permissions only: your location while you use the app, and notifications. It works without either; you can pick a city instead. Your exact location never leaves your phone unless you turn on alerts, and then the only locations sent are your saved places, each rounded to about 110 m. There are no analytics, no advertising and no trackers. There is no account and no email sign-up. Everything the AirTruth server holds about you is deleted with one tap in Settings. The code is open source, so anyone can check these claims: https://github.com/AYERIQ-AI-LABS/airtruth

Where the data comes from
OAQ, India's Open Air Quality Platform, built by the Rainmatter Foundation and Aurassure, with readings from CPCB (State & Central Pollution Control Board, Government of India), Google AirView+ community sensors, OAQ Bengaluru, Airnet (Center for Study of Science, Technology and Policy (CSTEP)) and Aurassure's University Clean Air Network. The data is published under CC BY-NC-SA 4.0.

Free, for good
No ads, no in-app purchases, no subscriptions. Made by AYERIQ AI LABS. Open source under the GNU AGPL-3.0.
Privacy policy: https://airtruth.ayeriq.com/privacy-policy

AirTruth's advice is general guidance, not medical advice. If you have a heart or lung condition, are pregnant, or care for a child or an older person, ask your doctor what is right for you.
```

### Graphics

| Asset             | File                                                  | Play's rule                                        |
| ----------------- | ----------------------------------------------------- | -------------------------------------------------- |
| App icon          | `docs/store/icon/play-icon-512.png`                   | 512×512, 32-bit PNG                                |
| Feature graphic   | `docs/store/feature-graphic.png`                      | 1024×500, JPEG or 24-bit PNG with no alpha         |
| Phone screenshots | `docs/store/screenshots/1-…png` to `8-…png`, in order | 2 to 8; 1080×1920 here; long side at most 2× short |

`scripts/store-assets.test.mjs` checks the sizes and that no file has an alpha channel. How the screenshots are captured is in `docs/store/screenshots/README.md`.

## Store settings

| Setting                | Answer                                                                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| App or game            | App                                                                                                                                |
| Free or paid           | Free                                                                                                                               |
| Category               | Weather                                                                                                                            |
| Tags                   | The owner picks in Play Console; suggested: Weather, Health & fitness                                                              |
| Contact email          | airtruth@ayeriq.com                                                                                                                |
| Website                | <https://airtruth.ayeriq.com>                                                                                                      |
| Privacy policy         | <https://airtruth.ayeriq.com/privacy-policy>                                                                                       |
| Contains ads           | No                                                                                                                                 |
| App access             | All functionality is available without signing in; there is no account                                                             |
| In-app purchases       | None                                                                                                                               |
| News app               | No                                                                                                                                 |
| Government app         | No                                                                                                                                 |
| Financial features     | None                                                                                                                               |
| Health apps (if asked) | General health and wellness information (air quality and the health advice for it). Not a medical device, no health data collected |

## Content rating

The answers the owner gives in Play Console's IARC questionnaire (Task 22 step 3, D13).

| Question                                                      | Answer                          |
| ------------------------------------------------------------- | ------------------------------- |
| Category                                                      | Reference, News, or Educational |
| Violence, blood or gore                                       | No                              |
| Sexual content or nudity                                      | No                              |
| Profanity or crude humour                                     | No                              |
| Drugs, alcohol or tobacco                                     | No                              |
| Gambling or simulated gambling                                | No                              |
| Users can interact or exchange content with each other        | No                              |
| Shares the user's current location with other users           | No                              |
| Digital purchases                                             | No                              |
| Unrestricted internet access (a web browser or search engine) | No                              |

Expected rating: Everyone / IARC 3+. After submission, record the rating the certificate gives here.

## Target audience and content

- **Target age group:** 18 and over.
- **Designed for children:** no. The app is not directed at children, has no age-gated features, and collects no information about age (policy: Children). The Families policy does not apply.
- **Appeals to children:** no. The listing and the app use no characters, games or child-directed imagery.

## Data safety

**Does the app collect or share any of the required user data types?** Yes, but only once the user turns on alerts (the morning digest or a place's alerts). With alerts off, nothing below is sent.

| Data type                                   | Collected | Shared | Optional | Purpose           | Detail                                                                                                                                                                                                                                                                |
| ------------------------------------------- | --------- | ------ | -------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Location → Precise location                 | Yes       | No     | Yes      | App functionality | Each saved place's position, rounded to about 110 m (3 decimals). That is finer than Play's 3 km² line for "approximate", so it is declared precise. A place saved as a monitor sends the monitor's id instead.                                                       |
| Location → Approximate location             | Yes       | No     | Yes      | App functionality | A place saved as a city is sent as a central point for that city (its centroid when it was saved), which says no more than which city the user chose. Declared as well as precise because Play rejected version code 3 on 24 December 2026 under both location types. |
| Device or other IDs                         | Yes       | No     | Yes      | App functionality | The random install id and the Expo push token.                                                                                                                                                                                                                        |
| App activity → Other user-generated content | Yes       | No     | Yes      | App functionality | The names the user gives saved places ("Home", "Office"), shown in their own pushes.                                                                                                                                                                                  |

- **Shared with third parties:** no. Expo's push service, Google's Firebase Cloud Messaging and Cloudflare process data on our behalf, which Play does not count as sharing.
- **Encrypted in transit:** yes (HTTPS only).
- **Users can ask for their data to be deleted:** yes. In the app: Settings → Delete my alert registration, which takes effect at once (or as soon as the phone is back online). By email: privacy@ayeriq.com.
- **Retention:** a registration that the app has not updated for 90 days is deleted automatically.
- **Not collected:** name, email, phone number, contacts, photos, health data, financial data, browsing history, analytics, crash logs and advertising ids. The app's own location use stays on the phone (policy: What stays on your phone).
- **Independent security review:** no.
- **IP address: not collected.** The AirTruth server uses each request's IP address only for rate limiting, in memory while it answers the request, which Play counts as ephemeral processing. Cloudflare's per-request invocation logs are off (`[observability.logs] invocation_logs = false` in `worker/wrangler.toml`, guarded by a test), and the worker's own log lines never contain it (owner, 29 October; policy: What leaves your phone and when).

**Declared permissions.** The release build declares nine permissions (`scripts/apk-permissions.mjs` lists them with reasons): fine and coarse location, notifications, internet, network state, vibrate, and three that push delivery and AndroidX need. The user is asked for location and notifications only. `smoke.yml` fails if a build declares anything else, so a new permission is a decision made here first.

The answers above describe 1.0. A version that adds Google Maps (Task 16b, moved to 1.1) or a crash reporter updates the policy and this file first.
