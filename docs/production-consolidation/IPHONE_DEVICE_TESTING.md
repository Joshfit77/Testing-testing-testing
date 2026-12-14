# iPhone device testing

**Status: not started.** Nothing in this app has been tested on a physical iPhone. Automated evidence so far:

- GitHub iOS checks (compile, archive contents, Simulator launch, WebKit tests);
- browser tests at phone sizes.

Mark a test passed **only** after doing it on a real device. Use a TestFlight build from this branch (see
`docs/TESTFLIGHT_FIRST_BUILD_GUIDE.md`). Ideally use two iPhones: one older (iOS 16/17, small screen) and one current.

**Record for each test:**

- date;
- device and iOS version;
- build number;
- pass / fail;
- a screenshot or screen recording on failure.

| # | Test | Exact steps | Expected result |
|---|---|---|---|
| 1 | Install and first launch | Install from TestFlight; open | Opening screen, then Welcome; no crash; no white screen over 5 s |
| 2 | Offline cold start | Airplane mode on; force-quit; open | "You're offline" page within a few seconds; "Read the Bible" opens a book; "Try again" works when back online |
| 3 | Sign-up and email link | Sign up; open the confirmation email on the phone | The email opens the site (in Safari until universal links are switched on: built and off, O-05); sign in back in the app succeeds |
| 4 | Password reset | Profile → sign out → "Forgot password" → email link → new password | Can sign in with the new password |
| 5 | Onboarding | Complete all questions | The plan summary appears; units are correct |
| 6 | Onboarding offline | At the last step, airplane mode on, tap "Build my plan" | A message about being offline; answers kept; works when back online (fix B-15) |
| 7 | Workout logging | Start today's workout; log 3 sets with weights and reps | Sets saved; the rest timer starts |
| 8 | Rest timer, locked | Start a 90 s rest; lock the phone | One notification with sound at about 90 s. Skip a rest and confirm no notification. Pause during rest and confirm no notification |
| 9 | First notification prompt | On a fresh install, start the first rest | iOS asks for notifications; deny it and the in-app timer still works |
| 10 | Workout survives backgrounding | Mid-workout, open about 10 other apps; return | Page may reload; the draft is restored with all sets |
| 11 | Network loss mid-workout | Log 2 sets, airplane mode, log 2 more, force-quit, relaunch online | All 4 sets present after sync |
| 12 | Finish workout | Finish | Summary and personal records shown; history shows it once |
| 13 | Exercise animations | Open 10 exercises from different categories | Animations play smoothly; no clipping; form cues readable |
| 14 | GPS run, screen locked (30 min) | Start a run outdoors; lock; walk or run 2 km; unlock; finish | Continuous route and distance within about 5% of a known route; blue location indicator while recording, gone after Finish |
| 15 | GPS run, app ended by iOS | Start a run, lock, 10 min; then end the app from the app switcher; relaunch and open Run | The unfinished run is offered; the route up to the moment the app was ended is there (the native journal writes every fix to the device). Note: after a force-quit iOS stops all location updates, so **nothing after that moment** can be recorded; that is a platform limit, not a defect |
| 15a | Run journal survives a web-content reset | During a locked run, open 10–15 heavy apps (forces iOS to drop the web content), wait 5 min, return | Page may reload; the run continues and the 5 minutes are in the route (native recorder keeps running; journal merged on recovery) |
| 15b | Notification tap during a run | During a run, tap a workout reminder or the alarm's "I'm up" | The app opens the target screen without a full reload; the run keeps recording (in-app navigation) |
| 15c | Location permission | Fresh install; start the first run; choose "Allow While Using"; then later "Allow Once" | Recording works while using; with "Allow Once" the app explains when it stops. Note which prompt iOS shows: the community GPS plugin asks for "Always" on iOS, which we can't change from our code |
| 16 | Guided interval cues | Start a guided run; lock | A vibration (and voice if on) at each phase change. Record whether cues play with the screen locked (iOS may hold back web audio; O-04 wording on the screen is honest about it) |
| 16a | Run map in the app (added 2026-12-02, premium pass) | Start a run outdoors; watch the map for 2 minutes; drag it with two fingers, pinch to zoom, tap +, − and the third button; finish and open the saved run | The map shows a blue position dot and a gold line that grows; it follows you until you move the map, and the third button follows again; the saved run's map fits the whole route with green start and red finish. If the phone can't draw the interactive map, the plain drawing of the route is shown instead: **record which of the two appears** (WebGL in the app's web view is not verified) |
| 16b | Map background, only in a build with `NEXT_PUBLIC_MAP_STYLE_URL` set | Open a saved run on Wi-Fi, then again in airplane mode | Online: a street map under the route with the provider's credit visible at the bottom. Offline: the route on a plain background with one line saying the street map couldn't load. Never a blank box |
| 16c | Moving time and auto-pause | Run 5 min, stand still 1 min at a crossing, run 2 min, finish. Repeat with Auto-pause switched on before starting | Both runs: moving time is about 7 min, total time about 8 min, and the average pace matches your running pace. With Auto-pause on: "Auto-paused" appears about 5 s after you stop (with a short vibration) and "Recording" returns when you move; the GPS indicator stays on |
| 16d | Signal states | Start a run indoors, walk outside, then through an underpass or between tall buildings | The signal badge reads, in words, "No GPS fix yet", then "GPS weak ±N m" or "GPS good ±N m", and "GPS lost" after about 15 s without a fix, returning to good afterwards. With location refused for the app: "Location is off" and an Open Settings button |
| 16e | Climb (elevation) | Record a run with a known climb (a hill or bridge, 15 m or more); also one on flat ground | **Record what the phone reports**: the run page shows "Climb (estimate)" only if the phone gave altitude readings rated within 10 m for most of the run. Compare with the known climb; flat ground should read 0 or show no figure. Nothing is shown rather than a guess |
| 17 | HealthKit steps | Steps → Connect Apple Health | One permission sheet listing **read** Steps only; steps appear |
| 18 | HealthKit sleep | Sleep → connect | A sheet listing Sleep, Heart Rate, HRV and Respiratory Rate, **read only**; nights appear; denying everything is handled calmly |
| 19 | Barcode scanner | Nutrition → scan a packaged food | Camera permission asked; the product is found and logged with the right amount |
| 19b | What's in it, after a scan | On the amount step of a scanned product, scroll below Log food. Type an amount, open "Ingredients and what each one is", close it. Then open it again, tap the product's page, and come back | The block lists the product's additives by class, added sugars, caffeine and allergens (or "No ingredient list from the source"). The sheet opens over the amount step and closing it leaves the amount as typed. Coming back from the product's page reopens the amount step with the same amount and meal. Nothing scrolls sideways |
| 20 | Barcode, camera denied | Deny the camera | A message pointing to Settings; no crash |
| 21 | Meal photo (only if AI is on **and** the `meal_photo` feature flag is on; it is off by default, see docs/premium-ux/MEAL-PHOTO-IP-REVIEW.md) | Photograph a meal | An estimate to confirm; never logged without confirming. With the flag off: no Meal photo tile on Nutrition |
| 22 | Progress photo | Progress → add a photo with the camera | Saved privately; shown in compare. Then airplane mode on just after tapping Save: "couldn't confirm" message, Save again online saves it once (no duplicate, image intact) |
| 23 | Body Scan (Pro) | Run a guided scan with the timer | A countdown vibration; photos saved; measurements recorded |
| 24 | Reminders | Turn on Faith and workout reminders; change the time zone ±8 h; reopen | Rescheduled to local times; none inside quiet hours |
| 25 | Sleep "alarm" | Set an alarm 2 minutes ahead with Silent on and Sleep Focus on | Note whether it is audible: it is a notification, not a system alarm, and the alarm screen says so (O-04). Test Snooze from the lock screen with the app closed |
| 25a | Alarm follow-up and snooze share one slot | Set an alarm 2 minutes ahead; don't answer; wait the snooze time | One follow-up ring; tap Snooze on it: exactly one ring after the snooze time (not two); tap "I'm up": no further ring that morning, and tomorrow's alarm still scheduled |
| 26 | Sign-out cleanup | With reminders and a running rest timer, sign out | No notifications arrive afterwards |
| 26b | Discarding removes the route; Continue keeps it | Start a run, end the app (test 15), reopen Run and tap Continue at once; finish and check the route includes the minutes while the app was ended. Then repeat and tap Discard | Continue: the full route, nothing missing. Discard: the run is not offered again after reopening the app |
| 26a | Sign-out removes recorded routes | Start a run, end the app (test 15), relaunch, sign out without reopening the run; sign in as another member | The other member is not offered the first member's run; the blue location indicator is gone |
| 27 | Bible offline | Open a chapter, airplane mode, open another | The bundled Bible reads offline |
| 28 | Prayer journal | Write an entry; force-quit mid-typing; reopen | The draft is kept; the saved entry is private |
| 29 | Purchase (sandbox) | Settings → App Store → sandbox account; Profile → Plans → buy monthly | Pro within about 10 s; the price shown is Apple's ($24.99 in the US) |
| 30 | Restore | Delete the app, reinstall, sign in, tap Restore purchases | Pro restored |
| 31 | No web checkout in the app | Look at every plan and billing screen | No Stripe or website payment buttons or links anywhere |
| 32 | Account deletion | Profile → delete account | Deleted; told that the App Store subscription must be cancelled in Settings |
| 33 | Keyboard | Type weights at the bottom of the logger and in coach chat (iPhone SE) | The field stays visible above the keyboard |
| 34 | Safe areas | iPhone with Dynamic Island; iPad if supported (portrait and landscape) | Nothing under the notch, home indicator or status bar |
| 35 | Notification tap, app closed | Tap a reminder notification | Opens the right screen, not Home |
| 36 | Long background | Leave the app 24 h, return, log a set | Works, or a clear sign-in prompt with the draft kept |
| 37 | Exercise video in the app (added 2026-12-13) | Open an exercise that has a published YouTube or Vimeo video. Then open the same exercise in Safari on the website | In the app: no player inside the page, a "Watch on YouTube" (or Vimeo) link instead; it opens Safari or the YouTube app on that video, and returning to the app shows the exercise page. On the website: the player is embedded as before |
| 38 | Faith reminders on the lock screen (added 2026-12-13) | Settings → Notifications → Show Previews: Always. Turn on a Faith reminder 2 minutes ahead; lock the phone. Then Profile → Notifications → Faith → turn on "Show what each Faith reminder is about" and repeat | First: the lock screen shows only "Your reminder / A reminder you set is ready. Tap to open."; tapping opens the right Faith screen. Second: the reminder's own title (for example "Bible reading") |
| 39 | Store build not inspectable (added 2026-12-13) | Connect the iPhone with the TestFlight build to a Mac; open Safari → Develop → the iPhone | The app's web view is **not** listed (a Debug build run from Xcode is listed, which is expected) |
| 40 | Location: which prompts iOS shows (added 2026-12-13) | Fresh install; start the first run; choose "Allow While Using App"; record 5 minutes with the screen locked; finish | Record whether iOS later offers "Change to Always Allow". Today it is expected (the location plugin asks for Always when a run records in the background); the route must be complete either way. If the run records fully with only "While Using", the planned change in `docs/RUN_TRACKING_PLAN.md` ("Asking only for While Using") can be made |
| 41 | Kept out of a computer backup (added 2026-12-14) | Sign in, leave a workout draft and a run in progress; back up the iPhone to a Mac or PC (encrypted); restore that backup onto a second iPhone | On the restored phone the member must sign in again and no draft or route from the first phone appears |
| 42 | IPv6-only network (added 2026-12-14) | Share a Mac's NAT64 network (System Settings → Sharing → Internet Sharing, "Create NAT64 Network") and join it from the iPhone; open, sign in, log a set | The app loads, signs in and saves the set exactly as on normal Wi-Fi |
| 43 | Cold start and speed (added 2026-12-14) | Force-quit; open on Wi-Fi, then on mobile data; time how long until Home can be used. Then switch tabs and log sets for 60 minutes | Write down the times. Tab switches and logging feel immediate; the page does not reload during the hour |
| 44 | Low Power Mode outside a run (added 2026-12-14) | Turn on Low Power Mode; open the app, play an exercise animation, start a rest timer | Everything works; record any animation that stops or any timer that drifts |
| 45 | Subscription changes (sandbox, added 2026-12-14) | With a sandbox or TestFlight test purchase: switch monthly to yearly, yearly to monthly, turn off auto-renew, let it expire, then Restore while signed in to a different account | Each change shows the right plan after the App Store confirms it; expiry returns the member to Free; Restore on another account does not give that account Pro silently |
| 46 | Interrupted purchase, Ask to Buy and local StoreKit (added 2026-12-14) | On a Mac with Xcode, run the shared App scheme (it uses `ios/App/NarrowGateFitness.storekit`) on a phone or Simulator, against a server with purchases set up for testing (with purchases off, no store prices show, as intended); buy and cancel each product; turn on Ask to Buy and a failed purchase in the StoreKit transaction manager; then an interrupted purchase with a sandbox tester | Both products show with their prices; cancel and failure leave the member on Free with a clear message; a local test purchase or Restore never unlocks Pro (the server cannot verify it) and the app reports this calmly |

## Where to record each test

Each numbered test above has at least one row, with exact steps, the expected result and the phone and iOS version it
needs, in the beginner device checklist (`docs/device-testing/BEGINNER_CHECKLIST.md`,
`docs/device-testing/beginner-checklist.xlsx`, `docs/device-testing/beginner-checklist.csv`). Record the result
against those rows in `docs/device-testing/device-test-results.csv`, including the `device_model` and `os_version`
columns. `tests/unit/device-checklist-coverage.test.ts` checks that every test here keeps its rows.

- Test 1: DT-QUIT-01.
- Test 2: DT-OFF-02, DT-BIBLE-01.
- Test 3: DT-LINK-01.
- Test 4: DT-LINK-02.
- Test 5: DT-ONB-01.
- Test 6: DT-ONB-02.
- Test 7: DT-WO-01.
- Test 8: DT-REST-03, DT-REST-09.
- Test 9: DT-REST-01, DT-REST-04.
- Test 10: DT-WO-02.
- Test 11: DT-OFF-01, DT-OFF-02, DT-OFF-03, DT-OFF-04.
- Test 12: DT-WO-01, DT-OFF-05.
- Test 13: DT-WO-03.
- Test 14: DT-GPS-03, DT-ROUTE-02.
- Test 15: DT-QUIT-07.
- Test 15a: DT-GPS-14.
- Test 15b: DT-GPS-15.
- Test 15c: DT-GPS-01, DT-GPS-07.
- Test 16: DT-GPS-16.
- Test 16a: DT-MAP-01.
- Test 16b: DT-MAP-02.
- Test 16c: DT-GPS-17.
- Test 16d: DT-GPS-02, DT-ROUTE-06.
- Test 16e: DT-GPS-18.
- Test 17: DT-HEALTH-01.
- Test 18: DT-HEALTH-05, DT-HEALTH-06.
- Test 19: DT-SCAN-01, DT-SCAN-03.
- Test 19b: DT-SCAN-11.
- Test 20: DT-SCAN-08.
- Test 21: DT-CAM-07.
- Test 22: DT-PHOTO-01, DT-PHOTO-07.
- Test 23: DT-CAM-01.
- Test 24: DT-REM-01, DT-REM-02.
- Test 25: DT-ALARM-01.
- Test 25a: DT-ALARM-02.
- Test 26: DT-REST-11, DT-SWITCH-04.
- Test 26b: DT-QUIT-07, DT-DISC-05.
- Test 26a: DT-SWITCH-01, DT-SWITCH-02.
- Test 27: DT-BIBLE-01.
- Test 28: DT-FAITH-01.
- Test 29: DT-IAP-02.
- Test 30: DT-IAP-08.
- Test 31: DT-IAP-01, DT-IAP-13.
- Test 32: DT-DEL-03.
- Test 33: DT-KEY-01.
- Test 34: DT-SAFE-01.
- Test 35: DT-REM-01.
- Test 36: DT-OFF-07, DT-SESS-02.
- Test 37: DT-WO-04.
- Test 38: DT-REM-03.
- Test 39: DT-REL-01.
- Test 40: DT-GPS-01.
- Test 41: DT-BACKUP-01, DT-BACKUP-02.
- Test 42: DT-NET-01.
- Test 43: DT-PERF-01, DT-PERF-02, DT-PERF-03.
- Test 44: DT-LPM-01.
- Test 45: DT-IAP-05, DT-IAP-15, DT-IAP-06, DT-IAP-07, DT-IAP-10.
- Test 46: DT-IAP-16, DT-IAP-17, DT-IAP-18.

## Accessibility: VoiceOver and larger text

Twelve iPhone rows for VoiceOver and larger text (DT-A11Y-01 to DT-A11Y-12, added 11 December 2026) are in the
beginner device checklist, `docs/device-testing/BEGINNER_CHECKLIST.md`, section "Accessibility: VoiceOver and larger
text", and in `docs/device-testing/beginner-checklist.xlsx` and `device-test-results.csv`. None has been run on a phone
yet. The automated accessibility checks (axe, text at 200%, reflow at 320 px, keyboard focus) are described in
`docs/ACCESSIBILITY_CHECKS.md`; they cannot judge what VoiceOver actually says.
