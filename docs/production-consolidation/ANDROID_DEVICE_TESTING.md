# Android device testing

**Status: not started on hardware.** Nothing below has been run on a physical Android device. An Android project exists (`android/`), and the compile-only APK workflow was run
on GitHub for this branch (see TEST_RESULTS.md). iOS is the launch platform; Android is secondary.

Use the APK from the Android workflow run (artifact), or a Play internal-testing build. Ideally test on a Pixel with
Android 15/16 and one older device (Android 12–13).

| # | Test | Exact steps | Expected result |
|---|---|---|---|
| 1 | Install and launch | Install the APK; open | Opening screen, then Welcome; no crash |
| 2 | Offline start | Airplane mode; open | The offline page and the offline Bible |
| 3 | Edge-to-edge (Android 15+) | Use both gesture and 3-button navigation | Header not under the status bar; tab bar not under the navigation bar (O-06) |
| 4 | Back button | With a sheet, dialog or menu open, press Back | Closes the top sheet, dialog or menu (O-07, fixed in code); with none open, goes back a page |
| 5 | Workout logging and rest timer | As iPhone tests 7–12 | Same results |
| 6 | Run with a foreground service | Fresh install; start a run; grant location when asked; lock 20 min. Repeat with location denied, then with notifications denied | The location prompt appears **before** any "Recording your run" notification (permission first). Then a "Recording your run" notification, fixes every 1–5 s, the service gone after Finish. Location denied: nothing starts and a message explains |
| 6a | Run journal after the app is killed | Start a run, lock 5 min, swipe the app away, reopen and open Run | The unfinished run is offered with the route up to the moment the app was killed (native journal in app storage) |
| 6b | Page recreated mid-run | During a run, Developer options → "Don't keep activities" on; switch to other apps for 2 minutes; return | The page comes back and the run continues with the 2 minutes recorded; the app doesn't close |
| 7 | Battery saver | Battery Saver on; 20-minute locked run | No gaps longer than 30 s |
| 7a | Run map in the app (added 2026-12-02, premium pass) | Start a run outdoors; watch the map for 2 minutes; drag it with two fingers, pinch to zoom, tap +, − and the third button; finish and open the saved run | A blue position dot and a gold line that grows; the map follows you until you move it, and the third button follows again; the saved run's map fits the whole route. If the interactive map can't be drawn, the plain drawing of the route is shown instead: **record which appears** (WebGL in the Android web view is not verified) |
| 7b | Moving time, auto-pause and signal states | Run 5 min, stand still 1 min, run 2 min, finish; repeat with Auto-pause on. Start one run indoors and walk out | Moving time about 7 min of the 8; "Auto-paused" about 5 s after stopping when the switch is on, "Recording" when you move. The signal badge reads "No GPS fix yet", "GPS weak", "GPS good", "GPS lost" in words |
| 7c | Climb (elevation) | Record a run with a known climb of 15 m or more, in the app and in Chrome | **Record what the phone reports**: "Climb (estimate)" appears only if altitude readings rated within 10 m covered most of the run. Chrome on Android often reports no vertical accuracy, in which case no figure is shown; that is expected |
| 8 | Health Connect | Steps and sleep → connect | Only 5 read permissions listed; the privacy-policy link opens and matches them (B-16) |
| 9 | Exact alarm | Set the sleep alarm 2 minutes ahead | Rings on time (SCHEDULE_EXACT_ALARM is declared by the notifications plugin; O-04 corrected). Snooze once: exactly one ring after the snooze time |
| 10 | Barcode scanner | Scan a product | Found and logged |
| 10b | What's in it, after a scan | On the amount step of a scanned product, scroll below Log food; type an amount, open "Ingredients and what each one is" and close it with the system Back button | The block lists what the product's data lists (or "No ingredient list from the source"); Back closes only the sheet, and the amount is still as typed |
| 11 | Google Play purchase (internal test track) | Buy monthly; upgrade to yearly | Pro granted; proration handled by Google |
| 12 | Restore after reinstall | Reinstall, sign in, Restore | Pro restored |
| 13 | No backups of app data | Settings → backup | App data excluded (by design) |
| 14 | Keyboard | Inputs at the bottom of the logger | Stay visible |
| 15 | Account deletion | Profile → delete | Deleted; told to cancel the Google Play subscription |
| 16 | SEC-23 FileProvider narrowed | On a real Android phone: Progress > photo > camera, and Nutrition > meal photo > Take photo (Meal photo needs a build with `meal_photo` switched on; it is off for members) | The camera opens and the photo attaches (no fallback to the file picker) |
| 15 | Exercise video in the app (added 2026-12-13) | Open an exercise that has a published YouTube or Vimeo video | No player inside the page; "Watch on YouTube" (or Vimeo) opens Chrome or the YouTube app on that video; Back returns to the exercise page |
| 16 | Store build not inspectable (added 2026-12-13) | Install the Play internal-testing build; connect by USB with USB debugging on; open chrome://inspect on the computer | The app's web view is **not** listed (the debug APK of the offline edition is, which is expected) |
| 17 | Run without the legacy bridge (engineering trial, added 2026-12-13) | Build with `useLegacyBridge` removed from `capacitor.config.ts`; start a run; lock 30 minutes; unlock and look at the run screen before it reloads; finish | Keep the legacy bridge unless **both** hold: the live screen catches up with no gap when unlocked, and the saved route has no gap longer than 30 s. If both hold, removing it is worth doing: the newer bridge only answers the app's own page |
