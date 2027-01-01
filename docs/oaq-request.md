# Email to OAQ: API key and acceptable use for AirTruth

Status: draft, not sent yet (checked 1 January 2027). The owner (AYERIQ AI
LABS) sends it. The text was revised on 1 January 2027, because AirTruth 1.0
went live on Google Play in December 2026 and the earlier draft still
described a launch planned for 15 November.

Before sending:

- Make the repository public. The email links to it as the open source, and
  the link is a 404 while the repository is private (#51).
- Fill in the owner's name and the sending address at the end.

## How to reach OAQ

<https://oaq.notf.in> publishes no contact address (checked 1 January 2027).
It has no contact page, and its only outbound links are to the two
organisations that built it. The routes, in the order to try them:

1. The Rainmatter Foundation (<https://rainmatter.com>) and Aurassure
   (<https://aurassure.com>), named on the site as its builders. Send the
   email through the contact each of them publishes and ask for it to be
   passed to the OAQ team.
2. The "Contribute Data" form on the OAQ site. It is meant for sensor
   networks, and it asks for a name, an email address, a phone number and a
   location, so use it only if the first route gets no answer.

Record here the date sent, the route used, and the reply (or that none came).

---

**To:** the OAQ team (see "How to reach OAQ")
**Subject:** AirTruth, a free open-source Android AQI app built on OAQ data: API key and fair use

Hello,

I am writing from AYERIQ AI LABS about **AirTruth**, a free and open-source
air quality app for India that is built entirely on OAQ data. It went live on
Google Play in December 2026. I should have written before the launch, and I
am sorry that I did not. I would like to ask for an API key and to check that
our usage pattern is acceptable to you.

**What AirTruth is**

- A mobile app that shows the Indian National AQI (CPCB scale) at the monitor
  nearest to the user, with health advice for sensitive groups, saved places,
  a map of all stations, a 24-hour trend, and push alerts (a morning digest
  and a threshold warning).
- Free, non-commercial, no ads, no purchases, no analytics. Source code is AGPL-3.0
  on GitHub (github.com/AYERIQ-AI-LABS/airtruth); the data licence (CC BY-NC-SA 4.0)
  is explained in the repository, which tells forks they must keep the
  attribution and stay non-commercial.
- Live on Android (Google Play) since December 2026; iOS later.
- OAQ, the Rainmatter Foundation and Aurassure are credited on the Welcome
  screen, the About screen and on every shared image, with each network's
  attribution string taken from the providers endpoint at runtime.

**How the app uses the API**

- The app fetches the five `all_stations_latest.json` feeds (one per
  provider) directly from the client on app open, on pull-to-refresh, and at
  most once every 15 minutes while the app is in the foreground. Nothing is
  fetched in the background on the device.
- The providers file is fetched about once a day. The `last24h.json` file is
  fetched only when a user opens the Trend screen for one station.
- A small Cloudflare Worker, which we operate, fetches the five feeds once
  every 15 minutes to compute alerts. It performs the `api_session` handshake
  and hands the short-lived signature to the app.
- We have no API key today, so the worker and the app both use the keyless
  handshake. If you issue a key, only the worker will hold it. It will never
  be in the app binary or in the repository. The app keeps the keyless
  handshake as a fallback for when the worker is unreachable, so users are
  never left without a reading.

**What I would like to ask**

1. Could you issue an API key for the AirTruth worker?
2. Are there rate limits or fair-use expectations we should design to for a
   public client with this pattern? We can raise the minimum interval between
   foreground refreshes, add jitter, or cache more aggressively if you prefer.
3. Would you rather all client traffic came through our worker instead of the
   app calling OAQ directly? The installed app already has a proxied path for
   the station feeds behind a remote-config switch, so we can turn that on at
   any time without a store release. The 24-hour trend file and the providers
   file still come from OAQ directly; moving those to the worker needs an app
   update, which we would ship.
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
