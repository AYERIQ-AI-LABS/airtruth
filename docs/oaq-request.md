# Email to OAQ: API key and acceptable use for AirTruth

Status: draft, to be sent by the owner (AYERIQ AI LABS). A reply is needed
before the first worker deploy (plan Task 19) and ideally before the public
launch.

---

**To:** OAQ team (via the contact on <https://oaq.notf.in>)
**Subject:** API key request for AirTruth, a free open-source Android AQI app on OAQ data

Hello,

I am writing from AYERIQ AI LABS about **AirTruth**, a free and open-source
air quality app for India that is built entirely on OAQ data. I would like to
ask for an API key and to check that our usage pattern is acceptable to you.

**What AirTruth is**

- A mobile app that shows the Indian National AQI (CPCB scale) at the monitor
  nearest to the user, with health advice for sensitive groups, saved places,
  a map of all stations, a 24-hour trend, and push alerts (a morning digest
  and a threshold warning).
- Free, non-commercial, no ads, no purchases, no analytics. Source code is AGPL-3.0
  on GitHub (github.com/AYERIQ-AI-LABS/airtruth); the data licence (CC BY-NC-SA 4.0)
  is explained in the repository, which tells forks they must keep the
  attribution and stay non-commercial.
- Android launch planned for **15 November 2026**, iOS later.
- OAQ, the Rainmatter Foundation and Aurassure are credited on the Welcome
  screen, the About screen and on every shared image, with each network's
  attribution string taken from the providers endpoint at runtime.

**How the app uses the API**

- The app fetches the five `all_stations_latest.json` feeds (one per
  provider) directly from the client on app open, on pull-to-refresh, and at
  most once every 15 minutes while the app is in the foreground. Nothing is
  fetched in the background on the device.
- The providers file and the per-provider hierarchy files are fetched about
  once a day. The `last24h.json` file is fetched only when a user opens the
  Trend screen for one station.
- A small Cloudflare Worker, which we operate, holds the API key, performs the
  `api_session` handshake and hands the short-lived signature to the app. The
  key is never embedded in the app binary. The same worker fetches the five
  feeds once every 15 minutes to compute alerts.
- If the worker is unreachable the app falls back to the keyless handshake so
  users are never left without a reading.

**What I would like to ask**

1. Could you issue an API key for the AirTruth worker?
2. Are there rate limits or fair-use expectations we should design to for a
   public client with this pattern? We can raise the minimum interval between
   foreground refreshes, add jitter, or cache more aggressively if you prefer.
3. If you would rather all client traffic came through our worker instead of
   the app calling OAQ directly, we are happy to do that; the app will ship
   with a proxied data path behind a remote-config switch, so we can turn it
   on at any time without a store release.
4. Is there anything in how we attribute OAQ and the networks that you would
   like changed? In particular, `meta/providers.json` currently lists CPCB,
   Airnet and Aurassure but not AirView+ or OAQ Bengaluru. What attribution
   strings should we show for those two? Until we hear from you, the app shows
   "Google AirView+ community sensors" and "OAQ Bengaluru".

Thank you for building and opening up this data. AirTruth exists because OAQ
does, and we would like to be a well-behaved client of it.

Best regards,

(owner name)
AYERIQ AI LABS
(email)
github.com/AYERIQ-AI-LABS/airtruth
