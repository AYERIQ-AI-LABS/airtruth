# Store screenshots

The eight phone screenshots uploaded to Google Play, in listing order (Task 22 step 3, D7–D9). They are real readings, captured from the preview build (staging worker, live OAQ data) on an emulator, never mocked.

| File                          | Screen                             | Theme |
| ----------------------------- | ---------------------------------- | ----- |
| `1-now-severe-light.png`      | Now, a city in Severe              | Light |
| `2-now-satisfactory-dark.png` | Now, a city in Satisfactory        | Dark  |
| `3-places-light.png`          | Places with both cities            | Light |
| `4-map-dark.png`              | Map around the Severe city         | Dark  |
| `5-trend-light.png`           | Trend for the Severe city          | Light |
| `6-about-dark.png`            | About, with "Your privacy" in view | Dark  |
| `7-now-severe-dark.png`       | Now, the Severe city               | Dark  |
| `8-map-light.png`             | Map around the Severe city         | Light |

Play accepts 2 to 8 phone screenshots, rejects any with alpha or with a long side more than twice the short side, and needs 9:16 at 1080 px or more for promoted placements. So every file is 1080×1920 RGB. `scripts/store-assets.test.mjs` checks the names, sizes and alpha channel.

## Captures

| Date                                                     | Build                                                 | Severe city                                                    | Satisfactory city                   |
| -------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------- |
| 5 November 2026, 12:55–13:10 IST                         | preview, manual `smoke` run on PR B (run 41980263427) | Delhi, Very Poor (AQI 375; Severe at 423 when picked at 11:30) | Hyderabad, Satisfactory (AQI 55–62) |
| 16 December 2026, 11:30–11:37 IST (files 4, 5 and 8)     | preview, manual `smoke` run 49725227836               | Delhi, Very Poor (AQI 318; no large city was Severe)           | not shown                           |
| 17 December 2026, 9:17–9:31 IST (files 1, 2, 3, 6 and 7) | the same build                                        | Ayodhya, Severe (AQI 432, 14 monitors)                         | Hyderabad, Satisfactory (AQI 62–68) |

The files come from the two December captures (owner, 17 December): Delhi's map and trend show more monitors and a clearer day than Ayodhya's. The AQI values are the city averages from the staging feed when the cities were picked, computed with `@airtruth/aqi`; the screenshots show whatever the feed said a few minutes later. If no city is Severe on the day, use a Very Poor one, keep the file name and record the band here.

## How to capture

1. **Emulator** (once): an AVD `airtruth-shots` at 1080×1920, 420 dpi, API 34 Google APIs x86_64, under `D:\Android\avd`:

   ```powershell
   'no' | D:\Android\cmdline-tools\latest\bin\avdmanager.bat create avd -n airtruth-shots -k 'system-images;android-34;google_apis;x86_64' -d pixel_2
   # then in D:\Android\avd\airtruth-shots.avd\config.ini:
   #   hw.lcd.width=1080  hw.lcd.height=1920  hw.lcd.density=420  skin.name=1080x1920  skin.path=_no_skin
   D:\Android\emulator\emulator.exe -avd airtruth-shots -no-window -no-audio -no-boot-anim -no-snapshot -gpu host
   ```

   Use `-gpu host`: with SwiftShader (`swiftshader_indirect`) the Map tab draws no map. If the app says "Could not load air quality data", check `adb shell ping -c 1 8.8.8.8`; an emulator left running can lose its network, and only a restart (`adb emu kill`, then boot again) brings it back.

2. **Preview APK**: start the `smoke` workflow by hand on the branch (`gh workflow run smoke.yml --ref <branch>`). A manual run builds the preview APK on Linux, as the nightly run does, and keeps it as the `preview-apk` artifact for three days: `gh run download <run id> -n preview-apk`. Install it with `adb install airtruth.apk`, after `adb uninstall in.ayeriq.airtruth` if an EAS-signed build is on the emulator: Android refuses an update signed with another key, and the old app then stays in place unnoticed. Do not build it on Windows: React Native's native build loops in CMake ("build.ninja still dirty") over pnpm's linked folders, and a deep worktree path breaks it first.

3. **Status bar** in demo mode, so every shot shows a full battery and full Wi-Fi and no notifications. Set the clock to the real time just before each run (`hhmm` below, in IST), so it agrees with the app's "Checked at" line:

   ```bash
   adb shell settings put global hide_error_dialogs 1
   adb shell settings put global sysui_demo_allowed 1
   adb shell am broadcast -a com.android.systemui.demo -e command enter
   adb shell am broadcast -a com.android.systemui.demo -e command clock -e hhmm <HHMM now>
   adb shell am broadcast -a com.android.systemui.demo -e command battery -e level 100 -e plugged false
   adb shell am broadcast -a com.android.systemui.demo -e command network -e fully true -e wifi show -e level 4 -e mobile hide
   adb shell am broadcast -a com.android.systemui.demo -e command notifications -e visible false
   ```

   Without `-e fully true` the Wi-Fi icon carries a "no internet" mark.

4. **Location**: the flow allows location, so Now shows no "Location is off" card. Switch it on and put the emulator in the severe city (longitude first; this is Ayodhya):

   ```bash
   adb shell cmd location set-location-enabled true
   adb emu geo fix 82.1998 26.7956
   ```

5. **Run the flow** once per theme, writing to a folder outside the repository:

   ```bash
   maestro test -e SEVERE_CITY=Delhi -e CLEAN_CITY=Hyderabad -e THEME=Light --test-output-dir <folder> .maestro/screenshots.yaml
   maestro test -e SEVERE_CITY=Delhi -e CLEAN_CITY=Hyderabad -e THEME=Dark  --test-output-dir <folder> .maestro/screenshots.yaml
   ```

   Each run writes `now-severe`, `now-satisfactory`, `places`, `map`, `trend` and `about`, suffixed with the theme.

6. **Pick and flatten** the eight files above, renamed to their listing names, and save them as RGB PNGs (no alpha). Emulator screenshots carry an alpha channel; `sharp(file).removeAlpha().png()` drops it.
