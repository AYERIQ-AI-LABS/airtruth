# AirTruth: design document

Date: 2026-10-22
Status: draft for approval
Owner: AYERIQ AI LABS (Ayeriq)
Target: Android on Google Play by 15 November 2026. iOS follows when the Apple Developer account exists.

## 1. Intent

AirTruth is a free, open-source mobile app for Android and iOS that tells people in India how bad the air is where they are right now, what that level does to their health, and what to do about it. It exists for the winter smog season, when someone opens their phone on a December morning and needs to decide in five seconds whether to wear a mask, cancel the walk, or keep the children in.

The data comes from OAQ, India's Open Air Quality Platform (<https://oaq.notf.in>), built by Rainmatter Foundation and Aurassure. OAQ aggregates five monitoring networks into one API: CPCB regulatory stations across India, Google AirView+ community sensors in metros, OAQ Bengaluru, CSTEP Airnet, and Aurassure's University Clean Air Network. AirTruth is a client for that data, not a data source of its own.

The app is published under the banner of AYERIQ AI LABS. It will always be open source.

## 2. Goals

- A person with location on gets a readable, honest answer within two seconds of opening the app: Indian AQI, band name, what it does to them, and what to do.
- Health advice is specific to the band and to the person's group: general, children, asthma/COPD, elderly, heart conditions, pregnant.
- Saved places (home, school, office, family in another city) each get their own alerts.
- One morning digest notification covering all saved places, plus a push when any place crosses into Very Poor or Severe.
- Last 24 hours and longer history, with the least-bad window of the day called out.
- A map of every monitor with its current colour.
- Works in light and dark theme. English in version 1; Hindi in version 2 (owner's decision, 22 October), with the string infrastructure in place from the start.
- Attribution to OAQ and all five networks is visible, correct, and never hidden.
- The codebase is clean enough that a stranger can build it from the README in under an hour and send a pull request.

## 3. Non-goals

- No forecasting. The API does not provide one and the app must not fake one.
- No indoor air quality, no hardware pairing.
- No user accounts, no social features beyond sharing an image.
- No chatbot.
- No analytics or advertising SDKs.

## 4. Anti-goals

Things that would make this a failure even if it technically works:

- Showing a confident number from a monitor that is 40 km away or three days stale, without saying so.
- Health advice that reads as medical diagnosis, or that was invented rather than sourced.
- Any monetisation. The data licence forbids commercial use, and the app's trust depends on having nothing to sell.
- Attribution buried or dropped by a fork.
- Draining the battery or the OAQ API with aggressive polling.

## 5. Constraints

- **Data licence.** OAQ data is CC BY-NC-SA 4.0. The app must be non-commercial, must attribute OAQ, Rainmatter Foundation, Aurassure, and each of the five networks by their official attribution strings from the providers endpoint, and must state that derived data carries the same licence.
- **Code licence.** GNU AGPL-3.0 (`AGPL-3.0-only`), replacing MIT before the repository went public (owner, 5 November 2026; Task 22 step 3 plan, O2). Copies must stay open source, including a modified worker run as a service. Contributors also grant AYERIQ AI LABS the right to release their contributions under other terms (`CONTRIBUTING.md`; O4). The README states both licences and that the code licence does not extend to the data.
- **API access.** The handshake endpoint accepts an API key. It also works without one today. For a public app the key will be requested from OAQ. The key must not ship inside the app binary or the public repo (see section 11).
- **Store policies.** Health-adjacent content needs a disclaimer. Location and notification permissions need plain-language justification. Both stores require a privacy policy URL.
- **Coverage.** Hyperlocal sensors exist mainly in Bengaluru, Bhubaneswar, Rourkela, Delhi NCR, and a handful of other cities. Elsewhere, CPCB reference stations are the only source, and many cities have none within 25 km. The app must handle "no monitor nearby" as a normal state, not an error.

## 5a. Release plan

The owner wants the first release on Google Play by 15 November 2026, before Delhi's smog peak. That is about three and a half weeks from this document, so version 1 is split into two releases. Everything listed is still version 1 scope; the split is only about what ships on the 15th.

**1.0, Android, 15 November:**

- Now with all its states (loading, stale, offline, no monitor nearby, location denied)
- Places, Search, first run, Settings
- Map with clustering and the detail sheet (MapLibre with OpenStreetMap tiles only)
- Trend, 24-hour view only, with the best-window card
- Alerts: the worker, morning digest, threshold pushes
- About with full attribution, the AQI explainer, share image
- Light and dark theme, English
- The GitHub repository public with README, licences, CONTRIBUTING, privacy policy

**1.1, Android, within four weeks of 1.0:**

- Home screen widget
- Trend 7-day and month views
- US EPA scale toggle
- Google Maps engine and the Settings engine toggle (moved from 1.0 by the owner on 1 November: Google's Maps SDK collects data when a map loads, so the privacy policy and Play data safety answers must change before it ships)

**iOS, when the Apple Developer account exists:** the same code, released via TestFlight first. Nothing in 1.0 is Android-only in code; only the store release is.

**2.0:** Hindi (UI strings and reviewed health advice), then regional languages.

Google Play note: the Play Console account is an organisation account (owner, 16 December 2026; earlier versions of this spec said personal). Google documents the mandatory 14-day closed test for personal accounts created after 13 November 2023 only, so it should not apply; confirm on the Play Console dashboard before planning the production release. The plan still puts an installable build on the internal test track in week one and updates it continuously, so review and device testing happen throughout rather than at the end.

## 6. The people and the moments

- **The winter morning.** Delhi NCR resident, 7:30 am, December. Wants: how bad, mask or not, send the kid to school sports or not. Opens the app or reads the morning notification without opening it.
- **The parent.** Has home and the child's school saved. Wants a push when the school crosses into Very Poor.
- **The patient or carer.** Asthma, COPD, heart condition, or caring for an elderly parent. Wants advice tuned to that, set once as a default, not toggled each visit.
- **The family group forwarder.** Wants to share today's reading as an image to a WhatsApp group.
- **The sceptic.** Has seen three apps show three numbers. Wants to know which monitor, how far, how old, and what scale.
- **The Bengaluru or Bhubaneswar resident.** Has a community sensor within a kilometre. Gets genuinely hyperlocal data and should see that it is a sensor, not a reference station.

## 7. Screens

Five tabs: Now, Places, Map, Trend, About. Plus first-run, search, settings, and the AQI explainer as pushed screens. The approved mockups are in `.superpowers/brainstorm/<session>/content/` of the ayeriq-web repo. The authoritative file is `all-screens-both-themes.html` (every screen and state, dark and light, approved 22 October); `now-screen.html` and `other-screens.html` are the earlier drafts. They are references, not pixel specs. The plan's first task copies the approved file into this repo under `docs/mockups/`.

### 7.1 Now

Layout approved as "advice first":

- Header: place name (saved place name or "Current location"), monitor name, distance to monitor, monitor type (reference station or community sensor), reading age.
- Compact AQI block: the number, band name, dominant pollutant, CPCB colour as background, the six-band colour bar with a marker. Tapping the bar or the band name opens the AQI explainer.
- Advice card, the main content: group chips (General, Children, Asthma/COPD, Elderly, Heart, Pregnant) with the user's default pre-selected; then Mask, Outdoors, Indoors, Watch for, each one or two lines (Watch for up to three, since it lists every symptom the source names). Below it, one line: "General guidance, not medical advice. Source: [name]."
- Three tiles: PM2.5, PM10 (or the next available pollutant), and trend arrow: the latest reading versus the reading three hours before it. A city average has no tiles, since a mean of stations has no per-pollutant values (Task 14, D13).
- Pull to refresh. An "updated at" line in the header, worded "Checked at 7:14 am" from the fetch time, naming any network that sent no new data (Task 14, D9). Clock times are IST, as on Trend.
- Share button in the header: renders the AQI block and advice headline as an image with AirTruth and OAQ attribution baked in. The card and the copied text name the monitor and its city (or "{city} (city average)"), never the user's own label for the place, and give the reading's IST date and time; the footer reads "AirTruth · free on Google Play" (no URL: airtruth.in is unregistered and a shared image cannot be recalled) and "Data: OAQ, {networks}" (owner, 27 October; Task 20, D1–D2).

States:

- **Loading.** Skeleton of the layout, not a spinner, while the handshake and station list load.
- **Stale.** Reading older than 90 minutes (owner decision, 23 October: CPCB publishes about an hour behind, so 60 would show on most reference stations): an amber banner "Last reading 2 h ago. The monitor may be down." The number stays visible.
- **Offline.** A refresh failed with cached data on screen: the last cached reading, its AQI block dimmed to a band tint (Task 14, D8), with "Could not refresh. Showing data loaded at 7:14 am. Pull down to retry." The copy says the app could not refresh, not that the phone is offline: all feeds failing looks the same, and the phone's HTTP cache can answer a refetch, so nothing claims the data is live (Task 14, D8). Pull to refresh retries. The monitor shown is the one that was nearest and reporting when the data was fetched, with its real age now, so a cache many hours old still shows its reading under the stale banner instead of "No monitor nearby" (Task 13, D2).
- **No monitor nearby.** Nothing valid within 25 km: a full-screen state with "No monitor within 25 km of you", the nearest city with coverage and its distance, and buttons to open that city or search.
- **Location denied.** The place picker opens instead: the saved places with their readings, and "Search a city". The banner offers "Use my location", which re-asks; over a selected place it stays as a soft banner, and a grant switches Now to the current location (Task 14, D10). After a permanent denial the phone will not ask again, so it offers "Open settings" instead. With location services off it says so and offers to turn them on; when no position arrives in time it offers a retry. A position under 10 minutes old is reused rather than taking a new one on every open (#65).

### 7.2 Places

- List of saved places. Each row: colour square with the AQI, place name, band, distance to monitor, reading age. The current location is pinned at the top when permission is on.
- Tap a row to open it in Now (the pinned row shows the current location). Swipe left to reveal Delete. Long-press to drag and reorder. Screen-reader users get Move up, Move down and Delete as actions on each row (Task 15, D10).
- "Add a place" opens Search.
- Each place has an alerts toggle in its row's detail (see Settings). Until alert registration (Task 19) the row shows only a bell for the place's alerts state; it is not yet a control (Task 15, D11).

### 7.3 Search

- Text field searching city names and station names across all providers, matched case-insensitively with simple prefix and contains matching: a start match first, then a word start, then any other match, at most 30 stations and 30 cities. The names come from the merged station list, every located station whether reporting or not, not from the hierarchy endpoints: that list holds every city and station that can be saved (Task 15, D1, approved by the owner on 26 October). A station without coordinates is not listed, since it cannot be saved.
- Results grouped by city, then stations within it. Selecting a city saves the city centroid as the place (computed as the mean of its valid stations); selecting a station saves that station. The feeds carry no state, so same-name stations more than 50 km apart are listed as separate cities (live data has two Aurangabads 1,086 km apart), and a saved city is matched back by name and saved centroid. A city whose monitors are all stale is still listed, marked "No current reading", and its centroid comes from those stale stations so it can be saved (owner decision, 23 October); a city with no located station has no city row.
- A "Use my current location" row at the top. It saves nothing: Now follows the live location, as the pinned Places row does, and Search closes; without permission it asks first, and says why when it cannot (Task 15, D8, owner decision of 26 October).
- Cities whose name matches are listed above the stations, so someone typing a city name sees the city first; a station's city is named by its group heading, not listed again; each result names its band next to its colour. After a failed refresh the results say when their data was loaded (Task 15, D5, D18).
- Also used as the fallback on first run when location is denied.

### 7.4 Map

- Full-screen map with one marker per valid station across all providers, coloured by band. Circle markers for reference stations, square for sensors. Stale stations (over 2 hours) drawn at 40% opacity. Rendered by Google Maps or MapLibre (OpenStreetMap) per the Settings "Map engine" choice; see section 12.
- Marker clustering below city zoom only (zoom 10, where a fix or a place opens), so the first view shows every monitor. Cluster bubbles are neutral, with the count; tapping one zooms in to where it splits. Where markers overlap, a current reading draws above a stale one and a worse band above a better one (within a map tile, as the map engine draws tile by tile), each marker with its own letter, and a tap opens the marker nearest it, the top one where several share a spot. The map stays north up.
- Each marker carries its band's letter (G, S, M, P, V, X), and the legend below the map names every band next to its colour, so colour never carries the meaning alone. A station with no value for the chosen parameter is drawn grey.
- "You are here" dot when permission is on, drawn from the same one-time location fix Now uses; the map never starts a continuous location feed (#64).
- Tapping a marker opens a bottom sheet: name, network and type, band and number (the full AQI), reading age, what the marker shows ("On the map: PM2.5 95 · Satisfactory", since the chosen parameter's sub-index can differ from the full AQI), available pollutant values, and "Save as place", which saves and selects the station and switches to Now.
- Parameter switch (PM2.5 default, PM10, NO2, O3 where available) that recolours markers by that pollutant's sub-index. The subtitle counts the monitors and how many report the chosen parameter; screen readers reach monitors by name through Search and Places.
- When a refresh fails the map keeps the last data and says "Could not refresh", as Now does.

### 7.5 Trend

- For the place currently selected in Now.
- Segments: 24 h, 7 days, this month. 24 h uses the last24h endpoint. 7 days and month use the daily history files.
- Line chart of AQI in one colour (as the approved mockup), band thresholds as faint horizontal lines labelled with their band, touch to scrub (the time, the AQI and, for screen readers, the band). Times are India Standard Time, the stations' own clock. The line breaks where the data has an outage.
- "Best window today" card (or "yesterday" when the rolling 24 hours put it there): the contiguous span of at least two hours with the lowest average, widened while each neighbouring reading is no worse than the worst reading of that lowest span (owner decision, 26 October: widening through the whole band could make one steady Moderate day a single 18-hour window), and a sentence about when it climbs, said only when the climb comes within 3 hours of the window's end (owner decision, 26 October). A window never spans a gap of more than 30 minutes in the data (one missed reading is tolerated). The sentence ends "Plan outdoor time for {period}", the period of the window's start: morning, early afternoon, afternoon or evening. A window that starts at night (21:00 to 04:59) leaves that sentence out (owner decision, 26 October), and so does a window whose band is Poor, Very Poor or Severe, because the health advice for those bands says to stay indoors (owner decision, 17 December).
- Peak, low, average for the range.

### 7.6 About

- Data: the OAQ description, Rainmatter Foundation and Aurassure, the five networks with their official attribution strings fetched live from the providers endpoint (with a bundled fallback), the CC BY-NC-SA 4.0 badge linking to the licence.
- A paragraph on sensor versus reference station accuracy.
- AQI scale: the six CPCB bands with ranges and colours, and a note that the app computes AQI from concentrations.
- Health advice sources.
- Your privacy (between "How the number is made" and "Made by"): the Play listing's privacy promise, shortened, with the one "Privacy policy" link (Task 22 step 3, D5).
- Made by AYERIQ AI LABS, AGPL-3.0 licence, "Source code" (the public repository), version, "Report a problem". The licence and the policy are pages on `airtruth.ayeriq.com`, and "Report a problem" opens an email to `airtruth@ayeriq.com`, so users need no GitHub account (owner, 27 October; Task 21, D2). The repository is public from 1.0 under the AGPL-3.0, so the app says "Open source": `AirTruth {version} · Open source` and "Free. No ads, no tracking. Open source under the AGPL-3.0." (owner, 5 November 2026; Task 22 step 3 plan, O1, D4, reversing Task 21b D4). The card also links Terms (`airtruth.ayeriq.com/terms`) and the Open-source licences screen, which lists every npm package and the main native Android libraries with their licence texts (Task 21b).
- "Host a monitor in your area" linking to OAQ's page.

### 7.7 First run

Three screens, skippable after the first:

1. What AirTruth is, in two lines, with the OAQ attribution.
2. Location: why it is needed, "Allow" and "Pick a city instead". A one-line tip: the number comes from the nearest monitor, not your exact street.
3. Notifications: what the morning digest is, time picker defaulting to 7:30, "Turn on" and "Not now".

Then a single question: "Who is this advice for?" with the group chips, defaulting to General.

On finishing first run, the app saves one place automatically so the digest has something to report: the current location as "Home" if location was allowed (the user can rename or delete it), or the picked city otherwise. Without this, a user who turns on the digest but never saves a place would get nothing. Section 14 reflects that this saved place is what leaves the device if alerts are on. "Home" is saved only when no place is saved yet, so an install that already has places gets no duplicate; with no position yet it is not saved, and Settings then says the digest needs a place. Turning the digest on in first run also turns on threshold alerts for that first-run place, as the screen's sentence promises. Each step after the first has "Skip", which finishes with what was chosen so far (Task 18, D4–D6, D9).

### 7.8 Settings

Reached from About or a gear in Places:

- Advice group default.
- Morning digest: on/off, time (in quarter hours, since the worker's cron ticks every 15 minutes; Task 18, D8). The worker sends it at the first tick from that time and catches up for 60 minutes (#69).
- Threshold alerts: on/off, threshold band (Poor, Very Poor, Severe; default Very Poor), per-place toggles.
- Language: System, English, Hindi. In 1.0 the row shows English and cannot be changed, until a second language ships (Task 18, D10).
- Theme: System, Light, Dark.
- Map engine: Google, OpenStreetMap. Shown only when the build has a Google Maps key; otherwise OpenStreetMap is used silently.
- AQI scale: Indian (CPCB), US EPA. Indian is the default and the band names and advice always follow the Indian scale; the US toggle only changes the number and colour shown, with a label "US AQI".
- Units: fixed to µg/m³ and mg/m³ as the API provides; no toggle.
- Clear cached data. Your alert id (the install id, shown while the server holds a registration, tap to copy; Task 19, D12; quoted in access requests to `privacy@ayeriq.com`; Task 21b, D3). Delete my alert registration (see section 11).

### 7.9 AQI explainer

A pushed sheet: the six bands as rows with range, colour, name, one-line health meaning. A short "What is PM2.5" paragraph and one line each for the other pollutants. The one-line meaning is the general group's sourced `effects` from the advice file, and the sheet ends with the note that the app uses the latest 15-minute reading while CPCB uses 24-hour averages (§9; Task 14, D17).

### 7.10 Home screen widget

- Android: a small widget showing the AQI, band and place name for the first saved place (or current location), refreshed on the OS schedule and whenever the app refreshes.
- iOS: a small and medium WidgetKit widget with the same content.
- Tapping opens Now for that place.
- Data path (my call): the app writes the latest value for the widget place to shared storage (App Group on iOS, SharedPreferences on Android) every time it refreshes, so the widget always has something to show. For refreshes while the app is closed, both widgets call the worker's `GET /v1/aqi/{provider}/{stationId}` endpoint (section 11), which returns the computed AQI, band and reading age. WidgetKit cannot run the TypeScript AQI package, and porting it to Swift would duplicate it, so the worker is the single place AQI is computed for widgets.

## 8. Data and API

See the OAQ API reference. Summary of what the app uses:

- `brokerData?action=api_session` returns a 24-hour signature. Obtained through the AirTruth worker (section 11), cached on device until 30 minutes before expiry.
- `meta/providers.json` for attribution strings. On 25 October it lists only cpcb, airnet and aurassure, so the app merges it over a bundled list of all five; the `airview` and `oaq` strings are provisional until the wording in OAQ's documentation replaces them (#147).
- `provider={p}/meta/hierarchy.json` for each provider. Not fetched in 1.0: Search and city centroids come from the merged station list (Task 15, D1, approved by the owner on 26 October).
- `provider={p}/live/global/all_stations_latest.json` for each of the five providers, merged into one station list. This is the main feed. Fetched on app open, on pull to refresh, and at most once per 15 minutes in the foreground.
- `provider={p}/live/sensors/{id}/last24h.json` for the Trend 24 h view. The file holds the station's last 96 readings, which can be days old; the app keeps only those from the last 24 hours.
- `provider={p}/history/daily/{id}/{y}/{m}/{d}.json` for 7-day and month views.

Station record fields: id, name, city, lat, lon, provider, type, last_seen, and pollutant values where present: pm25, pm10, no2, so2, co, o3, nh3, temp, humid, ws, wd.

Validity rules, applied before any "nearest" logic:

- Discard stations where lat or lon is null, or both are 0.
- Treat last_seen older than 2 hours as stale: still shown on the map at reduced opacity, never chosen as nearest, excluded from city centroids.
- Treat a pollutant value as missing if null or negative.

Nearest monitor: the closest valid station within 25 km by great-circle distance. No preference between sensors and reference stations; the type is shown instead. If none, the "no monitor nearby" state.

Caching: the merged station list and the last reading for each saved place persist on device so the offline state has something to show.

## 9. AQI computation

The Indian National AQI as published by CPCB. For each available pollutant, compute the sub-index by linear interpolation within the CPCB breakpoint table; the AQI is the maximum sub-index and the dominant pollutant is the one that produced it. Bands: Good 0–50, Satisfactory 51–100, Moderate 101–200, Poor 201–300, Very Poor 301–400, Severe 401–500. Values above the top breakpoint are capped at 500 and labelled "500+".

CPCB defines the AQI on 24-hour averages for PM2.5, PM10, NO2, SO2, NH3 and on 8-hour averages for CO and O3. The app computes the sub-index from the latest 15-minute reading instead, which is what every consumer AQI app does and what people expect from a "now" number. The About screen and the explainer say this plainly. The Trend screen's daily figures use the daily aggregate files, which are true averages.

The breakpoint table lives in one TypeScript file with the CPCB source cited, and the computation has unit tests against the CPCB worked examples.

US EPA AQI (for the optional scale toggle) uses the EPA breakpoint table in the same structure.

## 10. Health advice content

The advice is data, not code: one JSON file per language, keyed by band and group, with fields for effects, mask, outdoors, indoors, watch_for, and a source. The six bands times six groups is 36 entries per language.

Source: CPCB's own health statements for each AQI band are the base for "effects". Precautions for sensitive groups are drawn from the Indian Ministry of Health and Family Welfare's air pollution advisory and the WHO guidance on particulate matter. Each entry cites which. Nothing in the file is invented; where guidance is thin for a group and band, the entry says to follow the general advice. For 1.0 the document is the MoHFW NPCCHH "Health Advisory on Air Pollution" (2024), whose per-band table reproduces CPCB's health advisory; the quotes each entry relies on are kept in `packages/aqi/src/advice/SOURCES.md`. The `source` field names one or more of `CPCB National AQI`, `MoHFW air pollution advisory` and `WHO AQG 2021` joined by `+` with a space on each side, and ends with a space and `(general advice)` when a group entry repeats the general precautions; CI rejects anything else.

Every advice card carries the line "General guidance, not medical advice."

The builder writes the English entries from the cited sources. Hindi entries are version 2 work and follow the review rule in section 13.

The content file is the part of the repo most likely to receive outside contributions (translations, corrections), so it has its own CONTRIBUTING section and a schema check in CI.

## 11. Alerts and the AirTruth worker

Reliable morning digests and threshold pushes are not achievable with on-device background fetch alone: iOS runs background fetch at its own discretion and will not hit 7:30 reliably. So AirTruth has a small backend. This is my call.

The worker is a Cloudflare Worker (free tier is ample) in the same repo under `/worker`:

- **Handshake proxy.** `GET /v1/session` performs the OAQ handshake with the API key held as a worker secret and returns the signature to the app. The signature is prefix-bound and expires in 24 hours, so exposing it to the client is fine; the key never leaves the worker.
- **Alert registration.** `PUT /v1/alerts/{installId}` stores:
  - an Expo push token;
  - the digest time and timezone, and the threshold band;
  - the list of places, as station ids or rounded coordinates (3 decimals, roughly 100 m), each with the label the user gave it (such as "Home" or "Riya's school", at most 40 characters, so that their own pushes can name it) and whether it gets threshold pushes;
  - the moment the user consented, by turning alerts on.

  The app proves the id is its own with a per-install secret (`Authorization: Bearer`), kept in the phone's keystore. The worker keeps only a SHA-256 hash of it, and the first registration claims the id. One phone has one registration: saving one deletes any other install's registration with the same push token, so a registration left behind when a phone lost its secret stops pushing twice as soon as alerts are turned on again (owner, 1 November). If the user deletes instead, the old registration's next push is refused, because the app dropped its token at the reset, and the worker deletes it then; otherwise the 90-day idle deletion removes it. `DELETE /v1/alerts/{installId}` removes the registration. No account names, no emails, no device identifiers beyond the push token.
- **Scheduler.** A cron trigger every 15 minutes:
  - fetches the station feeds once, and computes AQI for every registered place from fresh readings only (at most 2 hours old), so a stale number never arrives as current;
  - sends each digest at the first tick from its local time, catching up for 60 minutes after a missed tick or a failed push, once per local day (the day it was due, so a 23:30 digest caught up after midnight is not sent twice; #69, owner 30 October). Its title is "Today's air quality", right at any digest time. The digest covers every saved place, worst first, with the sourced mask advice for Poor and worse. Places without a fresh reading say "(no reading)", and when no place has one the digest says "No fresh air quality reading is available right now. Open AirTruth to retry.";
  - sends a threshold push when a place with alerts on crosses up into the threshold band.

  Pushes go through the Expo Push API, and expire if undelivered: after 1 hour for a digest, 3 hours for a threshold push. Threshold pushes use hysteresis: a place must drop to two bands below the threshold before it can trigger again (Very Poor re-arms at Moderate, Severe at Poor). Two threshold pushes for one place are at least 6 hours apart; a crossing inside that gap is sent once the gap ends.
- **Widget read endpoint.** `GET /v1/aqi/{provider}/{stationId}` returns, for one station:
  - the computed AQI, band and dominant pollutant;
  - whether the value is capped ("500+") or partial;
  - whether the reading is stale, and its age.

  It is served from the worker's feed cache, refreshed at most once every 15 minutes (retried after 60 s while every feed fails). A provider whose feed fails keeps its previous stations, which carry their own reading age. Clients may cache the response for 5 minutes (`max-age=300`); on `workers.dev`, Cloudflare does not cache Worker responses itself. Used by the home screen widgets (section 7.10), which cannot run the AQI package and so take these flags from the worker.
- **Remote config.** `GET /v1/config` serves a small JSON config (minimum app version, direct or proxy data path, default map engine, maintenance message, feature flags), signed with an Ed25519 key held only by the worker; the app ships the public key and keeps its last good config when a response does not verify.
- **Feed proxy.** `GET /v1/feeds/latest` serves every cached station in one response, for the day OAQ asks the app to stop fetching directly; remote config switches the app over without a store release. In 1.0 that covers the station feeds behind Now, Places and the map; the trend and provider files still come straight from OAQ until the worker proxies them too (#74).
- **Health and limits.** `GET /v1/health` reports whether D1 answers and how old the last feed round and cron run are (503 past 30 minutes), for an external uptime check. Every route has a per-IP rate limit (60 a minute for alerts, 300 for the read routes) as an abuse ceiling. Push receipts are read on the next tick, and a device Expo reports as gone is deleted. Logs are JSON lines and counts go to Workers Analytics Engine; neither carries an install id, a token or a place.
- Storage is Cloudflare D1 (SQLite), not KV: the free tier of KV allows only 1,000 writes a day, which a launch-week spike would exceed, while D1 allows 100,000. Registrations untouched for 90 days are deleted. If the free Workers CPU limit is hit by the scheduler, the fallback is the paid Workers plan at about USD 5 a month, which is a hosting cost, not monetisation.

The app registers only after the user turns alerts on, and only while there is something to push: the digest or a place's alerts on, at least one saved place, and notifications allowed. When nothing is left to push it deletes the registration. It sends the registration again when anything in it changes, and at least every 7 days, so an active install never reaches the 90-day idle deletion. Firebase Messaging's auto-init is off, so the phone asks for a push token only once alerts are turned on. The Settings screen has "Delete my alert registration", which calls DELETE and clears the local token; offline, the DELETE is retried when the phone is back online, and Settings says so (Task 19).

If the worker is down, the app still works: it falls back to the direct handshake without a key (which works today) and shows a one-line notice in Settings that alerts are paused.

## 12. Technology

All my calls, chosen to match the owner's existing TypeScript and React work:

- **Expo** (latest SDK, managed workflow with config plugins), TypeScript strict, **Expo Router** for navigation, **EAS Build** for store builds.
- **TanStack Query** for all API fetching and caching. **Zustand** with MMKV persistence for places, settings and cached readings.
- **Two map engines behind one abstraction** (owner's direction, 22 October): **Google Maps** via react-native-maps and **MapLibre React Native** with OpenFreeMap's keyless OpenStreetMap vector tiles. The official store build includes a restricted Google Maps key, defaults to Google, and offers a Settings toggle to OpenStreetMap; a build without a key (any community build) gets MapLibre only. Both engines render the same GeoJSON features so markers, colours and stale opacity are identical. OpenStreetMap attribution is shown when MapLibre is active; Google's SDK shows its own. Details in the technology document, ADR-2. 1.0 ships MapLibre only; the Google engine comes in 1.1 (§5a).
- **react-native-svg** for the trend chart and the colour bar, drawn by hand rather than a charting library, to keep the bundle small and the design controlled.
- **expo-location**, **expo-notifications**, **react-native-view-shot** for share images (with **expo-sharing** for the share sheet and **expo-clipboard** for "Copy text"), **i18next** with **react-i18next** for languages.
- Widgets: **react-native-android-widget** for Android; iOS via a WidgetKit extension added with a config plugin (the community `@bacons/apple-targets` or equivalent, evaluated at build time). This is the one area that needs native code and the riskiest item in the plan; it is built last.
- Testing: **Jest** with React Native Testing Library for unit and component tests. The AQI computation, validity rules, nearest-monitor logic, and best-window logic have thorough unit tests. **Maestro** for a smoke flow in CI, on an Android emulator for 1.0; iOS joins when the Apple Developer account exists.
- Worker: TypeScript on Cloudflare Workers with **Hono**, tested with Vitest and Miniflare.
- CI: GitHub Actions running typecheck, lint, tests, and the advice-content schema check on every pull request; EAS builds on tags.

Design: dark theme as mocked, with a light theme following the same structure. CPCB band colours are the only accent colours. Typography is the system font. Minimum touch targets 44 pt. Everything readable with the OS largest font size.

## 13. Languages

English only in version 1. All UI strings live in i18next JSON from day one and health advice in its own file per language (section 10), so adding Hindi in version 2 is content work, not code work. When Hindi comes, the advice translations are reviewed by a fluent speaker before release; the English file is the source of truth and other languages are validated against the same schema, which requires every band and group, so an incomplete translation fails CI and never ships. A language file that still fails at runtime falls back to English as a whole rather than crash.

## 14. Privacy

- Location is used on device to find the nearest monitor. It is kept in memory only, never written to storage (except the one position first run saves as "Home" when location is allowed, §7.7, which the user can rename or delete), and approximate location is enough: the app accepts an approximate grant on Android and iOS and never asks to upgrade it (Task 13, D11). It is sent nowhere unless the user turns on alerts, in which case the saved places go to the AirTruth worker: their rounded coordinates or station ids, and the labels the user gave them.
- No analytics. Crash reporting is off by default; a Settings toggle can enable Sentry with no personal data. 1.0 ships no crash reporter, so Settings has no such row until one ships (owner, 27 October; Task 18, D11; #40).
- The privacy policy is a page in the repo (`docs/site/privacy-policy.md`), published on Cloudflare Pages at `https://airtruth.ayeriq.com/privacy-policy`, and linked from both store listings and the About screen. GitHub Pages cannot serve the private repository on the free plan, and the subdomain keeps the URL ours wherever the files move (owner, 27 October; Task 21, D1). Terms of use are at `/terms` beside it, and the Play data safety answers are in `docs/store/play-listing.md` (Task 21b).
- Android backup is off (`android.allowBackup: false`), so uninstalling removes everything the app stored (Task 21b, D8).

## 15. Open source and repository

- GitHub organisation `AYERIQ-AI-LABS`, repository `airtruth` (the owner created the organisation under this name; the URLs are baked into the app from the first store build, so they must not change after it). The owner's user account is `ayeriq`.
- Android package name and iOS bundle id: `in.ayeriq.airtruth` (my call, cannot change after the first Play upload).
- Worker hostname: the free `airtruth.<account>.workers.dev` for 1.0. Registering airtruth.in and pointing the worker and privacy policy at it is recommended before iOS release; the app reads the worker URL from config so moving it later is a one-line change plus an app update.
- Monorepo with `/app` (Expo) and `/worker` (Cloudflare), shared `/packages/aqi` for the AQI computation and advice content so the worker and the app use the same code.
- README covers: what it is, screenshots, how to run, how the data licence constrains forks, how to get an OAQ key for your own worker, and the attribution requirements.
- LICENSE (AGPL-3.0) and DATA-LICENSE.md (CC BY-NC-SA 4.0 explanation).
- CONTRIBUTING.md, issue templates (bug, wrong advice, translation), a code of conduct.
- Design doc and plans under `docs/superpowers/`.

## 16. Store listings

- Name: AirTruth. Subtitle: "India's air, honestly." (owner can change).
- Category: Weather on both stores.
- Free, no in-app purchases, no ads. Both listings credit OAQ, Rainmatter Foundation, Aurassure and the networks, and link to the repo.
- Screenshots: eight, Play's maximum, at 1080×1920 (Play rejects anything longer than 2:1): Now on a Severe day and on a Satisfactory one, Places, Map, Trend and About, alternating light and dark, plus Now (Severe) and Map in the other theme. A 1024×500 feature graphic. All in `docs/store/` (Task 22 step 3, D7–D10).
- Google Play first: production release 15 November. App Store when the Apple Developer account exists; the iOS build is produced by EAS from the same code and tested on TestFlight.
- Before submission: trademark search for "AirTruth" in classes 9 and 42 on ipindia.gov.in.
- Before building, not before submission: write to OAQ to tell them about the app, ask for an API key, and ask about rate limits and acceptable use for a public client where every install fetches the five station feeds on open. The data client is written so that switching from direct OAQ access to worker-proxied access is a configuration change, in case OAQ asks for that. The email is the first task in the plan.

## 17. Risks

- **Widgets.** Native code on both platforms; moved to 1.1. The iOS widget in particular needs a Mac or an iPhone on TestFlight to debug; the owner works on Windows, so iOS widget work waits for the Apple account and may be built with CI macOS runners plus an external contributor.
- **The date.** Three and a half weeks for 1.0 with one builder. The internal test track on Play opens in week one regardless of feature completeness, and the worker and alerts are the first things built after the Now screen because they take the longest to prove.
- **API changes.** OAQ is young; endpoints could change. All API access goes through one client module with runtime schema validation (zod) so a change fails loudly in one place.
- **Key exposure.** Mitigated by the worker. If OAQ later requires a key for the handshake, the keyless fallback stops working and alerts plus data depend on the worker being up.
- **Coverage disappointment.** Many users will see "no monitor nearby". The copy and the nearest-city offer have to make that feel honest rather than broken.
- **Advice accuracy.** Mitigated by sourcing, the disclaimer, and the "wrong advice" issue template.

## 18. Left to the builder

- Exact visual design beyond the mockups: spacing, type scale, icon set, light theme palette, app icon.
- Choice of clustering library, WidgetKit plugin, and chart scrubbing approach, decided against the Expo SDK current at build time.
- Worker storage layout and KV key scheme.
- Search ranking details.
- Test fixtures and the CI matrix.
- Order of implementation, in the plan.
