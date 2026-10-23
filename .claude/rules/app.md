---
paths:
  - 'app/**'
---

# app rules

- **Never guard code with `Platform.OS === 'android'` unless the iOS path ships in the same change.** 1.0 is Android-only, but iOS must still build.
- **Put every user-visible string in `app/src/i18n/en.json`.** Translations are planned, and inline strings get missed.
- **Name every AQI band in text next to its colour.** Colour alone fails colour-blind users and screen readers.
- **Show `computeAqi` results honestly.** For `null`, show "No reading", never 0 or Good. For `capped`, show "500+". For `complete: false`, label the result as partial. Say on screen that the value is the latest 15-minute reading, not CPCB's 24-hour average (spec §9).
- **Put map engines behind the `MapProvider` abstraction.** Google Maps runs when a key is present and MapLibre is the fallback. Both render the same features, colours and stale opacity. Screens never check which engine is active.
- **Do not edit `app/android/` or `app/ios/`.** Prebuild generates them and they are gitignored.
