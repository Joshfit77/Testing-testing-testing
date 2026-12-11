# App Store screenshots: sizes, screens and the capture job (DRAFT)

**Status: draft for E-21a. The job is written and checked to compile and to skip by default; no capture has been run
for this document.** The founder chooses the final pictures and any captions; the professional checking E-21b confirms
they match the build.

## 1. Required sizes

The repository's own docs do not record Apple's screenshot sizes, so the sizes below come from Apple's published
specification as known when this was written. **Apple changes this list: check App Store Connect Help, "Screenshot
specifications", before uploading**, and if it moved, change only `STORE_SIZES` in `e2e/store-screenshots.spec.ts`.

| Display | Pixel size (portrait) | Required? | Captured by the job as |
|---|---|---|---|
| iPhone 6.9-inch | 1320 x 2868 (1290 x 2796 also accepted) | Yes, for an iPhone app (or the 6.5-inch set) | `iphone-6.9in` (440 x 956 at 3x) |
| iPhone 6.5-inch | 1284 x 2778 (1242 x 2688 also accepted) | Needed if no 6.9-inch set is given; supplying both is safe | `iphone-6.5in` (428 x 926 at 3x) |
| iPad 13-inch | 2064 x 2752 (2048 x 2732 also accepted) | **Only if the app supports iPad** | `ipad-13in` (1032 x 1376 at 2x), with `--ipad` |

Smaller iPhone sizes are scaled by App Store Connect from the largest set provided. Apple accepts 1 to 10 screenshots
per size; they must show the app in use.

**iPad decision (open):** the Xcode project targets iPhone and iPad (`TARGETED_DEVICE_FAMILY = "1,2"` in
`ios/App/App.xcodeproj/project.pbxproj`). While that stays, iPad screenshots are required and App Review may test on an
iPad. If the founder makes the app iPhone-only (dd-reports E-21a "iPad decision"), drop the iPad set.

## 2. What is captured

Sample data only: the demo account "Demo Athlete" created by `scripts/demo/seed-demo.ts` (made-up workouts, meals,
runs on sample routes, sleep and faith history). No real person's data, no real account.

Every screen is a feature a member has **at launch with AI off**. No AI Coach, Biblical AI, Meal photo,
nutrition-label reading or Friends screen is captured; the spec also refuses any picture whose visible text mentions
AI, and the script will not run while an AI flag is on in the local database.

| # | Screen | Address | Plan |
|---|---|---|---|
| 01 | Home | `/home` | Free and Pro |
| 02 | Train | `/train` | Free and Pro |
| 03 | Exercise demonstration | `/train/exercises/back-squat` | Free and Pro |
| 04 | Programs | `/train/programs` | Library is Pro (starter programs are Free) |
| 05 | Nutrition | `/nutrition` | Free and Pro |
| 06 | Run | `/run` | Live GPS recording and route maps are Pro |
| 07 | Sleep | `/progress/sleep` | Logging Free; insights Pro |
| 08 | Faith | `/faith` | Free |
| 09 | Bible reader | `/faith/bible/john/3` | Free |
| 10 | Badges | `/progress/badges` | Free |

The demo account is shown as a **Pro** member. If a picture shows a Pro-only feature, a caption or the listing should
not imply it is free (guideline 3.1.2 and 2.3.7: accurate metadata).

## 3. How to run it (on a computer with the demo)

Needs Node 22, Docker running, the local Supabase stack and Playwright's Chromium. Takes a few minutes; writes 20 PNG
files (30 with `--ipad`), estimated at a few tens of MB in all (an estimate, not measured).

```bash
npm run demo                                       # terminal 1: demo server on http://localhost:3000
bash scripts/ux/store-screenshots.sh --switch-ai-off   # terminal 2 (add --ipad for the iPad set)
```

- Output: `scripts/ux/out/store-screenshots/<size>/NN-name.png` plus `capture.json` (sizes, time, any problems).
  `scripts/ux/out/` is git-ignored: **never commit the pictures** (they are large and belong in App Store Connect).
- `--switch-ai-off` turns the `ai_coach`, `biblical_ai` and `meal_photo` flags off in the **local** database for the
  capture and restores their previous values when the script ends (also on failure). Without it the script only checks
  them and stops if one is on. The demo normally has AI on with simulated replies, so the flag is usually needed.
- The script refuses any server other than `localhost` / `127.0.0.1` and any database URL that is not local; it never
  touches a hosted database, a store account or an AI provider. It deletes `test-results/` contents afterwards so no
  traces or failure pictures are left behind, and stops if less than 500 MB of disk is free.
- Run the spec directly only if you know the flags are off:
  `E2E_STORE_SCREENSHOTS=1 E2E_DEMO=1 E2E_BASE_URL=http://localhost:3000 npx playwright test e2e/store-screenshots.spec.ts --project=mobile --workers=1 --trace=off`.
  Without `E2E_STORE_SCREENSHOTS=1` every test in the file is skipped, so it never runs in CI or in the normal
  browser suite.

## 4. Limits of these pictures (read before uploading)

- They are drawn by Chromium at the device's pixel size with the iOS app's user-agent token (`NarrowGateApp`), from the
  same web app the iOS shell loads. They are **not** taken on a simulator or a phone: there is no iOS status bar, and
  the safe-area insets around the notch and home indicator are zero, so headers sit slightly higher than on a device.
  For pictures identical to the device, take them on the iOS Simulator at the same sizes
  (`xcrun simctl io booted screenshot <file>.png`) with the same sample account, or on a phone.
- Native screens (permission prompts, the Apple purchase sheet, Apple Health's own sheet) are not in the browser and
  are not captured.
- Map tiles on the Run screen come from OpenFreeMap over the network; with no network the map is blank, so check
  picture 06.
- The demo-only bar ("Demo · sample data") is hidden because members never see it; nothing else is changed or edited.

## 5. Before uploading

1. Look at every picture: no error banners, no empty states that look broken, no text cut off, no "Demo" wording, no
   mention of AI.
2. Check `capture.json` for each size: `problems` must be empty and `written` must list all 10 screens.
3. If captions or device frames are added, keep them truthful: no ratings, results or claims the listing can't back
   (see `DESCRIPTION.md`), and label Pro-only features as Pro.
4. Order: the first pictures appear in search results. The job's order starts with Home, Train and the exercise
   demonstration; reorder in App Store Connect if the founder wants Faith among the first three.
5. Upload in App Store Connect (founder only; no store uploads from this repository).
