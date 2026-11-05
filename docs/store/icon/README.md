# App icon

The AirTruth mark (plan Task 22, Step 1): a white A crossed by a bar in the six AQI band colours (`BANDS` in `packages/aqi/src/breakpoints.ts`), on the gradient from `#1e90ff` to `#00b050`. Every file is drawn in a 1024 box.

| Master                        | Exported to                                                          | Size                                        |
| ----------------------------- | -------------------------------------------------------------------- | ------------------------------------------- |
| `icon.svg`                    | `app/assets/icon.png`, `app/assets/favicon.png`, `play-icon-512.png` | 1024, 48, 512 (opaque)                      |
| `android-icon-background.svg` | `app/assets/android-icon-background.png`                             | 1024 (opaque)                               |
| `android-icon-foreground.svg` | `app/assets/android-icon-foreground.png`                             | 1024, mark in the 66 dp safe zone           |
| `android-icon-monochrome.svg` | `app/assets/android-icon-monochrome.png`                             | 1024, white on transparent                  |
| `notification-icon.svg`       | `app/assets/notification-icon.png`                                   | 96, white on transparent                    |
| `splash-icon.svg`             | `app/assets/splash-icon.png`                                         | 1024, a disc inside Android 12's round mask |

`play-icon-512.png` is the Google Play store icon. Play rounds its corners itself.

To re-export, render each master with any SVG renderer at the listed size. `icon.png`, `favicon.png` and the background must have no alpha channel, because the App Store rejects an icon with alpha. `app/__tests__/appConfig.test.ts` checks the sizes and the alpha channels. If the mark changes, change `app/src/onboarding/Logo.tsx` too, which draws the same geometry.

## Feature graphic

`docs/store/feature-graphic.svg` is the master of Play's 1024×500 feature graphic, `docs/store/feature-graphic.png` (Task 22 step 3, D10): the icon's gradient and mark, then "AirTruth" and "India's air, honestly." in white, nothing within 64 px of the edges. Its text is live, so render it on a machine with Segoe UI (Windows) or Roboto, and flatten it to RGB: Play rejects a feature graphic with alpha. `scripts/store-assets.test.mjs` checks the size and the alpha channel.
