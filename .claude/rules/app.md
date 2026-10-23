---
paths:
  - 'app/**'
---

# app rules

- **Never guard code with `Platform.OS === 'android'` unless the iOS path ships in the same change.** 1.0 is Android-only, but iOS must still build.
- **Put every user-visible string in `app/src/i18n/en.json`.** Translations are planned, and inline strings get missed.
- **Name every AQI band in text next to its colour.** Colour alone fails colour-blind users and screen readers.
- **Show `computeAqi` results honestly.** For `null`, show "No reading", never 0 or Good. For `capped`, show "500+". For `complete: false`, label the result as partial. The About screen and the explainer say that the value comes from the latest 15-minute reading, not CPCB's 24-hour average (spec §9).
- **Choose the map engine only through `resolveEngine` in `MapProvider`.** It respects the user's setting and falls back to MapLibre when Google is unavailable (plan Tasks 16 and 16b). Both engines render the same features, colours and stale opacity. Outside the map tab and the Settings engine row, no code branches on the engine.
- **Test with Jest (`jest-expo`) and React Native Testing Library, not Vitest** (plan Tech Stack). Vitest is only for `packages/aqi` and `worker/`.
- **Do not edit `app/android/` or `app/ios/`.** Prebuild generates them and they are gitignored.
