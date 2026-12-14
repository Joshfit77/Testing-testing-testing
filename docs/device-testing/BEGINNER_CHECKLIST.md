# Physical-device test checklist (beginner edition)

All 188 physical-device tests, written for someone who has never tested an app before. Built on 11 December 2026 from `DEVICE_TEST_SCRIPT.md`, which stays the source of truth for those cases; the 38 rows added on 14 December 2026 are described in the last section. The IDs and titles match `device-test-results.csv` exactly.

**Status: none of the 188 tests has been run on a real phone yet.** Nothing here is evidence that the app works on a device.

Files in this folder:

- `beginner-checklist.xlsx`: the same tests as a spreadsheet, with a Result drop-down, a Failure log sheet and a Summary sheet that counts results and shows whether each gate is met. **Record your results there.**
- `beginner-checklist.csv`: the same data as plain text.
- `INSTALL_ON_YOUR_IPHONE.md`: how to get the app onto your own iPhone.
- `PAYMENTS_SANDBOX_VS_PRODUCTION.md`: purchase testing with no real money, and what is left for after launch.

## Totals

| Priority | Tests | What it means |
|---|---|---|
| Critical | 96 | A failure could lose or corrupt member data, take or withhold money wrongly, expose private data, crash a core flow, or commonly cause App Review rejection. **All must pass before external TestFlight or App Store submission.** |
| High | 55 | A core feature does not work, but no data, money or privacy is lost. Fix before launch. |
| Medium | 35 | A secondary feature or an edge case. Fix before launch if practical, or record it as a known issue. |
| Low | 2 | Cosmetic. Can wait until after launch. |

- iPhone tests: 174. Android tests: 14. The Android tests need Android phones; mark them Blocked if you have none.
- Tests that involve a purchase: 18. All of them are **sandbox, TestFlight or Xcode test purchases, with no real money**. No test in this checklist makes a real-money purchase.
- Estimated time if everything goes smoothly: about 51 hours 0 minutes of hands-on testing. This is an estimate from the agents that wrote the rows, not a measurement, and it leaves out waiting for sandbox renewals and the time to set up a deployment.

Why so many are Critical: most of these tests cover workout and GPS data that must never be lost, permissions App Review checks, and payments. The priority is the **impact if the test fails**, not how likely it is to fail.

Priority changes made in review:

- DT-IAP-12: priority high → critical. The source expects that "access continues during the grace period" (lines 2278-2289). If a paying member loses Pro during that time, the app is failing to grant a paid purchase. The rubric marks that critical.
- DT-IAP-11: priority high → critical. The source's S1 list includes "wrong money or entitlement handling" (severity table, lines 140-145). Keeping Pro after a refund is the mirror image of DT-IAP-03, which is already critical, so the two should match.
- DT-IAP-14: payment_mode none → sandbox_only. The preparation says "A has an active App Store subscription" (lines 2306-2317). That needs a sandbox purchase first, the same as DT-IAP-07 to 10, which are already sandbox_only.

## How to record a result

1. Do the steps exactly as written.
2. Compare what you see with **Expected result**.
3. In `beginner-checklist.xlsx`, choose **Pass**, **Fail** or **Blocked** (you could not run it, for example no second phone) in the Result column. Write what you actually saw in Actual result.
4. For every Fail, add a line on the **Failure log** sheet: the build number, your iPhone model and iOS version, what you did, what you expected, what happened, the screenshot file names, and whether it happens every time.
5. Keep screenshots in a private folder, named the way the Evidence line asks. Never put passwords, card numbers or real members' data in the workbook or the repository.

Severity for the Failure log: **S1** money, data or privacy; **S2** a feature is broken; **S3** cosmetic.

## Suggested order

1. All **Critical** tests, area by area (the spreadsheet is already sorted this way).
2. **High**, then **Medium**, then **Low**.
3. Payment tests (DT-IAP) only after the owner has set up the sandbox. See the payments guide. On the first TestFlight build payments are switched off, so DT-IAP-02 to 16 will be **Blocked** there (DT-IAP-17 and 18 need only a Mac with Xcode); that is expected.

## Index

| ID | Priority | Test | Payment | Minutes |
|---|---|---|---|---|
| [DT-REST-01](#dt-rest-01) | High | First rest asks for notification permission; rest ends with the app open | No payment | 10 |
| [DT-REST-02](#dt-rest-02) | High | Rest ends with the app in the background | No payment | 5 |
| [DT-REST-03](#dt-rest-03) | High | Rest ends with the screen locked | No payment | 5 |
| [DT-REST-04](#dt-rest-04) | Critical | Notification permission denied | No payment | 10 |
| [DT-REST-05](#dt-rest-05) | Medium | Permission re-enabled in Settings | No payment | 8 |
| [DT-REST-06](#dt-rest-06) | Medium | Ring/Silent switch on silent | No payment | 8 |
| [DT-REST-07](#dt-rest-07) | Medium | Do Not Disturb or another Focus | No payment | 8 |
| [DT-REST-08](#dt-rest-08) | Critical | Rest ends while the app is closed | No payment | 8 |
| [DT-REST-09](#dt-rest-09) | High | Adjust, skip, pause and resume a running rest | No payment | 15 |
| [DT-REST-10](#dt-rest-10) | Medium | Rest timer alerts off, Vibrate only, and saved setting | No payment | 12 |
| [DT-REST-11](#dt-rest-11) | Critical | Finish, discard or sign out while a rest is running | No payment | 10 |
| [DT-GPS-01](#dt-gps-01) | Critical | First Start: which location prompts iOS shows | No payment | 15 |
| [DT-GPS-02](#dt-gps-02) | High | First fix, recording state and GPS details | No payment | 8 |
| [DT-GPS-03](#dt-gps-03) | High | Screen locked for 10 minutes (While Using) | No payment | 20 |
| [DT-GPS-04](#dt-gps-04) | High | App in the background and switching apps | No payment | 15 |
| [DT-GPS-05](#dt-gps-05) | High | Incoming phone call during a recording | No payment | 10 |
| [DT-GPS-06](#dt-gps-06) | High | Locked screen with "Always" permission | No payment | 20 |
| [DT-GPS-07](#dt-gps-07) | Critical | "Allow Once" | No payment | 15 |
| [DT-GPS-08](#dt-gps-08) | Critical | Location refused, then allowed from Settings | No payment | 12 |
| [DT-GPS-09](#dt-gps-09) | Medium | Approximate location (Precise Location off) | No payment | 8 |
| [DT-GPS-10](#dt-gps-10) | High | Low Power Mode, 20 minutes locked | No payment | 30 |
| [DT-GPS-11](#dt-gps-11) | Critical | One hour locked: battery and survival | No payment | 75 |
| [DT-GPS-12](#dt-gps-12) | High | Pause and resume | No payment | 15 |
| [DT-GPS-13](#dt-gps-13) | Critical | Finish, save and delete a run | No payment | 20 |
| [DT-ROUTE-01](#dt-route-01) | High | Running track, 4 laps in lane 1, screen on | No payment | 25 |
| [DT-ROUTE-02](#dt-route-02) | High | Running track, screen locked the whole time | No payment | 25 |
| [DT-ROUTE-03](#dt-route-03) | High | Measured road route, about 5 km | No payment | 50 |
| [DT-ROUTE-04](#dt-route-04) | High | City walk among tall buildings, with a 2-minute stop | No payment | 35 |
| [DT-ROUTE-05](#dt-route-05) | High | Standing still for 10 minutes | No payment | 15 |
| [DT-ROUTE-06](#dt-route-06) | Medium | Tunnel or underpass | No payment | 25 |
| [DT-ROUTE-07](#dt-route-07) | Medium | Under tree cover | No payment | 20 |
| [DT-SCAN-01](#dt-scan-01) | Critical | First scan: camera prompt and a known product | No payment | 10 |
| [DT-SCAN-02](#dt-scan-02) | High | Several known products and barcode formats | No payment | 10 |
| [DT-SCAN-03](#dt-scan-03) | Critical | Scan into the food diary and log it | No payment | 5 |
| [DT-SCAN-04](#dt-scan-04) | High | Unknown product | No payment | 5 |
| [DT-SCAN-05](#dt-scan-05) | Medium | Damaged, curved and badly lit barcodes | No payment | 25 |
| [DT-SCAN-06](#dt-scan-06) | Low | A code that isn't a food barcode | No payment | 3 |
| [DT-SCAN-07](#dt-scan-07) | Medium | Cancel the scanner | No payment | 3 |
| [DT-SCAN-08](#dt-scan-08) | Critical | Camera refused, then allowed | No payment | 10 |
| [DT-SCAN-09](#dt-scan-09) | Medium | Scanning with no network | No payment | 8 |
| [DT-SCAN-10](#dt-scan-10) | Medium | Typing the barcode when a scan fails | No payment | 5 |
| [DT-CAM-01](#dt-cam-01) | Critical | First camera use through Body Scan | No payment | 15 |
| [DT-CAM-02](#dt-cam-02) | Critical | First camera use through a progress photo | No payment | 10 |
| [DT-CAM-03](#dt-cam-03) | Medium | One permission for every camera feature | No payment | 10 |
| [DT-CAM-04](#dt-cam-04) | Critical | Camera refused: every feature | No payment | 15 |
| [DT-CAM-05](#dt-cam-05) | High | Camera allowed again in Settings | No payment | 10 |
| [DT-CAM-06](#dt-cam-06) | Critical | Photo library: no permission prompt, no "limited" access | No payment | 10 |
| [DT-HEALTH-01](#dt-health-01) | High | Steps: first sync and the Health sheet | No payment | 5 |
| [DT-HEALTH-02](#dt-health-02) | High | Steps match the Health app | No payment | 20 |
| [DT-HEALTH-03](#dt-health-03) | High | A hand entry, then a sync | No payment | 5 |
| [DT-HEALTH-04](#dt-health-04) | Critical | Steps access turned off | No payment | 5 |
| [DT-HEALTH-05](#dt-health-05) | Critical | Sleep: consent and when the Health sheet appears | No payment | 5 |
| [DT-HEALTH-06](#dt-health-06) | Critical | Sleep allowed, measurements refused | No payment | 5 |
| [DT-HEALTH-07](#dt-health-07) | High | All four allowed: the nights match the Health app | No payment | 20 |
| [DT-HEALTH-08](#dt-health-08) | Critical | Syncing again adds no duplicates | No payment | 5 |
| [DT-HEALTH-09](#dt-health-09) | Critical | A night entered by hand that overlaps an imported one | No payment | 10 |
| [DT-HEALTH-10](#dt-health-10) | High | Overnight: no background sync; sync on opening | No payment | 15 |
| [DT-HEALTH-11](#dt-health-11) | Critical | Health access revoked | No payment | 5 |
| [DT-HEALTH-12](#dt-health-12) | Critical | Disconnect, remove imported nights, and nothing written to Health | No payment | 15 |
| [DT-PHOTO-01](#dt-photo-01) | Critical | Take a photo with the camera and save it | No payment | 5 |
| [DT-PHOTO-02](#dt-photo-02) | Medium | Retake before saving; close without saving | No payment | 5 |
| [DT-PHOTO-03](#dt-photo-03) | High | From the photo library (HEIC and PNG) | No payment | 5 |
| [DT-PHOTO-04](#dt-photo-04) | Critical | The stored copy is resized and has no location | No payment | 20 |
| [DT-PHOTO-05](#dt-photo-05) | Critical | Only the owner sees the photos | No payment | 25 |
| [DT-PHOTO-06](#dt-photo-06) | Critical | Delete a photo | No payment | 10 |
| [DT-PHOTO-07](#dt-photo-07) | Critical | Saving with no network | No payment | 5 |
| [DT-PHOTO-08](#dt-photo-08) | Critical | Comparison on Pro, locked on Free | No payment | 10 |
| [DT-OFF-01](#dt-off-01) | Critical | Log sets with no network | No payment | 10 |
| [DT-OFF-02](#dt-off-02) | Critical | Force-quit with no network and reopen with no network | No payment | 3 |
| [DT-OFF-03](#dt-off-03) | Critical | Reconnect and resume | No payment | 5 |
| [DT-OFF-04](#dt-off-04) | Critical | The offline sets reached the account | No payment | 5 |
| [DT-OFF-05](#dt-off-05) | Critical | Finish offline, then online: saved exactly once | No payment | 5 |
| [DT-OFF-06](#dt-off-06) | Critical | Wi-Fi with no internet behind it | No payment | 15 |
| [DT-OFF-07](#dt-off-07) | Critical | A workout left for 6 hours or more | No payment | 10 |
| [DT-OFF-08](#dt-off-08) | Critical | A finished run whose save failed offline | No payment | 15 |
| [DT-DISC-01](#dt-disc-01) | Critical | Discard a synced workout while offline, then reconnect | No payment | 10 |
| [DT-DISC-02](#dt-disc-02) | Critical | Another device before and after the phone reconnects | No payment | 10 |
| [DT-DISC-03](#dt-disc-03) | Critical | "Discard & start new" while offline | No payment | 15 |
| [DT-DISC-04](#dt-disc-04) | Critical | Discard offline, force-quit, reconnect later | No payment | 15 |
| [DT-DISC-05](#dt-disc-05) | High | Discard a GPS recording while offline | No payment | 15 |
| [DT-QUIT-01](#dt-quit-01) | Critical | First launch after installing | No payment | 5 |
| [DT-QUIT-02](#dt-quit-02) | Critical | Signed in: relaunch, tabs and returning from the background | No payment | 10 |
| [DT-QUIT-03](#dt-quit-03) | Medium | Signed out on a phone that was signed in before | No payment | 5 |
| [DT-QUIT-04](#dt-quit-04) | Medium | Onboarding not finished | No payment | 15 |
| [DT-QUIT-05](#dt-quit-05) | High | Interrupting the opening | No payment | 10 |
| [DT-QUIT-06](#dt-quit-06) | Critical | Force-quit in the middle of a workout | No payment | 8 |
| [DT-QUIT-07](#dt-quit-07) | Critical | Force-quit in the middle of a run | No payment | 15 |
| [DT-QUIT-08](#dt-quit-08) | Medium | Relaunch with Reduce Motion on | No payment | 5 |
| [DT-SESS-01](#dt-sess-01) | High | Relaunch keeps the session | No payment | 3 |
| [DT-SESS-02](#dt-sess-02) | High | Days later, after restarting the phone | No payment | 5 |
| [DT-SESS-03](#dt-sess-03) | Critical | Offline for longer than the access token | No payment | 80 |
| [DT-SESS-04](#dt-sess-04) | Critical | Password changed on another device | No payment | 20 |
| [DT-SESS-05](#dt-sess-05) | Critical | Sign out, then relaunch | No payment | 5 |
| [DT-SESS-06](#dt-sess-06) | Medium | Reinstall | No payment | 10 |
| [DT-SWITCH-01](#dt-switch-01) | Critical | A signs out with unsaved data and activities in progress | No payment | 15 |
| [DT-SWITCH-02](#dt-switch-02) | Critical | B signs in straight away: nothing of A's is visible | No payment | 15 |
| [DT-SWITCH-03](#dt-switch-03) | Critical | The same check after a relaunch | No payment | 10 |
| [DT-SWITCH-04](#dt-switch-04) | Critical | Reminders and notifications that belong to the phone, not the account | No payment | 20 |
| [DT-SWITCH-05](#dt-switch-05) | Critical | A signs back in | No payment | 10 |
| [DT-SWITCH-06](#dt-switch-06) | Critical | The App Store purchase identity follows the account | Sandbox only (no real money) | 10 |
| [DT-IAP-01](#dt-iap-01) | Critical | The Plans & billing screen | No payment | 10 |
| [DT-IAP-02](#dt-iap-02) | Critical | Buy Pro All Access monthly | Sandbox only (no real money) | 15 |
| [DT-IAP-03](#dt-iap-03) | Critical | A sandbox purchase that isn't counted | Sandbox only (no real money) | 15 |
| [DT-IAP-04](#dt-iap-04) | High | Cancel the purchase sheet | Sandbox only (no real money) | 5 |
| [DT-IAP-05](#dt-iap-05) | Critical | Switch from monthly to yearly | Sandbox only (no real money) | 25 |
| [DT-IAP-06](#dt-iap-06) | Critical | Turn off auto-renew; Manage subscription | Sandbox only (no real money) | 15 |
| [DT-IAP-07](#dt-iap-07) | Critical | The subscription expires | Sandbox only (no real money) | 30 |
| [DT-IAP-08](#dt-iap-08) | Critical | Restore after reinstalling | Sandbox only (no real money) | 20 |
| [DT-IAP-09](#dt-iap-09) | Critical | Restore on another iPhone | Sandbox only (no real money) | 20 |
| [DT-IAP-10](#dt-iap-10) | Critical | Restore while signed in to a different Narrow Gate account | Sandbox only (no real money) | 20 |
| [DT-IAP-11](#dt-iap-11) | Critical | Refund (if it can be tested) | Sandbox only (no real money) | 20 |
| [DT-IAP-12](#dt-iap-12) | Critical | Billing problem (if it can be tested) | Sandbox only (no real money) | 30 |
| [DT-IAP-13](#dt-iap-13) | Critical | A website (Stripe) subscriber in the iPhone app | No payment | 10 |
| [DT-IAP-14](#dt-iap-14) | Critical | An App Store subscriber on the website | Sandbox only (no real money) | 10 |
| [DT-IAP-15](#dt-iap-15) | Critical | Buy yearly, then switch to monthly | Sandbox only (no real money) | 30 |
| [DT-IAP-16](#dt-iap-16) | High | Interrupted purchase in the sandbox | Sandbox only (no real money) | 20 |
| [DT-IAP-17](#dt-iap-17) | High | Local StoreKit test from Xcode: both products, prices, buy and cancel | Sandbox only (no real money) | 30 |
| [DT-IAP-18](#dt-iap-18) | High | Local StoreKit test: Ask to Buy, a failed purchase and Restore | Sandbox only (no real money) | 30 |
| [DT-EXP-01](#dt-exp-01) | High | Download my data in the app | No payment | 15 |
| [DT-EXP-02](#dt-exp-02) | Critical | What the file contains | No payment | 25 |
| [DT-EXP-03](#dt-exp-03) | Critical | Deleted items are not exported | No payment | 20 |
| [DT-EXP-04](#dt-exp-04) | Medium | More than 3 exports in an hour | No payment | 15 |
| [DT-EXP-05](#dt-exp-05) | Medium | Export with no network | No payment | 10 |
| [DT-DEL-01](#dt-del-01) | Critical | Mistakes are refused | No payment | 15 |
| [DT-DEL-02](#dt-del-02) | Critical | Deleting a Free account | No payment | 30 |
| [DT-DEL-03](#dt-del-03) | Critical | An App Store subscriber: the warning, and the subscription keeps running | Sandbox only (no real money) | 25 |
| [DT-DEL-04](#dt-del-04) | Critical | A website (Stripe test) subscriber | No payment | 20 |
| [DT-DEL-05](#dt-del-05) | Critical | The same phone afterwards | No payment | 20 |
| [DT-AHC-01](#dt-ahc-01) | High | Health Connect not installed | No payment | 10 |
| [DT-AHC-02](#dt-ahc-02) | Medium | Health Connect installed but out of date | No payment | 20 |
| [DT-AHC-03](#dt-ahc-03) | High | First steps sync: the permission screen | No payment | 10 |
| [DT-AHC-04](#dt-ahc-04) | Critical | Only the five read permissions; the privacy-policy link | No payment | 10 |
| [DT-AHC-05](#dt-ahc-05) | Critical | Steps refused | No payment | 10 |
| [DT-AHC-06](#dt-ahc-06) | Critical | Steps match Health Connect | No payment | 25 |
| [DT-AHC-07](#dt-ahc-07) | Critical | Sleep: consent, permission screen, everything allowed | No payment | 20 |
| [DT-AHC-08](#dt-ahc-08) | Critical | Partial permission: sleep only | No payment | 50 |
| [DT-AHC-09](#dt-ahc-09) | Critical | Sleep refused | No payment | 10 |
| [DT-AHC-10](#dt-ahc-10) | Critical | All access revoked after importing | No payment | 15 |
| [DT-AHC-11](#dt-ahc-11) | Critical | Re-sync without duplicates; overlap with a hand entry | No payment | 15 |
| [DT-AHC-12](#dt-ahc-12) | High | Background sync limits | No payment | 45 |
| [DT-AHC-13](#dt-ahc-13) | Critical | Health Connect removed after connecting | No payment | 25 |
| [DT-AHC-14](#dt-ahc-14) | Critical | Disconnect, remove imported nights, and nothing written to Health Connect | No payment | 20 |
| [DT-A11Y-01](#dt-a11y-01) | High | VoiceOver: the sign-in screen | No payment | 10 |
| [DT-A11Y-02](#dt-a11y-02) | High | VoiceOver: Home and the tab bar | No payment | 10 |
| [DT-A11Y-03](#dt-a11y-03) | Medium | VoiceOver: the training hub and a program | No payment | 10 |
| [DT-A11Y-04](#dt-a11y-04) | High | VoiceOver: log a whole workout | No payment | 20 |
| [DT-A11Y-05](#dt-a11y-05) | High | VoiceOver: the rest timer | No payment | 10 |
| [DT-A11Y-06](#dt-a11y-06) | Medium | VoiceOver: Nutrition, adding a food | No payment | 15 |
| [DT-A11Y-07](#dt-a11y-07) | Medium | VoiceOver: Faith and the Bible reader | No payment | 15 |
| [DT-A11Y-08](#dt-a11y-08) | Medium | VoiceOver: progress charts | No payment | 10 |
| [DT-A11Y-09](#dt-a11y-09) | Medium | VoiceOver: Profile, settings and the membership screen | No payment | 15 |
| [DT-A11Y-10](#dt-a11y-10) | High | Larger Text (iPhone's text size setting) at its largest | No payment | 20 |
| [DT-A11Y-11](#dt-a11y-11) | High | The app's own Extra large text size on every main screen | No payment | 20 |
| [DT-A11Y-12](#dt-a11y-12) | Medium | Log a workout and use the rest timer at Extra large text with Bold Text and Display Zoom | No payment | 15 |
| [DT-ALARM-01](#dt-alarm-01) | High | Alarm with the phone locked, on silent and under Sleep Focus | No payment | 25 |
| [DT-ALARM-02](#dt-alarm-02) | High | Snooze and I'm up from the lock screen; follow-up rings once | No payment | 20 |
| [DT-REM-01](#dt-rem-01) | High | Workout and Faith reminders arrive and open the right screen | No payment | 20 |
| [DT-REM-02](#dt-rem-02) | Medium | Quiet hours and a time-zone change | No payment | 25 |
| [DT-REM-03](#dt-rem-03) | Critical | Faith reminder text on the lock screen stays private by default | No payment | 15 |
| [DT-KEY-01](#dt-key-01) | High | Keyboard never hides the field you are typing in | No payment | 20 |
| [DT-SAFE-01](#dt-safe-01) | High | Notch, Dynamic Island and home indicator: nothing hidden, portrait and landscape | No payment | 20 |
| [DT-BACKUP-01](#dt-backup-01) | Critical | Sign-in session, drafts and route journal are kept out of a computer backup | No payment | 40 |
| [DT-BACKUP-02](#dt-backup-02) | Critical | Restore onto a second iPhone: the member signs in again and no draft appears | No payment | 60 |
| [DT-NET-01](#dt-net-01) | Critical | IPv6-only network (NAT64): the app loads, signs in and saves | No payment | 40 |
| [DT-LINK-01](#dt-link-01) | Critical | Sign-up confirmation email opened from the Mail app | No payment | 15 |
| [DT-LINK-02](#dt-link-02) | Critical | Password reset email opened from the Mail app | No payment | 15 |
| [DT-PERF-01](#dt-perf-01) | High | Cold start to a usable Home, on Wi-Fi and on mobile data | No payment | 25 |
| [DT-PERF-02](#dt-perf-02) | Medium | Tab switches and logging a set feel immediate | No payment | 20 |
| [DT-PERF-03](#dt-perf-03) | High | A 60-minute session without the page reloading | No payment | 75 |
| [DT-LPM-01](#dt-lpm-01) | Medium | Low Power Mode outside a run: opening, exercise player, timers | No payment | 15 |
| [DT-REL-01](#dt-rel-01) | Critical | The store build's web view cannot be inspected | No payment | 10 |
| [DT-ONB-01](#dt-onb-01) | Critical | Complete onboarding on a new account | No payment | 15 |
| [DT-ONB-02](#dt-onb-02) | High | Onboarding loses nothing when the network drops at the last step | No payment | 10 |
| [DT-WO-01](#dt-wo-01) | Critical | Log three sets in today's workout and finish it | No payment | 15 |
| [DT-WO-02](#dt-wo-02) | Critical | A workout survives heavy use of other apps | No payment | 15 |
| [DT-WO-03](#dt-wo-03) | Medium | Exercise demonstrations play smoothly | No payment | 15 |
| [DT-WO-04](#dt-wo-04) | Medium | Exercise video links open outside the app | No payment | 10 |
| [DT-GPS-14](#dt-gps-14) | Critical | A locked run survives iOS clearing the web content | No payment | 25 |
| [DT-GPS-15](#dt-gps-15) | High | Tapping a notification during a run keeps the run recording | No payment | 15 |
| [DT-GPS-16](#dt-gps-16) | Medium | Guided interval cues with the screen locked | No payment | 20 |
| [DT-GPS-17](#dt-gps-17) | Medium | Moving time and auto-pause at a stop | No payment | 25 |
| [DT-GPS-18](#dt-gps-18) | Low | Climb (elevation) is shown only when the phone measured it well | No payment | 30 |
| [DT-MAP-01](#dt-map-01) | High | Live run map: dot, route, follow mode and the saved map | No payment | 20 |
| [DT-MAP-02](#dt-map-02) | Medium | Street-map background online and offline (only in a build with it switched on) | No payment | 10 |
| [DT-SCAN-11](#dt-scan-11) | Medium | Ingredients sheet after a scan keeps the amount you typed | No payment | 10 |
| [DT-CAM-07](#dt-cam-07) | High | Meal photo estimate (only when AI and the meal-photo feature are on) | No payment | 15 |
| [DT-BIBLE-01](#dt-bible-01) | High | The Bible keeps reading after the network drops | No payment | 10 |
| [DT-FAITH-01](#dt-faith-01) | Critical | Prayer journal: an unsaved entry survives a force-quit; a saved one stays private | No payment | 15 |

## Rest timer notifications

### DT-REST-01

**First rest asks for notification permission; rest ends with the app open**

- Priority: **High**. If it fails, the rest-end alert is missing or the permission prompt shows at the wrong time. That is a core feature not working, but no workout data, money or privacy is lost. A crash after refusing permission is covered by DT-REST-04.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Delete the app and reinstall it from TestFlight, so iOS has never asked it about notifications. Have account A (your fresh test account) ready. Turn the ringer volume up, put the Ring/Silent switch on ring, and turn every Focus mode off. Write the TestFlight build number and the deployed commit in the results sheet. To find the commit, open https://<site>/api/health in Safari.

**Steps**

1. Open Narrow Gate Fitness and sign in as account A. Check that no notification prompt appears at launch.
2. Tap Train.
3. Tap Empty workout.
4. Tap Add exercise and pick an exercise that is not timed, for example a barbell lift.
5. Scroll to the bottom of the logger. Check that Rest timer alerts shows Sound on and Vibrate on.
6. In set 1, type a weight and a number of reps.
7. Tap the tick button at the end of the set 1 row. Feel for a short haptic tap.
8. When the iOS prompt about notifications appears, take a screenshot.
9. Tap Allow.
10. Tap -15 s four times, so the rest shows about 0:30.
11. Keep the logger on screen and wait for zero. Listen for a beep and watch for a banner at the top of the screen.
12. Take a screenshot of the 'Rest complete' banner.
13. Open the Settings app, go to Notifications > Narrow Gate Fitness, and take a screenshot.

**Expected result**

- Ticking the set gives a haptic tap and starts a rest bar: 1:30 counting down, a gold progress bar, and -15 s, +15 s and Skip buttons.
- The iOS prompt '"Narrow Gate Fitness" Would Like to Send You Notifications' appears when the first rest starts, not when the app opens.
- At zero the rest bar disappears and one short beep plays.
- A 'Rest complete' banner saying 'Time for your next set of <exercise name>.' appears, even though the app is open.
- The phone does not vibrate at zero.
- Settings shows notifications allowed for Narrow Gate Fitness.

**It has failed if:** The prompt appears at app launch, or never appears. No banner or no beep at zero. More than one banner. The rest bar stays on screen after zero. The app crashes or freezes.

**Evidence to keep:** Screenshots: DT-REST-01-a.png (the prompt), DT-REST-01-b.png (the banner), DT-REST-01-c.png (Settings). Write down the clock time when the rest reached zero. Keep files in a private folder outside the repository, named <build number>/<device>/.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-REST-02

**Rest ends with the app in the background**

- Priority: **High**. A missing or late rest notification is a core feature not working. No workout data, money or privacy is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Run DT-REST-01 first, so notifications are allowed. Have a workout open in the logger, signed in as account A. Rest timer alerts: Sound on and Vibrate on. Ringer up, no Focus mode.

**Steps**

1. In the logger, type a weight and reps in the next empty set and tap its tick button. If no empty set row is left, tap Add exercise and add one.
2. Write down the clock time the rest should end (1:30 from now).
3. Swipe up from the bottom of the screen to go to the Home Screen.
4. Wait until after the end time. Do not open the app.
5. When the banner arrives, take a screenshot and write down the clock time.
6. Tap the banner.
7. Look at the logger: check the rest bar and the workout's elapsed time.

**Expected result**

- At the end time, within a few seconds, one banner appears: 'Rest complete' / 'Time for your next set of <exercise>.'
- The banner makes no sound. This is expected from the code.
- Exactly one notification arrives.
- Tapping it brings the app to the front on the logger.
- The rest bar is gone. A beep may play once when you return.
- The workout's elapsed time kept counting while you were away.

**It has failed if:** No notification, a notification more than a few seconds late, two notifications, or tapping it opens the wrong screen or loses the workout. The elapsed time reset or stopped.

**Evidence to keep:** Screenshot DT-REST-02-a.png of the banner. Write the expected end time and the actual arrival time in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-REST-03

**Rest ends with the screen locked**

- Priority: **High**. A rest notification missing on the lock screen is a core feature not working. No data, money or privacy is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Same as DT-REST-02: notifications allowed, a workout open in the logger as account A, alerts Sound on and Vibrate on.

**Steps**

1. In the logger, tick the next set to start a 1:30 rest. Write down the time it should end.
2. Press the side button to lock the phone. Leave it face up on a table.
3. Wait until after the end time. Watch whether the screen lights up. Listen for any sound and feel for any vibration.
4. Take a screenshot of the lock screen (press the side button and volume up together).
5. Unlock the phone and go back into the app.
6. Look at the logger: check the rest bar and the workout clock.

**Expected result**

- The 'Rest complete' notification is on the lock screen at the end time.
- It makes no sound. This is expected from the code.
- Whether the screen lights up is decided by iOS. Write down what happened.
- After unlocking, the logger shows no rest bar and the workout clock is still running. A late beep may play.

**It has failed if:** No notification on the lock screen, a notification much later than the end time, a duplicate, or the workout clock stopped or reset after unlocking.

**Evidence to keep:** Screenshot DT-REST-03-a.png of the lock screen. Write down the end time, the arrival time, and whether the screen woke or made sound or vibration.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-REST-04

**Notification permission denied**

- Priority: **Critical**. This is the permission-denied path. A crash or a blocked workout logger after refusing permission is a common App Review rejection and would block a core flow.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Delete and reinstall the app from TestFlight, or turn notifications off for it: Settings > Notifications > Narrow Gate Fitness > Allow Notifications off. Sign in as account A. Have a workout open in the logger.

**Steps**

1. In the logger, tick a set to start a rest.
2. On a fresh install, when the iOS prompt appears, tap Don't Allow.
3. Swipe up to the Home Screen and wait until after the rest end time.
4. Open the app again and look for any message about notifications.
5. Tick another set to start a second rest. Keep the logger on screen and let it reach zero. Listen for the beep.
6. Tick another set to start a third rest. Watch for any new iOS prompt.
7. Take a screenshot of the logger.

**Expected result**

- No notification arrives at any time.
- The app shows no message about notifications.
- The rest bar still counts down.
- With the logger on screen, the beep still plays at zero.
- iOS does not ask again on later rests.
- Logging sets still works normally.

**It has failed if:** The app crashes, freezes or stops logging after you tap Don't Allow. A notification arrives anyway. iOS asks again on every rest. The rest bar stops working.

**Evidence to keep:** Screenshot DT-REST-04-a.png of the logger after the third rest, plus a screenshot of the prompt if you saw one. Write down whether the beep played.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-REST-05

**Permission re-enabled in Settings**

- Priority: **Medium**. This is a less common path: a member who first refused notifications and later allowed them. If it fails, the workaround is to restart the app. No data is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 8 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Start from the end of DT-REST-04 (notifications refused). Have a rest running in the logger.

**Steps**

1. Leave the rest running. Swipe up to the Home Screen.
2. Open Settings > Notifications > Narrow Gate Fitness and turn Allow Notifications on.
3. Go back to the app. Do not force-quit it.
4. Swipe up to the Home Screen and wait until the running rest ends. Note whether a notification arrives.
5. Open the app and tick another set to start a new rest.
6. Swipe up to the Home Screen and wait until it ends.
7. Take a screenshot of the notification if one arrives.

**Expected result**

- The rest that was already running when you allowed notifications does not notify.
- The next rest, started after you allowed notifications, produces a 'Rest complete' notification.
- You do not need to restart the app.

**It has failed if:** The new rest gives no notification, or it works only after force-quitting and reopening the app.

**Evidence to keep:** Screenshot DT-REST-05-a.png of the notification for the new rest. Write down which rests notified and the times.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-REST-06

**Ring/Silent switch on silent**

- Priority: **Medium**. The source says whether the beep plays on silent is not decided by the app's code, so this mostly records behaviour. A missing beep is degraded behaviour with a workaround (watch the timer or rely on the banner).
- Platform: iOS. Payment: No payment. Second device or account: No. About 8 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Notifications allowed. Put the Ring/Silent switch on silent. On newer iPhones with an Action button, use its Silent mode. Have a workout open in the logger.

**Steps**

1. Start a screen recording from Control Centre so the sound is captured.
2. Scroll to Rest timer alerts at the bottom of the logger.
3. Tap Sound to turn it off, then tap it again to turn it on. Listen for the preview beep.
4. Tick a set to start a rest. Keep the logger on screen until zero. Listen for the beep.
5. Tick another set to start a rest. Swipe up to the Home Screen and wait until it ends.
6. Stop the screen recording.

**Expected result**

- The background notification arrives as in DT-REST-02, with no sound.
- Whether the preview beep and the rest-end beep play on silent is not decided by the app. Write down exactly what you heard.

**It has failed if:** No background notification. The app crashes or freezes. Pass is allowed whichever way the beep behaves, as long as the app stays usable.

**Evidence to keep:** Screen recording DT-REST-06-a.mov with sound. Write down whether the preview beep and the rest-end beep played.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-REST-07

**Do Not Disturb or another Focus**

- Priority: **Medium**. Behaviour while a Focus is on is a less common path. If it fails, notifications are missing or interrupt the Focus, but no data is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 8 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Notifications allowed. Swipe down from the top-right corner to open Control Centre and turn on Do Not Disturb. Make sure Narrow Gate Fitness is not in its allowed apps (Settings > Focus > Do Not Disturb > Apps). Have a workout open in the logger.

**Steps**

1. Tick a set to start a rest. Swipe up to the Home Screen and wait until it ends. Watch for any banner.
2. Open the app and tick another set to start a rest.
3. Press the side button to lock the phone. Wait until it ends. Watch for any lock-screen alert.
4. Unlock the phone. Open Control Centre and turn Do Not Disturb off.
5. Swipe down from the top-middle of the screen to open Notification Centre.
6. Take a screenshot of Notification Centre.

**Expected result**

- While the Focus is on, no banner and no lock-screen alert interrupts you.
- After turning the Focus off, both 'Rest complete' notifications are in Notification Centre.
- The in-app rest timer works normally.

**It has failed if:** A banner breaks through Do Not Disturb. One or both notifications are missing from Notification Centre afterwards. The rest timer stops working.

**Evidence to keep:** Screenshot DT-REST-07-a.png of Notification Centre showing both notifications. Write down the times.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-REST-08

**Rest ends while the app is closed**

- Priority: **Critical**. After force-quitting mid-workout, the logger must restore every set. If it fails, a member's logged workout is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 8 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Notifications allowed. A workout in the logger with at least one completed (ticked) set. Write down the sets, weights and reps you logged, so you can compare after reopening.

**Steps**

1. Tick a set to start a rest.
2. Tap +15 s twice so the rest is about 2:00. Write down the time it should end.
3. Within 10 seconds, swipe up from the bottom and pause to open the app switcher.
4. Swipe Narrow Gate Fitness up and off the screen to force-quit it.
5. Press the side button to lock the phone.
6. Wait until after the end time. Note whether the notification arrives and when.
7. Unlock and open the app.
8. Watch the launch: note whether the opening animation plays.
9. On Home, take a screenshot of the Resume workout button and the floating 'Resume: <workout name>' pill.
10. Tap Resume workout.
11. Compare every set with what you wrote down. Check the elapsed time.

**Expected result**

- The notification still arrives at the end time, with the app closed.
- On reopening: the splash screen, then no opening animation.
- Home shows Resume workout and a floating 'Resume: <workout name>' pill.
- The logger restores every set.
- No rest bar is shown and no beep plays.
- The elapsed time includes the time the app was closed. A workout started less than 6 hours ago resumes without asking.

**It has failed if:** Any logged set is missing or changed. No Resume option. The workout is gone. The notification never arrived. The opening animation plays. The elapsed time reset.

**Evidence to keep:** Screenshots DT-REST-08-a.png (notification or lock screen), DT-REST-08-b.png (Home with Resume), DT-REST-08-c.png (restored logger). Write down the end time and the arrival time.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-REST-09

**Adjust, skip, pause and resume a running rest**

- Priority: **High**. If it fails, rest notifications come at the wrong time, twice, or after Skip. The rest notification feature is not working correctly, but no data or privacy is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Notifications allowed. A workout in the logger. Have the phone's clock visible and paper to write times.

**Steps**

1. Tick a set to start a rest. Write down its end time.
2. Tap +15 s twice.
3. Swipe up to the Home Screen and wait. Write down when the notification arrives and whether a second one arrives.
4. Go back to the app and tick another set to start a rest.
5. Tap Skip.
6. Swipe up to the Home Screen and wait 2 minutes. Note whether any notification arrives.
7. Go back to the app and tick another set to start a rest.
8. Tap the Pause button in the logger's header. Take a screenshot of the rest bar.
9. Swipe up to the Home Screen and wait 2 minutes.
10. Go back to the app. Check the rest bar shows the same remaining time. Write down that time and the clock time.
11. Tap Resume (the play button).
12. Swipe up to the Home Screen and wait until the rest should end. Write down when the notification arrives.

**Expected result**

- Part 1: exactly one notification, 30 seconds after the original end time. None at the original time.
- Part 2 (Skip): no notification.
- Part 3 (Pause): no notification while paused. The rest bar shows the frozen remaining time during the pause.
- After Resume: one notification at the Resume time plus the time that was left.

**It has failed if:** Two notifications for one rest, a notification at the original time after adjusting, any notification after Skip, a notification while paused, or the time after Resume is wrong.

**Evidence to keep:** Screenshots DT-REST-09-a.png (paused rest bar) and DT-REST-09-b.png (notification after Resume). Write every expected and actual time in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-REST-10

**Rest timer alerts off, Vibrate only, and saved setting**

- Priority: **Medium**. This is a settings path. If it fails, the alerts do not respect the member's choice or the choice is not remembered. That is degraded behaviour with a workaround (tap the setting again).
- Platform: iOS. Payment: No payment. Second device or account: No. About 12 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Notifications allowed. A workout in the logger. Rest timer alerts start as Sound on and Vibrate on.

**Steps**

1. Scroll to Rest timer alerts at the bottom of the logger.
2. Tap Sound on so it reads Sound off.
3. Tap Vibrate on so it reads Vibrate off.
4. Tick a set to start a rest. Keep the logger on screen until zero. Listen for a beep.
5. Tick another set to start a rest. Swipe up to the Home Screen and wait until it ends. Watch for a notification.
6. Go back to the app. Tap Vibrate so it reads Vibrate on (Sound stays off).
7. Take a screenshot of the text under the two buttons.
8. Tick another set to start a rest. Swipe up to the Home Screen and wait until it ends.
9. Go back to the app. Tap Sound so it reads Sound on. Listen for a preview beep.
10. Force-quit the app from the app switcher.
11. Open the app again, open the workout logger, and take a screenshot of the two buttons.

**Expected result**

- With both alerts off: no beep and no notification. The rest bar still counts down and disappears.
- With Vibrate only: a notification is still sent.
- With Vibrate only, the text reads: 'This browser can't vibrate (iPhone Safari doesn't support it); the installed app uses its own notification.' The phone does not vibrate from the page.
- Turning Sound on plays a short preview beep.
- After reopening, the buttons show the last saved state (Sound on, Vibrate on).
- If saving fails, the button goes back and 'Couldn't save that setting.' or 'You appear to be offline.' appears.

**It has failed if:** A beep or notification with both alerts off. No notification with Vibrate only. No preview beep. The buttons are back to a different state after reopening, with no error message shown.

**Evidence to keep:** Screenshots DT-REST-10-a.png (vibrate hint text) and DT-REST-10-b.png (buttons after reopening). Write down which rests beeped or notified.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-REST-11

**Finish, discard or sign out while a rest is running**

- Priority: **Critical**. After sign-out, a leftover notification would show the previous member's exercise name to the next person on the phone. That is private data exposed. The case also saves a workout with Finish & save.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Notifications allowed. Signed in as account A. Know account A's password, because you will sign out.

**Steps**

1. Start a workout and tick a set to start a rest. Write down the end time.
2. Tap Finish, then tap Finish & save.
3. Swipe up to the Home Screen and wait until the original end time. Note whether a notification arrives.
4. Open the app. Start a new workout and tick a set to start a rest. Write down the end time.
5. Tap Discard workout, then tap Discard.
6. Swipe up to the Home Screen and wait until the end time. Note whether a notification arrives.
7. Open the app. Start a new workout and tick a set to start a rest. Write down the end time.
8. Tap your initials at the top right to open Profile.
9. Tap Sign out.
10. Wait until after the end time. Note whether a notification arrives.
11. Open Notification Centre and take a screenshot.

**Expected result**

- No notification arrives in any of the three cases.
- Finish and Discard cancel the rest notification.
- Signing out removes every notification the app scheduled (rest timer, reminders, sleep alarm).
- The next person on the phone never sees the previous member's exercise name.

**It has failed if:** Any 'Rest complete' notification arrives after Finish, Discard or Sign out. A notification naming account A's exercise appears after signing out.

**Evidence to keep:** Screenshot DT-REST-11-a.png of Notification Centre after the sign-out wait. Write down the end times and confirm no notification arrived for each part.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Background and locked-screen GPS

### DT-GPS-01

**First Start: which location prompts iOS shows**

- Priority: **Critical**. Location prompt wording and the request for 'Always' access are common App Review rejection reasons. If the prompts break recording, the core run flow is blocked at first use.
- Platform: iOS. Payment: No payment. Second device or account: No, but account A must already have Pro (or use account W). About 15 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Account A needs Pro All Access. Get it from the sandbox purchase in DT-IAP-02 (run DT-IAP-01 and 02 first). That purchase is not part of this test. If in-app purchases are not ready, use account W (website Stripe test-mode Pro) and say so. Delete and reinstall the app, or use Settings > General > Transfer or Reset iPhone > Reset > Reset Location & Privacy. Be outdoors under open sky. Battery above 80% (write it down). Location Services on.

**Steps**

1. Open the app and sign in as account A (with Pro). Check that no location prompt appears.
2. Tap Run, then Outdoor run.
3. Read the start screen and take a screenshot.
4. Tap Start run.
5. Take a screenshot of the iOS prompt and copy its text into Actual result.
6. Tap Allow While Using App.
7. Wait until the badge says Recording.
8. Tap Pause, then the trash button, then Discard.
9. Tap Start run again.
10. If a new prompt appears (for example 'Change to Always Allow?'), take a screenshot and tap Keep Only While Using.
11. Press the side button to lock the phone for 2 minutes.
12. Unlock. Write down any prompt that appears later in this run session, with its text and time.

**Expected result**

- No location prompt appears before you tap Start run.
- The first prompt offers Allow Once, Allow While Using App and Don't Allow.
- It shows one of two purpose texts: 'Narrow Gate Fitness uses your location only during a run or walk you start, to measure distance, pace and your route.' or 'Lets a run or walk you started keep recording while your phone is locked. Location is never used when you're not recording.' Record which.
- iOS may offer 'Change to Always Allow' at the second Start or later in the background. Record exactly when and its text. This is known issue R1, which the owner has to decide.
- Pass if the prompts appear, are readable and do not break recording.

**It has failed if:** A location prompt at app launch or before Start. A prompt with missing or unclear text. Recording never starts after allowing. The app crashes or freezes at a prompt.

**Evidence to keep:** Screenshots DT-GPS-01-a.png (start screen), DT-GPS-01-b.png (first prompt), DT-GPS-01-c.png (any 'Always' prompt). Copy each prompt's exact text and the time it appeared into Actual result. GPS screenshots show where you are: keep them in a private folder outside the repository.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-02

**First fix, recording state and GPS details**

- Priority: **High**. If it fails, the recorder does not get a fix or shows wrong status, so a core feature does not work. No saved data is lost (the recording is discarded).
- Platform: iOS. Payment: No payment. Second device or account: No. About 8 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Location allowed (While Using) for Narrow Gate Fitness. Account A with Pro. Standing outdoors under open sky. A stopwatch (a watch is fine).

**Steps**

1. Tap Run, then Outdoor run, then Start run.
2. Start your stopwatch at the same moment.
3. Watch the badge. Write down how many seconds until it changes from 'Waiting for GPS' to 'Recording'.
4. Tap GPS details and take a screenshot.
5. Walk for 2 minutes.
6. Take a screenshot of the map.
7. Tap Pause, then the trash button, then Discard.

**Expected result**

- The badge first says 'Waiting for GPS' with 'No fix yet', then 'GPS ±N m'.
- The notice 'Waiting for a good GPS fix (within 20 m). Time is running; distance starts with the first good fix.' shows. Time counts from Start.
- The badge turns 'Recording' with the first fix within 20 m.
- GPS details shows Source 'Native GPS (background recording; not yet verified on a phone)', Last reading, Accuracy now, Best / worst, Update interval (about 1 s on average), Readings used, Ignored, Signal gaps 'None', and Speed now.
- No latitude or longitude is shown anywhere.
- The map shows your route line and your current position with an uncertainty ring.

**It has failed if:** The badge never reaches Recording under open sky. GPS details rows missing, or latitude/longitude numbers shown. The update interval is far above 1 s. No route line on the map.

**Evidence to keep:** Screenshots DT-GPS-02-a.png (GPS details) and DT-GPS-02-b.png (map). Write down the seconds to first fix and the Update interval value.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-03

**Screen locked for 10 minutes (While Using)**

- Priority: **High**. This is the main unverified GPS item. If it fails, the run has a gap or wrong distance, but the run is still saved. That matches the rubric's 'GPS track inaccurate but saved'.
- Platform: iOS. Payment: No payment. Second device or account: No. About 20 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Settings > Privacy & Security > Location Services > Narrow Gate Fitness: While Using the App, Precise Location on. Add Screen Recording to Control Centre beforehand if it is not there. Pick a route where you can walk or run without stopping for 10 minutes. Account A with Pro. Battery above 80% (write it down).

**Steps**

1. Tap Run, then Outdoor run, then Start run.
2. Wait for the badge to say Recording. Write down Distance and Time.
3. Press the side button to lock the phone.
4. Move without stopping for 10 minutes. Write down roughly how far you went.
5. Without unlocking, swipe down from the top-right corner to open Control Centre and start a screen recording.
6. Unlock the phone and open the app. Keep recording for 10 seconds, then stop the recording.
7. Carry on for 1 more minute with the screen on.
8. Tap Finish and confirm.
9. Take screenshots of the review screen, the map and GPS details.

**Expected result**

- Recording continued while the phone was locked.
- On unlocking, Distance has grown by about the distance you moved, with no sudden jump.
- Time and Moving include the locked period.
- The badge says Recording. No 'GPS signal lost' notice.
- GPS details shows 'Signal gaps: None' for the locked stretch.
- The route line follows your path with no dashed 'not counted' join.
- While the app is in the background, iOS shows the blue location indicator in the status bar.

**It has failed if:** Distance stopped while locked. A gap was counted for the locked period. The route line jumps straight across the locked stretch. 'GPS signal lost' appears. No blue indicator.

**Evidence to keep:** Screen recording DT-GPS-03-a.mov of unlocking. Screenshots DT-GPS-03-b.png (review), DT-GPS-03-c.png (map), DT-GPS-03-d.png (GPS details). Write down the distances, the times and the start and end battery levels. Keep files private.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-04

**App in the background and switching apps**

- Priority: **High**. If it fails, the run has gaps while the member uses another app (for example music). Core feature degraded, but the run is still saved.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Same as DT-GPS-03: While Using the App, Precise Location on. Account A with Pro. Outdoors on a route you can keep moving on for about 7 minutes.

**Steps**

1. Tap Run, then Outdoor run, then Start run. Wait for Recording.
2. Swipe up to the Home Screen. Check the status bar for the blue location indicator.
3. Keep moving for 3 minutes.
4. Open another app (Music, or Maps showing your position). Check for the blue indicator.
5. Use that app for 3 minutes while moving.
6. Swipe up from the bottom and pause to open the app switcher. Tap Narrow Gate Fitness.
7. Check that the run is where you left it.
8. Tap Finish and confirm. Take a screenshot of the review and the map.

**Expected result**

- Continuous route line, no gap, distance kept growing, as in DT-GPS-03.
- The blue indicator shows on the Home Screen and in the other app.
- Returning shows the run exactly where it was: no opening animation, no reload.
- If the other app also used location, record anything odd.

**It has failed if:** A gap or straight-line jump in the route. Distance stopped while in the other app. The app reloads or plays the opening animation on return. The run is gone.

**Evidence to keep:** Screenshots DT-GPS-04-a.png (Home Screen with blue indicator) and DT-GPS-04-b.png (review and map). Write down the distance and which other app you used.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-05

**Incoming phone call during a recording**

- Priority: **High**. Phone calls during runs are common. If it fails, the run has a gap or wrong time. The core feature is degraded, but the run is still saved.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a second person and phone to call you. About 10 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones. A second phone of any kind is also needed.

**Before you start.** Same as DT-GPS-03. Arrange for someone to call your phone during the run. If no caller is available, mark the case Blocked.

**Steps**

1. Tap Run, then Outdoor run, then Start run. Wait for Recording.
2. Keep moving.
3. When the call comes in, answer it.
4. Talk for 2 minutes while still moving.
5. Hang up.
6. Go back to the app.
7. Tap Finish and confirm. Take a screenshot of the review and the map.

**Expected result**

- Recording continues through the call.
- No gap in the route.
- Time keeps counting.
- The run is on screen when you return.

**It has failed if:** A gap or straight-line jump during the call. Time paused. The run is gone, or the app restarted when you returned.

**Evidence to keep:** Screenshot DT-GPS-05-a.png of the review and map. Write down the call start and end times.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-06

**Locked screen with "Always" permission**

- Priority: **High**. Same risk as DT-GPS-03: gaps or wrong distance while locked, but the run is saved. The result decides open issue R1.
- Platform: iOS. Payment: No payment. Second device or account: No. About 20 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Run DT-GPS-03 first so you can compare. Settings > Privacy & Security > Location Services > Narrow Gate Fitness > Always, Precise Location on. Use the same route as DT-GPS-03. Account A with Pro.

**Steps**

1. Tap Run, then Outdoor run, then Start run. Wait for Recording. Write down Distance and Time.
2. Press the side button to lock the phone.
3. Move without stopping for 10 minutes on the same route as DT-GPS-03.
4. Unlock the phone and open the app.
5. Carry on 1 minute with the screen on.
6. Tap Finish and confirm.
7. Take screenshots of the review, the map and GPS details.

**Expected result**

- Same as DT-GPS-03: recording continued, no gap, continuous line, distance about right.
- Write down any difference from DT-GPS-03 (gaps, Update interval in GPS details, distance).
- If background recording works only with Always and not with While Using, record that clearly. It decides issue R1.

**It has failed if:** Distance stopped while locked, a gap counted for the locked period, or the line jumps across the locked stretch.

**Evidence to keep:** Screenshots DT-GPS-06-a.png (review), DT-GPS-06-b.png (map), DT-GPS-06-c.png (GPS details). Write a side-by-side comparison with DT-GPS-03 in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-07

**"Allow Once"**

- Priority: **Critical**. When the one-time permission runs out, the app is effectively denied location. A crash here is a permission-denial crash, which App Review commonly rejects. The case also saves a run.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Settings > Privacy & Security > Location Services > Narrow Gate Fitness > Ask Next Time Or When I Share. Account A with Pro. Outdoors.

**Steps**

1. Tap Run, then Outdoor run, then Start run.
2. When iOS asks, tap Allow Once. Wait for Recording.
3. Press the side button to lock the phone.
4. Keep moving for 5 minutes.
5. Unlock the phone and open the app. Note whether recording continued.
6. Tap Finish, confirm, then tap Save run.
7. Swipe up and pause to open the app switcher, then swipe the app away to force-quit it.
8. Open the app. Tap Run, then Outdoor run, then Start run.
9. Take a screenshot of what appears, and note whether iOS asked again.

**Expected result**

- The app's code does not decide this; iOS controls one-time permission. Record whether recording continued while locked and whether iOS asked again at the second Start.
- The app does not crash.
- It shows either a recording or this message: 'Location permission is off for this app. Turn it on in your browser or phone settings to record a run or walk.'

**It has failed if:** The app crashes or freezes. A blank or stuck screen with no message and no recording. The saved run is missing.

**Evidence to keep:** Screenshots DT-GPS-07-a.png (after unlocking) and DT-GPS-07-b.png (second Start). Write down whether recording continued and whether iOS asked again.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-08

**Location refused, then allowed from Settings**

- Priority: **Critical**. This is the permission-denied path. A crash or a dead end with no explanation is a common App Review rejection. It would also block the run flow.
- Platform: iOS. Payment: No payment. Second device or account: No. About 12 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Delete and reinstall the app, or set Location for Narrow Gate Fitness to Never (Settings > Privacy & Security > Location Services). Account A with Pro.

**Steps**

1. Tap Run, then Outdoor run, then Start run.
2. On a fresh install, when iOS asks, tap Don't Allow.
3. Watch the screen for 30 seconds. Take a screenshot.
4. Tap Pause, then the trash button (Discard recording), then Discard.
5. Look at the start screen and take a screenshot.
6. Tap Open Settings.
7. In Settings, set Location to While Using the App.
8. Go back to the app. Note whether iOS restarted it.
9. Tap Start run and wait for Recording.

**Expected result**

- After refusing, the recording screen shows: 'Location permission is off for this app. Turn it on in your browser or phone settings to record a run or walk.'
- The badge stays 'Waiting for GPS' and Time keeps running. This is known issue R3, not fixed.
- The recording screen has no Open Settings button.
- After discarding, the start screen shows the same message with an Open Settings button.
- Open Settings opens Narrow Gate Fitness in iOS Settings.
- After allowing, Start records normally.
- The discarded recording is not offered back later.

**It has failed if:** The app crashes. The recorder sits on 'Waiting for GPS' / 'No fix yet' with no message at all (Fail). No Open Settings button on the start screen, or it opens the wrong place. Recording still fails after allowing.

**Evidence to keep:** Screenshots DT-GPS-08-a.png (message on recording screen), DT-GPS-08-b.png (start screen with Open Settings), DT-GPS-08-c.png (Recording after allowing). Write down whether iOS restarted the app.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-09

**Approximate location (Precise Location off)**

- Priority: **Medium**. This is a less common path (the member turned off Precise Location). The app should explain the problem. If the warning is missing, the workaround is to turn Precise Location back on. No data is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 8 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Settings > Privacy & Security > Location Services > Narrow Gate Fitness > While Using the App, Precise Location off. Account A with Pro. Outdoors.

**Steps**

1. Tap Run, then Outdoor run, then Start run.
2. Walk for 2 minutes.
3. Take a screenshot of the recording screen.
4. Tap GPS details and take a screenshot.
5. Tap Pause, then the trash button, then Discard.
6. Open Settings and turn Precise Location back on for Narrow Gate Fitness.

**Expected result**

- The badge stays 'Waiting for GPS'.
- The warning 'Your device is only sharing an approximate location (hundreds of metres), which can't measure a run or walk. Turn on Precise Location for this browser or app — iPhone: Settings › Privacy & Security › Location Services › your browser › Precise Location. …' appears.
- Distance stays at zero.
- GPS details shows accuracy in the hundreds or thousands of metres and 'Readings used 0 of N'.
- The text says 'your browser' even in the app. Flag as S4 wording if the owner wants it changed.

**It has failed if:** No warning. Distance grows from approximate fixes. The badge shows Recording. The app crashes.

**Evidence to keep:** Screenshots DT-GPS-09-a.png (warning) and DT-GPS-09-b.png (GPS details).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-10

**Low Power Mode, 20 minutes locked**

- Priority: **High**. Many runners use Low Power Mode. If it fails, the run has gaps or slow updates, but it is still saved.
- Platform: iOS. Payment: No payment. Second device or account: No. About 30 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Settings > Battery > Low Power Mode on. Write down the battery percentage. Location as in DT-GPS-03 (While Using, Precise on). Account A with Pro. A route for 20 minutes of continuous movement.

**Steps**

1. Tap Run, then Outdoor run, then Start run. Wait for Recording.
2. Press the side button to lock the phone.
3. Move without stopping for 20 minutes.
4. Unlock and open the app. Take a screenshot of the recording screen.
5. Tap GPS details and take a screenshot.
6. Tap Finish and confirm.
7. Take a screenshot of the review and the map.
8. Write down the battery percentage.

**Expected result**

- Continuous route line, no gap counted for the locked period, as in DT-GPS-03.
- If the average update interval rose above 5 seconds, this hint appears after unlocking: 'Location updates are arriving slowly (more than 5 seconds apart). Keep this screen open and turn off battery or low-power saving for the browser.' Record it.
- Record the Update interval values and the battery used. No battery target is documented.

**It has failed if:** A gap counted for the locked period, the line jumps across part of the route, distance stopped, or the run is gone.

**Evidence to keep:** Screenshots DT-GPS-10-a.png (recording screen), DT-GPS-10-b.png (GPS details), DT-GPS-10-c.png (review and map). Write down battery at start and end, the Update interval and any hint text.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-11

**One hour locked: battery and survival**

- Priority: **Critical**. If iOS ends the app during a long locked run, the member loses part or all of the run. That is loss of member data.
- Platform: iOS. Payment: No payment. Second device or account: No. About 75 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Low Power Mode off. Battery at or near 100% (write it down). Location as in DT-GPS-03 (While Using, Precise on). Account A with Pro. About 75 minutes outdoors.

**Steps**

1. Tap Run, then Outdoor run, then Start run. Wait for Recording.
2. Press the side button to lock the phone.
3. Stay outdoors and keep moving for 60 minutes. Stops are allowed.
4. Unlock and open the app. Take a screenshot straight away.
5. Tap Finish, confirm, then tap Save run.
6. Write down the battery percentage and any heat warning from iOS.

**Expected result**

- The run is still on screen after an hour.
- No gaps other than real signal loss.
- Record the battery drop. There is no documented target.

**It has failed if:** The app restarted, and the record page offers 'You have an unfinished run…' (this is a Fail). The run is lost. Long gaps with good sky. Heat warning (record it).

**Evidence to keep:** Screenshots DT-GPS-11-a.png (on unlocking) and DT-GPS-11-b.png (saved run). Write down battery at start and end, the total time and any heat warning.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-12

**Pause and resume**

- Priority: **High**. If it fails, distance moved while paused is counted, so the run's distance is wrong. The run is still saved.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** A measured stretch, for example a 400 m running track. Account A with Pro. Location While Using, Precise on. Start a run and wait for Recording before step 1.

**Steps**

1. Move 200 m.
2. Tap Pause. Write down Distance, Moving and Time.
3. Move another 200 m while paused.
4. Optional: swipe up to the Home Screen and check the status bar for the blue location indicator.
5. Go back to the app and tap Resume. Watch the badge.
6. Move 200 m.
7. Tap Finish and confirm.
8. Take a screenshot of the review and the map.

**Expected result**

- While paused: badge 'Paused'. Distance and Moving don't change. Time keeps running.
- Location is switched off while paused, so there is no blue indicator.
- Resume turns location back on: 'Waiting for GPS', then 'Recording'.
- The map shows a break at the pause: a faint dashed join marked 'not counted'.
- Total distance is about 400 m, not 600 m, within the DT-ROUTE tolerances.

**It has failed if:** Distance or Moving grows while paused. Total is near 600 m. The blue indicator stays on while paused. Resume does not restart recording. No break shown on the map.

**Evidence to keep:** Screenshots DT-GPS-12-a.png (paused screen), DT-GPS-12-b.png (review and map). Write down Distance, Moving and Time at pause and at finish.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-13

**Finish, save and delete a run**

- Priority: **Critical**. This checks that a finished run is saved, stays private, and is fully removed when the member deletes it. A failure could lose a run, fail to delete data on request, or expose the route.
- Platform: iOS. Payment: No payment. Second device or account: No. About 20 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Account A with Pro. A recording of at least 1 km in progress (start a run and walk or run 1 km first). Note the weekly totals before you start.

**Steps**

1. Tap Finish. Read the dialog and take a screenshot.
2. Tap Finish to confirm.
3. Swipe up to the Home Screen briefly and check the status bar for the blue location indicator.
4. Go back to the app. Take a screenshot of the review screen.
5. Choose an effort and type a short note.
6. Tap Save run. Take a screenshot of the run's page.
7. Open Run history and check the run is there. Check the weekly totals went up.
8. Open the run, delete it, and confirm.
9. Check Run history and the weekly totals again. Take a screenshot.

**Expected result**

- The dialog says 'Finish this run?' / 'You'll review it before saving.'
- After Finish, location is off at once: no blue indicator.
- The review says 'Run complete' with Distance, Moving time, Avg pace, Total time and the route map (start and finish markers, a marker each km or mile).
- Save opens the run's page with 'Run saved.' and 'Private to you. Drawn from your own GPS points…'.
- No sharing control exists.
- The run is in history and in the weekly totals.
- After deleting, the run is gone from history and from the totals. Its route is removed (checked in DT-EXP-03).

**It has failed if:** The run is not saved, or is missing from history or totals. A sharing control appears. The blue indicator stays on after Finish. After deleting, the run or its totals are still there.

**Evidence to keep:** Screenshots DT-GPS-13-a.png (dialog), DT-GPS-13-b.png (review), DT-GPS-13-c.png (saved run page), DT-GPS-13-d.png (history after delete). Write down the distance and the totals before and after.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Outdoor route accuracy

### DT-ROUTE-01

**Running track, 4 laps in lane 1, screen on**

- Priority: **High**. GPS distance or pace is wrong, but the run is still saved. That is a core feature not working, with no data or money lost. If the finished run disappears after Finish, raise it to S1 (critical).
- Platform: iOS. Payment: No payment. Second device or account: No. A stopwatch is needed.. About 25 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Signed in as account A with Pro. Pro comes from the sandbox purchase in DT-IAP-02, so run DT-IAP-01 and 02 first. If Pro is not available, use account W and say so, or mark Blocked. Check Precise Location is on: Settings > Narrow Gate Fitness > Location (on iOS 18: Settings > Apps > Narrow Gate Fitness > Location). Go to a standard 400 m track. Bring a stopwatch (a watch is fine). Use the same iPhone for every DT-ROUTE test. Fill in the build table first: build number, deployed commit, iPhone model and iOS version.

**Steps**

1. Stand on the start line of lane 1 of a 400 m track. 4 laps = 1,600 m.
2. Open the app. Tap Run, then Outdoor run, then Start run.
3. Wait until the badge changes from 'Waiting for GPS' to 'Recording'.
4. Write down the Time shown on screen at that moment. This number is T0.
5. Start your stopwatch.
6. Run or walk 4 laps in lane 1. Keep the screen on the whole time. Do not lock the phone.
7. Stop the stopwatch exactly on the line.
8. Tap Finish, then tap Finish again to confirm.
9. Screenshot the review screen.
10. Screenshot the map, the splits and the GPS details.
11. In Actual result, write: reference distance (1,600 m, lane 1), app distance, error in %, stopwatch time, Moving time, T0, the GPS details 'Readings used', 'Ignored' and 'Signal gaps', and the units (km or mi).
12. Work out pace. Reference pace = stopwatch time / 1.6 km. App pace = (Moving time minus T0) / app distance. Write down both.

**Expected result**

- Distance is between 1,568 and 1,632 m (1.57 to 1.63 km, or 0.97 to 1.01 mi).
- App pace is within 2% of the reference pace.
- The map traces the oval with no spikes.
- GPS details shows Signal gaps 'None'.
- In km: one split, at 1 km. In miles: no splits at all, because 1,600 m is just under a mile (1,609 m).

**It has failed if:** Distance below 1,568 m or above 1,632 m. Pace more than 2% off. Spikes or jumps off the oval on the map. Signal gaps not 'None'. A mile split appears in imperial, or the 1 km split is missing in metric. The app crashes, or the run is missing after Finish (that is S1).

**Evidence to keep:** Screenshots DT-ROUTE-01-a.png (review), -b (map), -c (splits), -d (GPS details). Write all the numbers in Actual result so they can be compared without the screenshots. Store the files in a private folder outside the repository, because the map shows where you were.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-ROUTE-02

**Running track, screen locked the whole time**

- Priority: **High**. A gap while the screen is locked gives a wrong distance for a saved run. That is a core GPS feature failing. The source lists 'Locked-screen GPS leaves a gap' as S2. A lost run would be critical.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 25 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Same as DT-ROUTE-01: account A with Pro, Precise Location on, a 400 m track, a stopwatch. Run DT-ROUTE-01 first so you can compare the two results.

**Steps**

1. Stand on the start line of lane 1.
2. Open the app. Tap Run, then Outdoor run, then Start run.
3. Wait until the badge shows 'Recording'. Write down the Time shown (T0).
4. Start your stopwatch.
5. Press the side button to lock the phone straight away.
6. Run or walk 4 laps in lane 1. Do not unlock the phone.
7. On the finish line, stop the stopwatch, then unlock the phone.
8. Tap Finish, then Finish again.
9. Screenshot the review, the map, the splits and the GPS details.
10. Write the same numbers as in DT-ROUTE-01 in Actual result.
11. Write down how far this distance is from the DT-ROUTE-01 distance.

**Expected result**

- Distance is between 1,568 and 1,632 m, the same tolerance as DT-ROUTE-01.
- The map shows the full oval, with no gap and no straight jump across the track.

**It has failed if:** A gap in the track, or a straight line cutting across part of the oval. Distance outside 1,568 to 1,632 m. Recording stopped while locked. The run is missing after Finish (S1).

**Evidence to keep:** Screenshots DT-ROUTE-02-a.png onward (review, map, splits, GPS details). All numbers in Actual result, plus the difference from DT-ROUTE-01. Keep files outside the repository.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-ROUTE-03

**Measured road route, about 5 km**

- Priority: **High**. Wrong distance, pace or splits on a saved run is a core feature not working. No data or money is lost unless the run itself disappears (then critical).
- Platform: iOS. Payment: No payment. Second device or account: No. A map tool or certified course is needed for the reference distance.. About 50 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Account A with Pro, Precise Location on. A certified 5 km course, or a road route measured with a map tool. Write down the tool and the measured length. Pick a route with mostly open sky. Bring a stopwatch.

**Steps**

1. Stand at the start of the measured route.
2. Open the app. Tap Run, then Outdoor run, then Start run.
3. Wait for 'Recording'. Write down the Time shown (T0).
4. Start your stopwatch.
5. Run or walk the route with the screen on.
6. Each time a split appears, take a screenshot. (Or screenshot the splits list at the end.)
7. At the end, stop the stopwatch.
8. Tap Finish, then Finish again.
9. Screenshot the review, the map, the splits and the GPS details.
10. Write in Actual result: reference distance and its source, app distance, error %, stopwatch time, Moving time, T0, Readings used, Ignored, Signal gaps, units.
11. Work out pace: reference pace = stopwatch time / reference distance; app pace = (Moving time minus T0) / app distance.

**Expected result**

- Distance within 3% of the reference. For exactly 5.00 km that is 4.85 to 5.15 km.
- App pace within 3% of the reference pace.
- A split at each km (5 splits) or each mile (3 splits), each with its time.

**It has failed if:** Distance more than 3% off. Pace more than 3% off. Splits missing or without times. The run is missing after Finish (S1).

**Evidence to keep:** Screenshots DT-ROUTE-03-a.png onward (each split, review, map, GPS details). Numbers and the map tool name in Actual result. Keep files outside the repository.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-ROUTE-04

**City walk among tall buildings, with a 2-minute stop**

- Priority: **High**. Stops at crossings among buildings are common for city users. Extra distance while standing, or a big error, is a core GPS feature failing on a saved walk. No data is lost unless the walk disappears.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 35 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Account A with Pro (needed for live GPS recording), Precise Location on. A route of about 1.5 km among tall buildings, with two road crossings. Measure its length on a map and write it down.

**Steps**

1. Stand at the start of the city route.
2. Open the app. Tap Run, then Outdoor walk, then Start walk.
3. Wait until the badge shows 'Recording'.
4. Walk the route.
5. At one road crossing, write down the Distance on screen, then stand still for 2 minutes.
6. At the end of the 2 minutes, write down the Distance again, then keep walking.
7. Screenshot any hint that appears on screen during the walk.
8. At the end of the route, tap Finish and go to the review.
9. Screenshot the review and the GPS details.
10. Write the usual numbers in Actual result, plus the Distance before and after the stop, and the text of any hints.

**Expected result**

- Distance within 8% of the map measurement.
- The 2-minute stop adds less than 20 m.
- Hints may appear, such as 'The GPS signal is weak here…' or 'Several readings jumped away from your route and were ignored (tall buildings or trees reflect GPS signals).' Record them; they are not a fail.

**It has failed if:** Distance more than 8% off. The stop adds 20 m or more. The walk is missing after Finish (S1).

**Evidence to keep:** Screenshots DT-ROUTE-04-a.png onward (hints, review, GPS details). Distance before and after the stop in Actual result. Keep files outside the repository.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-ROUTE-05

**Standing still for 10 minutes**

- Priority: **High**. Phantom distance while standing still makes every saved workout wrong. Core GPS feature, but no data or money is lost.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 15 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Account A with Pro, Precise Location on. Outdoors with open sky. A watch or timer for 10 minutes.

**Steps**

1. Go outdoors to a spot with open sky.
2. Open the app. Tap Run, then Outdoor walk, then Start walk.
3. Wait for 'Recording'. Write down the Distance shown.
4. Stand still for 10 minutes, holding the phone.
5. After 10 minutes, screenshot the Distance.
6. Open GPS details and screenshot it.
7. Discard the walk (do not save it).

**Expected result**

- Distance is less than 25 m after 10 minutes.
- GPS details 'Readings used' mentions readings 'while standing still, no distance'.

**It has failed if:** Distance of 25 m or more after 10 minutes. No mention of standing-still readings in GPS details. Distance keeps climbing while you stand.

**Evidence to keep:** Screenshots DT-ROUTE-05-a.png (Distance at 10 min) and -b (GPS details). Start and end Distance in Actual result. Keep files outside the repository.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-ROUTE-06

**Tunnel or underpass**

- Priority: **Medium**. Tunnels are a less common path. A wrong gap note or missing warning is degraded behaviour; the rest of the route still records. A lost run would still be critical.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 25 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Account A with Pro, Precise Location on. A tunnel or underpass that takes at least 30 seconds on foot, on a measured route. Write down the tunnel length and the full route length. A watch to note times.

**Steps**

1. Stand on the route before the tunnel.
2. Open the app. Start a run or walk (Run, then Outdoor run or Outdoor walk, then Start).
3. Wait for 'Recording'.
4. Walk or run into the tunnel with the screen on.
5. Note the time when a warning appears. Screenshot it.
6. Note the time when the warning disappears after you come out.
7. Keep going for 2 more minutes.
8. Tap Finish and go to the review.
9. Screenshot the gap note on the review, the map and the GPS details.
10. If no warning appeared at all, write down the accuracy values shown while in the tunnel.

**Expected result**

- About 15 seconds after the last good GPS reading, the warning shows: 'GPS signal lost. Time keeps running; no distance is added until the signal returns.'
- The time keeps running during the warning.
- When the signal returns, the warning goes away and a new line starts on the map.
- Review shows: 'The signal dropped 1 time; no distance was added for those stretches (about N m in a straight line).'
- GPS details shows 'Signal gaps 1 (≈N m straight-line not counted)'.
- The map shows a dashed 'not counted' join across the tunnel.
- Total distance is about the reference minus the tunnel length.
- If iOS keeps reporting positions in a short underpass, no gap may appear. Record the accuracy values instead.

**It has failed if:** The clock stops in the tunnel. Distance is added across the tunnel. The warning never goes away after you come out. No gap note or dashed join when a gap clearly happened. The app crashes or the run is lost (S1).

**Evidence to keep:** Screenshots DT-ROUTE-06-a.png onward (warning, review gap note, map, GPS details). Times the warning appeared and disappeared, and the tunnel length, in Actual result. Keep files outside the repository.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-ROUTE-07

**Under tree cover**

- Priority: **Medium**. Less common path with no documented tolerance yet. A wrong distance is degraded behaviour on a saved run.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 20 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, outdoors with a clear view of the sky. Record the model: GPS and battery results differ between phones.

**Before you start.** Account A with Pro, Precise Location on. A measured path of at least 1 km under trees. Write down how it was measured. A stopwatch.

**Steps**

1. Stand at the start of the tree-covered path.
2. Open the app. Tap Run, then Outdoor run, then Start run.
3. Wait for 'Recording'. Write down T0 (the Time shown).
4. Start your stopwatch.
5. Run or walk the path with the screen on. Screenshot each split as it appears.
6. Stop the stopwatch at the end.
7. Tap Finish, then Finish again.
8. Screenshot the review, map, splits, GPS details and any hint shown.
9. Write the usual numbers in Actual result. Say that you used ±3% as a provisional pass mark.

**Expected result**

- No tolerance is documented for trees. Use ±3% of the measured length as a provisional pass mark.
- For comparison, simulated traces read about +2.8% on average (+4.4% worst).
- Any hints shown are recorded.

**It has failed if:** Distance more than 3% off (provisional). Large spikes off the path on the map. The run is lost (S1).

**Evidence to keep:** Screenshots DT-ROUTE-07-a.png onward. Numbers and hints in Actual result, with a note that the pass mark is provisional. Keep files outside the repository.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Native barcode scanning

### DT-SCAN-01

**First scan: camera prompt and a known product**

- Priority: **Critical**. This is the first camera use. A crash when the camera opens is S1 in the source. App Review checks the camera permission prompt and its purpose text.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Fresh install: delete the app, then reinstall it from TestFlight, so the camera has never been asked. If the prompt still does not appear, use Settings > General > Transfer or Reset iPhone > Reset > Reset Location & Privacy. Sign in. Any plan works. Have product 1 (an EAN-13 barcode in Open Food Facts) and its digits written down. Note: DT-CAM-01 and DT-CAM-02 also need a never-asked camera, so reinstall before each.

**Steps**

1. Open the app and tap Food.
2. Tap Scan a product.
3. Tap Scan barcode.
4. When the iOS camera prompt appears, take a screenshot.
5. Tap Allow (or OK).
6. Point the camera at product 1's barcode.
7. Note how many seconds it takes to read.
8. Screenshot the product page.

**Expected result**

- The iOS camera prompt says: 'Narrow Gate Fitness uses the camera to scan food barcodes, to photograph meals and food labels for nutrition estimates you confirm (these photos are sent to our AI provider for analysis and not stored), and to take progress and Body Scan photos, which are stored privately for you only.' (This text changed on 13 December 2026; see docs/app-store/README.md.)
- A full-screen scanner opens with 'Line up the barcode on the package' and a cancel control.
- On a read: a haptic tap, then 'Looking up <code>…'.
- The product page opens with the product's name, and the brand or quantity matching the package.
- The page has 'Add to Food Diary'.

**It has failed if:** The app crashes when the camera opens (S1). No prompt, or a different prompt text. A second 'website wants to use the camera' prompt. The scanner never reads. The wrong product opens.

**Evidence to keep:** Screenshots DT-SCAN-01-a.png (prompt), -b (scanner), -c (product page). Write the read time in seconds in Actual result. A screen recording of the whole flow is helpful.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SCAN-02

**Several known products and barcode formats**

- Priority: **High**. If a barcode format is misread, scanning does not work for those products. Core feature, no data or money lost.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Camera allowed. Products 1 to 3: one EAN-13, one UPC-A, one EAN-8 if you can find one. Digits written down.

**Steps**

1. Open the app. Tap Food, then Scan a product.
2. Tap Scan barcode and scan product 1.
3. Screenshot the product page.
4. Go back.
5. Repeat for product 2 (UPC-A).
6. Repeat for product 3 (EAN-8, if you have one).
7. For each product, write down the code the app used next to the printed digits.

**Expected result**

- Each product page shows the right product.
- The code the app used matches the printed digits. Check the UPC-A one carefully.

**It has failed if:** Wrong product shown. Code used differs from the printed digits in a way that gives a different product. A format is refused or never reads.

**Evidence to keep:** One screenshot per product: DT-SCAN-02-a.png, -b, -c. Printed digits and the code the app used, side by side, in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SCAN-03

**Scan into the food diary and log it**

- Priority: **Critical**. This saves a food diary entry. If the entry is not saved, or saved with wrong values, member data is lost or corrupted.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Camera allowed. Product 1 at hand. Signed in.

**Steps**

1. Open the app. Tap Food.
2. Tap Add food.
3. Tap the Scan tab.
4. Tap Scan barcode and scan product 1.
5. Screenshot the 'How much?' step.
6. Choose an amount.
7. Choose the meal.
8. Tap Log food.
9. Look at the diary and screenshot the entry.

**Expected result**

- When the product is found, the dialog goes straight to 'How much?' for that product.
- Open Food Facts attribution is shown.
- After Log food, the entry appears in the meal you chose, with its name and calories.

**It has failed if:** The dialog does not move to 'How much?'. Wrong product. After Log food the entry is missing, in the wrong meal, or has the wrong name or calories.

**Evidence to keep:** Screenshots DT-SCAN-03-a.png ('How much?'), -b (diary entry). Write the amount and meal you chose in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SCAN-04

**Unknown product**

- Priority: **High**. Many store-label items are not in the database. If the app invents nutrition data or offers no way forward, the scanning feature fails for these items.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Camera allowed. An item whose barcode is not in Open Food Facts (for example a store's own in-store label).

**Steps**

1. Open the app. Tap Food, then Scan a product.
2. Tap Scan barcode and scan the item.
3. Screenshot the page.
4. Go back. Tap Add food, then the Scan tab.
5. Tap Scan barcode and scan the same item.
6. Screenshot the message.
7. Tap Enter it manually.
8. Screenshot the manual entry screen.

**Expected result**

- Scan a product shows the title 'Product not found' and: 'Barcode N isn't in Open Food Facts yet, so there's nothing to show, and nothing is guessed. You can log it yourself from the food diary using the label.' with 'Go to the food diary'.
- The diary scan shows 'Barcode N isn't in Open Food Facts yet.' with Enter it manually and Scan another.
- Enter it manually opens manual entry.
- Nothing is invented.
- (If the product is found but has no nutrition, the message is: 'We found the product but it has no nutrition info — enter it manually from the label.')

**It has failed if:** A made-up product or made-up nutrition values. No 'Enter it manually' option. A crash or blank page.

**Evidence to keep:** Screenshots DT-SCAN-04-a.png (Product not found), -b (diary message), -c (manual entry).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SCAN-05

**Damaged, curved and badly lit barcodes**

- Priority: **Medium**. Damaged or dim barcodes are a less common path, and typing the digits is a workaround. A wrong product would be serious, but the product page shows the name before anything is logged.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 25 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Camera allowed. A creased barcode, a curved one (a can or bottle), a glossy one. A dim room. A stopwatch.

**Steps**

1. In normal light, open Food, then Scan a product.
2. Tap Scan barcode and aim at the creased barcode. Time the attempt. Give up after 20 seconds and tap cancel.
3. Repeat until you have tried it 3 times.
4. Do the same 3 times each for the curved and the glossy barcode.
5. Go to the dim room and repeat all three barcodes, 3 times each.
6. Look at the scanner screen for a light (torch) button and note whether there is one.
7. Write down each attempt: time, and whether it read the right product, read nothing, or showed a message.

**Expected result**

- Each attempt either reads the correct product or reads nothing.
- Never a wrong product.
- A code that fails the check digit is refused with: 'That code (…) isn't a food product barcode (EAN or UPC). Try again or type the numbers.'
- No read-time target exists. Record times and the success rate.
- The app uses the first code the system scanner returns.

**It has failed if:** Any attempt opens the wrong product. A crash.

**Evidence to keep:** A screen recording or screenshots DT-SCAN-05-a.png onward. A table of attempts (barcode, light, time, result) in Actual result, and whether a torch was offered.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SCAN-06

**A code that isn't a food barcode**

- Priority: **Low**. Rare edge case. The expected result is only a clear message.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 3 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Camera allowed. A QR code, or a Code 128 shipping label.

**Steps**

1. Open the app. Tap Food, then Scan a product.
2. Tap Scan barcode.
3. Point the camera at the QR code.
4. Screenshot the message.

**Expected result**

- The message reads: 'That code (<what the code contains>) isn't a food product barcode (EAN or UPC). Try again or type the numbers.'
- No lookup is made.
- The message shows the code's whole content. Record it if it is long or a web address.

**It has failed if:** A lookup or product page opens. The app opens the web address in the QR code. A crash.

**Evidence to keep:** Screenshot DT-SCAN-06-a.png. Write the message text in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SCAN-07

**Cancel the scanner**

- Priority: **Medium**. If cancel breaks the scanner, typing the barcode is a workaround. Degraded behaviour.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 3 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Camera allowed.

**Steps**

1. Open the app. Tap Food, then Scan a product.
2. Tap Scan barcode.
3. Tap the scanner's cancel control.
4. Screenshot the screen.
5. Tap Scan barcode again and check the scanner opens.

**Expected result**

- 'Scan cancelled.' appears under the button.
- Nothing is looked up.
- Scan barcode works again.

**It has failed if:** No message, an error message, or a lookup after cancel. The scanner does not open the second time. The app freezes.

**Evidence to keep:** Screenshot DT-SCAN-07-a.png ('Scan cancelled.') and -b (scanner open again).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SCAN-08

**Camera refused, then allowed**

- Priority: **Critical**. A crash or dead end after the user refuses the camera is a common App Review rejection. The source lists a camera crash as S1.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Camera refused. Either reinstall from TestFlight and tap Don't Allow at the first camera prompt, or go to Settings > Narrow Gate Fitness > Camera and turn it off (on iOS 18: Settings > Apps > Narrow Gate Fitness). Product 1's digits written down. Online.

**Steps**

1. Open the app. Tap Food, then Scan a product.
2. Tap Scan barcode.
3. Screenshot the message.
4. Tap Type the barcode instead.
5. Type product 1's digits and tap Look up.
6. Screenshot the product page.
7. Leave the app. Open Settings > Narrow Gate Fitness and turn Camera on.
8. Go back to the app. Tap Scan barcode.
9. Scan product 1.

**Expected result**

- Step 1 shows: 'Camera access is turned off for Narrow Gate. Allow it in your phone's Settings for this app, then try again.' If instead it shows 'The scanner couldn't start. Try again or type the barcode.', record which one.
- There is no in-app button to Settings for the camera.
- Typing the digits opens the product page.
- After turning the camera on, the scanner opens and reads.

**It has failed if:** The app crashes. No message, or a blank screen. Typed lookup does not work. The scanner still does not open after turning the camera on.

**Evidence to keep:** Screenshots DT-SCAN-08-a.png (message), -b (typed lookup), -c (scanner working). Write which message appeared in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SCAN-09

**Scanning with no network**

- Priority: **Medium**. Scanning offline is a less common path, and reconnecting is the workaround. Degraded behaviour if the message is wrong.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 8 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Online, signed in, camera allowed. Product 1 at hand.

**Steps**

1. Open the app and go to the Food tab. Let it load.
2. Turn on airplane mode in Control Center. Make sure Wi-Fi is off too.
3. Tap Add food, then the Scan tab. Tap Scan barcode and scan product 1.
4. Screenshot the message.
5. Turn airplane mode off.
6. Tap Try again. Screenshot the result.
7. Turn airplane mode on again.
8. Go to Scan a product. Tap Scan barcode and scan product 1.
9. Screenshot what appears.
10. Turn airplane mode off. Tap Try again if it is shown.

**Expected result**

- Diary scan offline: 'You're offline. Connect to the internet to look up products.' with Try again and Enter it manually.
- After reconnecting, Try again finds the product.
- Scan a product offline: expect the 'You're offline' page (with Try again) or an error page. Record which.
- Try again brings the app back once online.

**It has failed if:** The app crashes or hangs. A blank white screen with no way back. A wrong or made-up product. Try again does not recover after reconnecting.

**Evidence to keep:** Screenshots DT-SCAN-09-a.png (diary offline), -b (after Try again), -c (Scan a product offline), -d (recovered). Write which page appeared in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SCAN-10

**Typing the barcode when a scan fails**

- Priority: **Medium**. This is the fallback when scanning fails. If it breaks, scanning still works for most products.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Online. Product 1's digits written down.

**Steps**

1. Open the app. Tap Food, then Scan a product.
2. Tap Type the barcode instead.
3. Type product 1's digits with the last digit changed. Tap Look up. Screenshot the message.
4. Clear the box. Type 11 digits. Tap Look up. Screenshot.
5. Clear the box. Type some letters. Tap Look up. Screenshot.
6. Clear the box. Type product 1's correct digits. Tap Look up. Screenshot.

**Expected result**

- Last digit changed: 'That barcode's check digit doesn't match — re-check the digits.'
- 11 digits: 'Enter all 8, 12 or 13 digits under the barcode.'
- Letters: 'Barcodes contain digits only.' (Only spaces and dashes are removed before checking.)
- Correct digits: the same product page as scanning.

**It has failed if:** A wrong digit opens a product. No message, or the wrong message. The correct digits do not open the product page.

**Evidence to keep:** Screenshots DT-SCAN-10-a.png to -d, one per input.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Camera permissions

### DT-CAM-01

**First camera use through Body Scan**

- Priority: **Critical**. A crash when the camera opens is S1 in the source. Wrong permission prompts (an extra web prompt or a microphone prompt) are a common App Review issue. Body Scan photos are private member data.
- Platform: iOS. Payment: No payment. Second device or account: No. Needs account A with Pro.. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Fresh install: delete the app and reinstall from TestFlight so the camera has never been asked (or Settings > General > Transfer or Reset iPhone > Reset > Reset Location & Privacy). Signed in as account A with Pro. Pro comes from the sandbox purchase in DT-IAP-02, done earlier. No purchase is made in this test. Stand where your whole body fits in the frame.

**Steps**

1. Open the app. Tap Home, then My Progress, then Body Scan.
2. Read the consent card and accept it.
3. Start a new scan.
4. On the front step, tap Open camera.
5. Screenshot the camera prompt. Tap Allow.
6. Check that a live preview with a head-to-feet outline appears.
7. Tilt the phone forward and back. Watch the level badge. Screenshot it.
8. Turn on the 10-second timer and take the front photo.
9. Tap Retake. Check the camera comes back.
10. Take the front photo again. Tap Use this photo.
11. Take the side photo.
12. Skip the rear photo (it is optional).
13. Either leave without saving or save. Write down which you did.

**Expected result**

- One iOS camera prompt, with the same text as in DT-SCAN-01.
- No second 'website wants to use the camera' prompt.
- No microphone prompt.
- A live preview with the head-to-feet outline.
- The level badge shows 'Phone is upright' or 'Tilt the phone upright (N°)', with no motion permission prompt.
- The timer counts down 10 seconds and takes the photo.
- Retake returns to the camera.
- The rear photo is optional.

**It has failed if:** The app crashes (S1). Two camera prompts, a microphone prompt or a motion prompt. No preview. The level badge never changes. The timer does not take the photo. Retake does not work. The scan cannot continue without a rear photo.

**Evidence to keep:** Screen recording DT-CAM-01-a.mov of the whole flow, plus screenshots -b (prompt) and -c (level badge). Keep files outside the repository: they show your body. Write whether you saved or left without saving.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-CAM-02

**First camera use through a progress photo**

- Priority: **Critical**. A crash on first camera use is S1. Progress photos are private member data, and the permission prompt is checked by App Review.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Fresh install again: delete and reinstall from TestFlight so the camera has never been asked. Signed in as account A. Any plan works.

**Steps**

1. Open the app. Tap Home, then My Progress, then Overview.
2. Find Progress photos and tap Add photo.
3. Tap 'Take or choose a photo'.
4. Screenshot the menu iOS shows.
5. Choose the camera option.
6. Screenshot the camera prompt. Tap Allow.
7. Take a photo and confirm it.
8. Screenshot the dialog with the preview.

**Expected result**

- iOS shows a menu with the camera and the photo library (the exact items are iOS's own).
- The camera prompt appears once, with the same text as in DT-SCAN-01.
- The photo appears as the preview in the dialog, with 'Tap to change'.

**It has failed if:** The app crashes (S1). No menu. More than one camera prompt. The photo does not appear as the preview.

**Evidence to keep:** Screenshots DT-CAM-02-a.png (menu), -b (prompt), -c (preview). Keep files outside the repository.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-CAM-03

**One permission for every camera feature**

- Priority: **Medium**. Extra camera prompts are annoying but every feature can still be used. Degraded behaviour with a workaround.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Camera already allowed once (after DT-CAM-01 or DT-CAM-02). Account A with Pro. Meal photo also needs the AI data consent and the meal-photo consent; accept them when asked.

**Steps**

1. Open the app. Tap Food, then Scan a product, then Scan barcode. Cancel.
2. Go to My Progress, then Body Scan. Start a scan and tap Open camera. Leave.
3. Go to Food, then Meal photo. Tap Take a photo. Cancel.
4. Go to My Progress, Overview, Progress photos, Add photo. Choose the camera option. Cancel.
5. Watch for any camera prompt during these steps.
6. Leave the app. Open Settings > Narrow Gate Fitness.
7. Screenshot the Settings page.

**Expected result**

- No more camera prompts in any feature.
- Settings shows Camera turned on.

**It has failed if:** Any camera prompt appears again. A web 'wants to use the camera' prompt. Settings shows Camera off. Any feature fails to open the camera.

**Evidence to keep:** Screen recording DT-CAM-03-a.mov across the four features, and screenshot DT-CAM-03-b.png of Settings.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-CAM-04

**Camera refused: every feature**

- Priority: **Critical**. A crash when the camera is refused is a common App Review rejection. The source says 'The app never crashes' is part of the pass.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Camera refused: reinstall from TestFlight and tap Don't Allow at the first camera prompt, or Settings > Narrow Gate Fitness > Camera off. Account A with Pro. Meal photo consents accepted. Some photos in the library.

**Steps**

1. Open the app. Tap Food, then Scan a product, then Scan barcode. Screenshot the message.
2. Go to My Progress, then Body Scan. Start a scan and tap Open camera. Screenshot the message.
3. Tap Upload a photo. Pick a photo. Check it appears.
4. Go to Food, then Meal photo. Tap Take a photo. Screenshot what iOS does.
5. Tap Choose from library. Pick a photo. Check it appears.
6. Go to My Progress, Overview, Progress photos, Add photo. Choose the camera option. Screenshot what iOS does.
7. Choose the photo library option. Pick a photo. Check it appears.

**Expected result**

- Barcode: 'Camera access is turned off for Narrow Gate. Allow it in your phone's Settings for this app, then try again.'
- Body Scan: 'Camera permission is off. Allow the camera in your browser or phone settings, or upload a photo instead.' Upload a photo works.
- Meal photo and progress photo camera: what iOS does is not set by the app's code. Record it.
- Choose from library still works for meal photo and progress photo.
- The app never crashes.

**It has failed if:** The app crashes at any step (S1). Blank screen or freeze. Upload or library options do not work. Wrong or missing message on barcode or Body Scan.

**Evidence to keep:** Screen recording DT-CAM-04-a.mov of all four features, plus screenshots of each message (-b onward). Describe what iOS did for meal photo and progress photo in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-CAM-05

**Camera allowed again in Settings**

- Priority: **High**. If turning the camera back on does not work, the camera features stay broken. The only workaround is reinstalling, which wipes local drafts and sign-in.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Run straight after DT-CAM-04, with the camera still refused. Account A with Pro.

**Steps**

1. Leave the app. Open Settings > Narrow Gate Fitness.
2. Turn Camera on.
3. Go back to the app. Note whether the app restarted (for example, it shows the start screen again).
4. Tap Food, Scan a product, Scan barcode. Check the scanner opens.
5. Go to Body Scan. Tap Open camera. Check the preview appears.
6. Go to Meal photo. Tap Take a photo. Check the camera opens.
7. Go to Progress photos, Add photo, camera option. Check the camera opens.

**Expected result**

- Every camera feature works without reinstalling.
- You record whether the app restarted after the change.

**It has failed if:** Any feature still says the camera is off. A crash after returning from Settings. You have to reinstall to get the camera back.

**Evidence to keep:** Screen recording DT-CAM-05-a.mov of the four features working. Write whether the app restarted in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-CAM-06

**Photo library: no permission prompt, no "limited" access**

- Priority: **Critical**. The source says a crash when opening the library is S1: the app has no photo-library usage text, so iOS would end it if it asked for access. App Review would reject that.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Some photos in the iPhone library, including one HEIC photo taken with the iPhone camera (the normal camera format). Account A with Pro, because Meal photo and Body Scan need Pro. Meal photo consents accepted.

**Steps**

1. Open the app. Go to My Progress, Overview, Progress photos, Add photo. Choose the photo library option. Pick a photo.
2. Check the photo appears as a preview. Screenshot it.
3. Go to Food, then Meal photo. Tap Choose from library. Pick a photo. Screenshot the preview.
4. Go to Body Scan. Tap Upload a photo. Pick the HEIC photo. Screenshot the preview.
5. Leave the app. Open Settings > Narrow Gate Fitness.
6. Write down every row shown there. Screenshot it.

**Expected result**

- No photo-library permission prompt at any point.
- No 'Limited Access' or 'Select Photos' choice at any point.
- Every picked photo appears as a preview.
- Settings shows no Photos row.

**It has failed if:** The app crashes when the library opens (S1). A photo-library prompt or 'Select Photos' choice appears. A picked photo does not show. Settings shows a Photos row.

**Evidence to keep:** Screen recording DT-CAM-06-a.mov of the three pickers, screenshots of each preview, and DT-CAM-06-b.png of Settings. List the Settings rows in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Apple Health steps and sleep

### DT-HEALTH-01

**Steps: first sync and the Health sheet**

- Priority: **High**. First Steps sync is a core feature. If it fails, steps are missing, but no data, money or privacy is lost. If tapping Sync crashes the app, log it as S1.
- Platform: iOS. Payment: No payment. Second device or account: No. Steps data in Apple Health is required.. About 5 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, each with at least a week of steps in Apple Health.

**Before you start.** Use the main iPhone. The Health app must have steps for the last 7 days. Sign in as account A. Health access must never have been asked for on this install. If it has, delete the app, reinstall it from TestFlight and sign in again. Write the TestFlight build number and the deployed commit in the run sheet.

**Steps**

1. Open the Narrow Gate Fitness app.
2. From Home, tap My Progress.
3. Find the Steps card.
4. Tap Sync Apple Health and watch the button text.
5. When the Apple Health sheet appears, take a screenshot (press the side button and volume up together).
6. On the sheet, turn on Steps.
7. Tap Allow.
8. Take a screenshot of the Steps card and the message that appears.

**Expected result**

- While working, the button says "Syncing…".
- The Health sheet asks to READ Steps only. There are no rows asking to write data.
- The sheet shows the text "Narrow Gate Fitness reads your steps, sleep (time asleep and sleep stages) and overnight heart rate…".
- A message says "Synced N days from Apple Health." N is the number of days with steps in the last 7.
- The ring shows today's steps with "· Apple Health".
- The Last 7 days bars are filled in.

**It has failed if:** The app crashes or freezes. No Health sheet appears on a first-ever request. The sheet asks to write (share) data, or asks for types other than Steps. There is no "Synced" message, or N does not match the days that have steps. The ring or bars stay empty.

**Evidence to keep:** Screenshots DT-HEALTH-01-a.png (Health sheet) and DT-HEALTH-01-b.png (card and message). Write down N and today's step number.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-HEALTH-02

**Steps match the Health app**

- Priority: **High**. Wrong step totals are a core-feature accuracy problem. The data is still saved, and no money or privacy is at stake.
- Platform: iOS. Payment: No payment. Second device or account: A computer with a web browser to download and read the export.. About 20 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, each with at least a week of steps in Apple Health. A computer with a web browser is also needed.

**Before you start.** Do DT-HEALTH-01 first. You need a computer with a web browser so you can open the data download (Profile → Download my data) and read the daily_steps rows. If reading the file is hard, ask the owner for help.

**Steps**

1. In the app, go to My Progress and find the Steps card.
2. Tap Sync Apple Health.
3. Write down today's number on the card.
4. Open the Health app.
5. Open Steps.
6. Tap D (day) and write down today's total.
7. Swipe back one day at a time and write down the total for each of the previous 6 days.
8. On the computer, sign in to the website as A.
9. Go to Profile and click Download my data.
10. Open the downloaded file and find the daily_steps rows. Write down the number and the source for each day.

**Expected result**

- Today's number on the card equals the Health app's total for today. Steps taken after the sync are allowed for.
- Each daily_steps row equals the Health app's total for that date.
- Each row has source "apple_health".
- Days with no steps have no row.

**It has failed if:** A day's total is different from the Health app (apart from steps taken after the sync). A day is missing or appears twice. The source is not apple_health. A day with no steps has a row.

**Evidence to keep:** DT-HEALTH-02-a.png (card), DT-HEALTH-02-b.png (Health app day views), and the export file saved as DT-HEALTH-02-c.json outside the repo. Put a table of the 7 day totals (app and Health) in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-HEALTH-03

**A hand entry, then a sync**

- Priority: **High**. This checks the rule that a synced day replaces a hand entry. If it goes wrong, the day's saved step count or its label is wrong, but nothing is lost beyond the designed overwrite.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 5 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, each with at least a week of steps in Apple Health.

**Before you start.** Steps must be allowed (DT-HEALTH-01 done). Signed in as A. Know today's step total in the Health app.

**Steps**

1. Open My Progress and find the Steps card.
2. Enter a step number for today that is clearly different from Health's (for example, Health's number plus 5,000).
3. Save the entry.
4. Read the label under the number and take a screenshot.
5. Tap Sync Apple Health.
6. Read the number and the label again and take a screenshot.

**Expected result**

- After you save by hand, the label says "Entered by hand".
- After the sync, today's number is Health's number and the label says "Apple Health". This replacement is by design.

**It has failed if:** The label is wrong at either stage. After the sync, the hand number stays, or today shows two values. The sync crashes, or today's steps vanish.

**Evidence to keep:** DT-HEALTH-03-a.png (after hand entry), DT-HEALTH-03-b.png (after sync). Write both numbers in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-HEALTH-04

**Steps access turned off**

- Priority: **Critical**. This is a permission-refusal path. A crash is a common App Review rejection, and previously synced days must not be lost.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 5 minutes.
- Device and iOS: Both test iPhones (iOS 16 or 17, and iOS 26), TestFlight build, each with at least a week of steps in Apple Health.

**Before you start.** Steps must have been synced at least once. Signed in as A.

**Steps**

1. Open the Health app.
2. Tap your profile picture (top right).
3. Tap Apps (under Privacy).
4. Tap Narrow Gate Fitness.
5. Turn Steps off. Write down the exact path you used on your iOS version.
6. Open Narrow Gate Fitness and go to My Progress.
7. On the Steps card, tap Sync Apple Health.
8. Take a screenshot of the card and any message.

**Expected result**

- No Health sheet appears.
- Red text says: "No steps found — check Health > Sharing > Apps > Narrow Gate and turn on Steps."
- Days synced earlier are still shown.
- The app does not crash.
- If the path in the message is not what your Health app shows, log it as S4.

**It has failed if:** The app crashes or freezes. Earlier synced days disappear. There is no message, or a misleading one. If the message path does not match your Health app, that is a cosmetic S4 issue.

**Evidence to keep:** DT-HEALTH-04-a.png (Health app with Steps off), DT-HEALTH-04-b.png (app message). Write the Health app path you used in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-HEALTH-05

**Sleep: consent and when the Health sheet appears**

- Priority: **Critical**. Health data must not be imported before the member agrees, and the Health permission sheet must ask to read only. Health data privacy and permission scope are items App Review checks.
- Platform: iOS. Payment: No payment. Second device or account: Yes: an Apple Watch paired to the iPhone (or another app that writes sleep to Apple Health) with at least two nights recorded.. About 5 minutes.
- Device and iOS: One iPhone (either iOS version) paired with an Apple Watch, or with another app that writes sleep to Apple Health (Oura, Garmin, WHOOP). Run it on the second iPhone too if that one has a sleep source.

**Before you start.** Sleep access must never have been asked for on this install, and wellness consent must not be given yet. The iPhone needs an Apple Watch (or Oura, Garmin or WHOOP) that has at least two nights of sleep in Apple Health. Signed in as A. Have screen recording ready (Control Center).

**Steps**

1. Start a screen recording from Control Center.
2. From Home, tap My Progress.
3. Tap Sleep & Recovery.
4. Take a screenshot of the "Before you start" card.
5. Tick "I agree to store my sleep and wellness information in my account."
6. Tap Allow sleep logging.
7. Do not touch the screen for 5 seconds. Note whether the Health sheet appears by itself.
8. If no sheet appeared, tap Connect Apple Health.
9. Take a screenshot of the Health sheet.
10. Do not answer the sheet. Go straight on to DT-HEALTH-06.

**Expected result**

- After consent, a card called "Connect Apple Health" appears ("Sleep, stages and overnight heart rate, HRV and breathing from any watch or ring that writes to Apple Health…").
- The Health sheet may appear by itself right after consent, before you tap Connect. Either way is allowed. Write down which happened.
- The sheet asks to READ Sleep, Heart Rate, Heart Rate Variability and Respiratory Rate.
- There are no rows asking to write data.

**It has failed if:** Sleep data is imported, or the Health sheet appears, before the consent box is ticked. The sheet asks to write data, or lists other types. The app crashes. The Connect Apple Health card does not appear.

**Evidence to keep:** DT-HEALTH-05-a.png (Before you start card), DT-HEALTH-05-b.png (Health sheet), DT-HEALTH-05-c.mov (recording of the 5-second wait). Write in Actual result whether the sheet appeared by itself.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-HEALTH-06

**Sleep allowed, measurements refused**

- Priority: **Critical**. This is a partial permission refusal. A crash is a common App Review rejection, and the app must not invent health values it was not allowed to read.
- Platform: iOS. Payment: No payment. Second device or account: Yes: an Apple Watch or another sleep source with nights in Apple Health.. About 5 minutes.
- Device and iOS: One iPhone (either iOS version) paired with an Apple Watch, or with another app that writes sleep to Apple Health (Oura, Garmin, WHOOP). Run it on the second iPhone too if that one has a sleep source.

**Before you start.** The Health sheet from DT-HEALTH-05 must still be open. If it was closed, it may not appear again until Health access is reset (see Resetting between tests).

**Steps**

1. On the Health sheet, turn on Sleep only.
2. Leave Heart Rate, Heart Rate Variability and Respiratory Rate off.
3. Tap Allow.
4. Take a screenshot of the message and the source card.
5. Open last night's entry in the sleep list.
6. Take a screenshot of the heart rate, HRV and respiratory rate tiles.

**Expected result**

- A message says "Apple Health: N added." No "not allowed" text appears, because iOS does not tell the app about a refusal.
- Nights appear in the list.
- Last night's heart rate, HRV and respiratory rate tiles say "Not recorded". Nothing is estimated.
- The card title becomes "<device> via Apple Health" with "Last synced just now · N new".

**It has failed if:** The app crashes. No nights are imported. The measurement tiles show numbers even though access was refused. The card does not update.

**Evidence to keep:** DT-HEALTH-06-a.png (message and card), DT-HEALTH-06-b.png (last night's tiles). Write N and the device name shown in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-HEALTH-07

**All four allowed: the nights match the Health app**

- Priority: **High**. Imported sleep that does not match Health is a core-feature accuracy problem. The data is still saved, and no money or privacy is at stake.
- Platform: iOS. Payment: No payment. Second device or account: Yes: an Apple Watch or another sleep source with at least two nights in Apple Health.. About 20 minutes.
- Device and iOS: One iPhone (either iOS version) paired with an Apple Watch, or with another app that writes sleep to Apple Health (Oura, Garmin, WHOOP). Run it on the second iPhone too if that one has a sleep source.

**Before you start.** Do DT-HEALTH-06 first. Have paper or a notes app ready to write down the times.

**Steps**

1. Open the Health app.
2. Tap your profile picture, then Apps, then Narrow Gate Fitness.
3. Turn on all four: Sleep, Heart Rate, Heart Rate Variability, Respiratory Rate.
4. Open Narrow Gate Fitness and go to Sleep & Recovery.
5. Tap Sync now and read the message.
6. Open a recent night. Take a screenshot of the stage bar and the three measurement tiles.
7. Do the same for a second recent night.
8. In the Health app, open Sleep for the same two nights and tap Show More Sleep Data.
9. Write down the time asleep and each stage time.
10. In the Health app, open Heart Rate for those nights and write down the low and high values.

**Expected result**

- The message includes "N gained overnight measurements" for nights first imported without them.
- Each night shows a stage bar (light, deep, REM, awake). Apple's "Core" counts as light.
- Each night shows "Recorded by <watch name>".
- Heart rate shows "bpm average · min–max". HRV shows "ms SDNN · N readings". Respiratory rate is shown.
- Stage totals never add up to more than the time in bed, and they match the Health app (apart from rounding).
- A night recorded only by the phone shows no stages.

**It has failed if:** Stage times or asleep time differ from the Health app by more than rounding. Stages add up to more than the time in bed. Measurements still say "Not recorded" after access is allowed. The "gained overnight measurements" text is missing. The wrong recording device is named.

**Evidence to keep:** DT-HEALTH-07-a.png and -b.png (two nights in the app), DT-HEALTH-07-c.png and -d.png (the Health app's sleep and heart-rate views). Write a table comparing app and Health values in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-HEALTH-08

**Syncing again adds no duplicates**

- Priority: **Critical**. A duplicated night corrupts the member's sleep history.
- Platform: iOS. Payment: No payment. Second device or account: Yes: an Apple Watch or another sleep source (already set up).. About 5 minutes.
- Device and iOS: One iPhone (either iOS version) paired with an Apple Watch, or with another app that writes sleep to Apple Health (Oura, Garmin, WHOOP). Run it on the second iPhone too if that one has a sleep source.

**Before you start.** Do DT-HEALTH-07 first.

**Steps**

1. On the Sleep & Recovery hub, tap Sync now and read the message.
2. Tap Sync now again and read the message.
3. Pull the hub down from the top to refresh it.
4. Open the sleep history.
5. Scroll through and check that no night is listed twice.

**Expected result**

- Each sync says "Apple Health: 0 added, N already imported."
- No night appears twice in the history.

**It has failed if:** A sync says something was added when no new nights exist. Any night is listed twice in the history.

**Evidence to keep:** DT-HEALTH-08-a.png and -b.png (the two sync messages), DT-HEALTH-08-c.png (history list).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-HEALTH-09

**A night entered by hand that overlaps an imported one**

- Priority: **Critical**. A night the member typed in by hand must not be overwritten or merged, and deleting imported nights must keep hand entries. A failure here loses member data.
- Platform: iOS. Payment: No payment. Second device or account: Yes: an Apple Watch or another sleep source (already set up).. About 10 minutes.
- Device and iOS: One iPhone (either iOS version) paired with an Apple Watch, or with another app that writes sleep to Apple Health (Oura, Garmin, WHOOP). Run it on the second iPhone too if that one has a sleep source.

**Before you start.** Imported nights must exist. Check last night's sleep times in the Health app so your hand entry overlaps them.

**Steps**

1. Open Sleep & Recovery.
2. Tap Manage to open the sleep settings page.
3. Tap Delete imported entries.
4. Read the confirmation text and take a screenshot.
5. Tap Delete imported to confirm.
6. Go back to the hub. Enter a night by hand whose times overlap last night's recorded sleep, and save it.
7. On the hub, tap Sync now.
8. Read the message and take a screenshot.
9. Open the hand-entered night and check its times.

**Expected result**

- The deletion confirmation says "Entries you made yourself stay. Your phone's own health records are not touched."
- After syncing, the message includes "1 skipped (overlap an entry you made)".
- The hand entry stays exactly as entered. It is not merged.
- The other nights are imported again.

**It has failed if:** The hand entry is changed, merged or deleted. Last night is imported as well, so it appears twice. Other nights do not come back after the sync. Deleting imported entries also removes hand entries.

**Evidence to keep:** DT-HEALTH-09-a.png (confirmation), DT-HEALTH-09-b.png (sync message), DT-HEALTH-09-c.png (hand entry after sync).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-HEALTH-10

**Overnight: no background sync; sync on opening**

- Priority: **High**. Sleep not importing on opening is a core-feature failure. The member can still tap Sync now, so no data is lost.
- Platform: iOS. Payment: No payment. Second device or account: Yes: an Apple Watch (or other sleep source) worn overnight.. About 15 minutes.
- Device and iOS: One iPhone (either iOS version) paired with an Apple Watch, or with another app that writes sleep to Apple Health (Oura, Garmin, WHOOP). Run it on the second iPhone too if that one has a sleep source.

**Before you start.** Sleep must be connected. You must wear the watch overnight. This test spans an evening, a night and the next day. Hands-on time is short.

**Steps**

1. In the evening, open Sleep & Recovery and tap Sync now.
2. Force-quit the app: swipe up from the bottom edge and pause, then swipe the app's card up.
3. Go to sleep wearing the watch.
4. In the morning, open the Health app and check that last night is in Sleep.
5. Open Narrow Gate Fitness, go to Sleep & Recovery, and do not tap anything.
6. After 5 seconds, take a screenshot.
7. Later in the day, go to the Home Screen and leave the app in the background for more than 30 minutes.
8. Bring the app back to the front on the Sleep & Recovery hub and take a screenshot.

**Expected result**

- Nothing is imported while the app is closed.
- Within a couple of seconds of opening the hub, last night appears and the card shows "Last synced just now · 1 new".
- When you bring the app back after more than 30 minutes, it syncs again by itself.

**It has failed if:** Last night does not appear on opening without tapping Sync now. The card does not update. The app does not sync again after more than 30 minutes in the background. A night is imported twice.

**Evidence to keep:** DT-HEALTH-10-a.png (morning, 5 s after opening), DT-HEALTH-10-b.png (after returning from 30+ minutes). Write the times of the evening sync, the morning opening, and when you returned to the app.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-HEALTH-11

**Health access revoked**

- Priority: **Critical**. This is a permission-revocation path. A crash is a common App Review rejection, and earlier nights and steps must not be lost.
- Platform: iOS. Payment: No payment. Second device or account: Yes: sleep data from an Apple Watch or another source must already be imported.. About 5 minutes.
- Device and iOS: One iPhone (either iOS version) paired with an Apple Watch, or with another app that writes sleep to Apple Health (Oura, Garmin, WHOOP). Run it on the second iPhone too if that one has a sleep source.

**Before you start.** Sleep and steps must already be imported.

**Steps**

1. Open the Health app.
2. Tap your profile picture, then Apps, then Narrow Gate Fitness.
3. Tap Turn Off All.
4. Open Narrow Gate Fitness and go to Sleep & Recovery.
5. Tap Sync now. Read the message and take a screenshot.
6. Go to My Progress and find the Steps card.
7. Tap Sync Apple Health. Read the message and take a screenshot.
8. Check that earlier nights and step days are still shown.

**Expected result**

- Sleep shows "No sleep found in Apple Health for the last 14 days. Check Health > Sharing > Apps > Narrow Gate and turn on Sleep."
- Steps shows "No steps found — check Health > Sharing > Apps > Narrow Gate and turn on Steps."
- Earlier nights and step days are still there.
- The app does not crash.

**It has failed if:** The app crashes or freezes. Earlier nights or step days disappear. There is no message, or the wrong one.

**Evidence to keep:** DT-HEALTH-11-a.png (sleep message), DT-HEALTH-11-b.png (steps message), DT-HEALTH-11-c.png (history still present).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-HEALTH-12

**Disconnect, remove imported nights, and nothing written to Health**

- Priority: **Critical**. Removing imported data when the member asks, and never writing to Apple Health, are data and privacy requirements.
- Platform: iOS. Payment: No payment. Second device or account: Yes: imported nights from an Apple Watch or another sleep source.. About 15 minutes.
- Device and iOS: One iPhone (either iOS version) paired with an Apple Watch, or with another app that writes sleep to Apple Health (Oura, Garmin, WHOOP). Run it on the second iPhone too if that one has a sleep source.

**Before you start.** Turn Health access back on (Health app → profile picture → Apps → Narrow Gate Fitness → turn all on) and make sure nights are imported. Have at least one hand-entered night. 'Settings' in this test means the app's own sleep settings page (Manage), not the iPhone Settings app.

**Steps**

1. Open Sleep & Recovery and tap Manage.
2. Under Connected devices, tap Disconnect. Read the confirmation and take a screenshot.
3. Confirm.
4. Go back to the hub. Take a screenshot of the source card and check whether the Connect Apple Health button can be tapped.
5. Tap Manage again and tap Switch import on.
6. Go back to the hub and tap Connect Apple Health. Check that nights come back.
7. Tap Manage again and tap Disconnect and remove imported.
8. Confirm. Go back to the hub and check the nights list.
9. Open the Health app, tap Browse, then open Sleep and look at its data sources.
10. In the Health app, open Steps and look at its data sources.
11. Check that Narrow Gate Fitness is not listed as a source of any samples.

**Expected result**

- The Disconnect confirmation says "Imports stop and the connection is forgotten. Nights already imported stay unless you remove them below."
- After disconnecting, the nights stay. The card shows "Connect Apple Health" with the button greyed out, and the card itself gives no explanation. Note whether this is clear; if it is not, log S3.
- Switching import on makes the button work again.
- After Disconnect and remove imported, the imported nights are gone and hand entries stay.
- Narrow Gate Fitness has written no data to Health, and the Health app's own records are unchanged.

**It has failed if:** Imported nights stay after Disconnect and remove imported. Hand entries are removed. Nights vanish after a plain Disconnect. The button stays greyed out after switching import on. Narrow Gate Fitness shows up as a source of any Health data, or Health's own records change.

**Evidence to keep:** DT-HEALTH-12-a.png (Disconnect confirmation), -b.png (card with greyed-out button), -c.png (nights after removal), -d.png and -e.png (Health data sources for Sleep and Steps).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Progress photos

### DT-PHOTO-01

**Take a photo with the camera and save it**

- Priority: **Critical**. Saving a member's photo is a core flow, and the source names a camera crash as S1. The dialog also promises privacy (owner only, location removed).
- Platform: iOS. Payment: No payment. Second device or account: No.. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Camera access must be allowed for the app. Signed in as A.

**Steps**

1. From Home, tap My Progress.
2. Tap Overview and scroll to Progress photos.
3. Tap Add photo.
4. Read the dialog text and take a screenshot.
5. Tap "Take or choose a photo" and choose the camera.
6. Take a photo and confirm it.
7. Set Pose to Side.
8. Leave the date as today and try to pick a date after today.
9. Leave weight blank and type a short note.
10. Start a screen recording, then tap Save photo and watch the button text.
11. Check that the photo is in the grid with its date and pose.

**Expected result**

- The dialog "Add progress photo" says "Only you can see your photos. They're resized on this device before upload and location data is removed."
- You cannot pick a date after today.
- The button reads "Preparing…", then "Uploading…", then "Saving…".
- The dialog closes and the photo is in the grid with its date and pose.
- If weight was left blank, the photo takes that day's logged bodyweight, if there is one.

**It has failed if:** The app crashes when the camera opens or on save. The upload fails while online. A future date can be picked. The photo is missing from the grid, or has the wrong date or pose. The privacy text is missing.

**Evidence to keep:** DT-PHOTO-01-a.png (dialog text), DT-PHOTO-01-b.mov (save button stages), DT-PHOTO-01-c.png (grid).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-PHOTO-02

**Retake before saving; close without saving**

- Priority: **Medium**. This tests the draft and retake behaviour. If it fails, the member retypes a note or weight. Nothing saved is lost.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Camera access must be allowed. Signed in as A. Note how many photos are in the grid.

**Steps**

1. Open My Progress, then Overview, then Progress photos.
2. Tap Add photo and take a photo with the camera.
3. Tap the preview ("Tap to change").
4. Take a different photo and check that the preview changes.
5. Type a weight and a note.
6. Close the dialog without tapping Save photo.
7. Tap Add photo again.
8. Take a screenshot of the dialog.
9. Close it and check the grid.

**Expected result**

- The preview changes to the new photo.
- After reopening, the note and weight are still filled in (saved on the device).
- No photo is selected.
- Nothing was uploaded, and the grid is unchanged.

**It has failed if:** The preview does not change. The note or weight is lost after reopening. The earlier photo is still selected. A new photo appears in the grid without being saved.

**Evidence to keep:** DT-PHOTO-02-a.png (new preview), DT-PHOTO-02-b.png (reopened dialog), DT-PHOTO-02-c.png (grid unchanged).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-PHOTO-03

**From the photo library (HEIC and PNG)**

- Priority: **High**. HEIC is the iPhone's default photo format, so a failure means most library photos cannot be used. The source rates this S2. No data is lost.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** The photo library needs a normal iPhone camera photo (HEIC, the default format) and a screenshot (PNG; press the side button and volume up together to make one). Allow photo library access if asked.

**Steps**

1. Open My Progress, then Overview, then Progress photos.
2. Tap Add photo, then "Take or choose a photo", then the photo library.
3. Pick the iPhone camera photo (HEIC).
4. Tap Save photo and wait.
5. Check the grid and take a screenshot.
6. Tap Add photo again and choose the photo library.
7. Pick the screenshot (PNG).
8. Tap Save photo and wait.
9. Check the grid and take a screenshot.

**Expected result**

- Both photos save and appear in the grid.
- If the HEIC shows "Couldn't read that image. Try a JPEG or PNG photo.", log it as S2.

**It has failed if:** The HEIC shows "Couldn't read that image. Try a JPEG or PNG photo." (S2). The PNG fails. The app crashes when the library opens or on save.

**Evidence to keep:** DT-PHOTO-03-a.png (grid after HEIC, or the error), DT-PHOTO-03-b.png (grid after PNG).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-PHOTO-04

**The stored copy is resized and has no location**

- Priority: **Critical**. If the stored photo keeps its GPS location, the member's private location is exposed.
- Platform: iOS. Payment: No payment. Second device or account: A computer with a web browser and an image-details tool.. About 20 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build. A computer with a web browser is also needed.

**Before you start.** Find a photo in the library that has a location: open it in Photos and swipe up; a map should show. iPhone camera photos are larger than 1,600 px. You need a computer with a browser and a way to read image details (on a Mac, Preview then Tools then Show Inspector; or the exiftool program). The export link stops working after 1 hour.

**Steps**

1. In the app, open My Progress, then Overview, then Progress photos.
2. Tap Add photo, choose the photo library, and pick the photo with a location.
3. Tap Save photo.
4. On the computer, sign in to the website as A.
5. Go to Profile and click Download my data.
6. Open the downloaded file and find the link for that photo under progress_photo_files.
7. Within one hour, open that link and save the image.
8. Open the image details on the computer.
9. Write down the width, height and file type.
10. Look for any GPS or location information and any camera details.

**Expected result**

- The image is a JPEG.
- Its longest side is at most 1,600 px.
- It has no GPS location.
- It has no camera EXIF data.

**It has failed if:** Any GPS or location field in the image. Camera make or model, or other EXIF data, is present. The longest side is over 1,600 px. The file is not a JPEG.

**Evidence to keep:** DT-PHOTO-04-a.png (the original's map in Photos), DT-PHOTO-04-b.png (computer metadata view). Save the downloaded image as DT-PHOTO-04-c.jpg in the private evidence folder, not in the repo. Write the pixel size in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-PHOTO-05

**Only the owner sees the photos**

- Priority: **Critical**. If account B can see A's photos, another member's private data is exposed.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a second account (B).. About 25 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A has at least one progress photo. Account B exists, and you know both passwords. Set Auto-Lock so the phone can sit for 15 minutes.

**Steps**

1. In the app, sign out of A.
2. Sign in as B.
3. Open My Progress, then Overview, then Progress photos. Take a screenshot.
4. Sign out of B.
5. Sign in as A.
6. Open My Progress, then Overview. Take a screenshot of the photos.
7. Leave that screen open and lock the phone with the side button.
8. Wait 15 minutes.
9. Unlock the phone and tap a photo without leaving the screen first. Note whether it loads.
10. Leave the Overview screen, then come back to it. Check that the images load.

**Expected result**

- B sees "No photos yet" and nothing of A's.
- A sees their photos with "Only you can see your photos."
- The image links last 10 minutes, so after 15 minutes an image may not load until the screen is opened again. Write down what happened.
- Coming back to the screen shows the images.
- The app does not crash.

**It has failed if:** B sees any of A's photos, thumbnails, dates or notes (S1). A's photos are missing. Images never load again after coming back to the screen. The app crashes.

**Evidence to keep:** DT-PHOTO-05-a.png (B's empty view), DT-PHOTO-05-b.png (A's view), DT-PHOTO-05-c.png (after 15 minutes), DT-PHOTO-05-d.png (after coming back).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-PHOTO-06

**Delete a photo**

- Priority: **Critical**. If a photo is not really deleted when the member asks, the app fails to delete data on request.
- Platform: iOS. Payment: No payment. Second device or account: Owner access to Supabase storage. A computer for the export if it cannot be opened on the phone.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build. A computer with a web browser is also needed.

**Before you start.** A photo saved in DT-PHOTO-01. The source also asks for a data export (DT-EXP-03) afterwards. Ask the owner to check the progress-photos storage bucket in Supabase.

**Steps**

1. Open My Progress, then Overview, then Progress photos.
2. Tap the photo saved in DT-PHOTO-01.
3. Tap Delete photo.
4. Read the dialog and take a screenshot.
5. Tap Delete.
6. Check that the viewer closes and the photo is gone from the grid.
7. Run the data export (DT-EXP-03) and check the photo is not listed.
8. Ask the owner to confirm that the file is gone from the progress-photos bucket.

**Expected result**

- The dialog says "Delete this photo?" and "It will be permanently removed. This can't be undone."
- After Delete, the viewer closes and the photo is gone from the grid.
- The export no longer lists the photo.
- Owner: the file is gone from the progress-photos bucket.

**It has failed if:** The photo is still in the grid or comes back after a refresh. The export still lists it. The file is still in the storage bucket. The app crashes.

**Evidence to keep:** DT-PHOTO-06-a.png (dialog), DT-PHOTO-06-b.png (grid after delete), the export file (private folder), and the owner's note or screenshot of the bucket.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-PHOTO-07

**Saving with no network**

- Priority: **Critical**. An offline save then a retry must give exactly one photo. A duplicate or a partial save corrupts the member's photo record.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as A. Open My Progress, then Overview, while online. Count the photos in the grid.

**Steps**

1. With Overview open, swipe down from the top-right corner to open Control Center.
2. Turn on Airplane Mode, and make sure Wi-Fi is off too.
3. Tap Add photo and pick a photo.
4. Tap Save photo.
5. Read the message and take a screenshot.
6. Open Control Center and turn Airplane Mode off. Wait until signal or Wi-Fi is back.
7. In the same dialog, tap Save photo again.
8. Count the photos in the grid and take a screenshot.

**Expected result**

- Offline: "Upload failed. Check your connection and try again." If it failed at the last step, "You appear to be offline. Please try again." instead.
- Nothing is added while offline.
- Online: one save, and exactly one new photo in the grid.

**It has failed if:** The app crashes or freezes offline. There is no message. Two copies of the photo appear. No photo is saved after going back online.

**Evidence to keep:** DT-PHOTO-07-a.png (offline message), DT-PHOTO-07-b.png (grid after the online save). Write the photo counts before and after.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-PHOTO-08

**Comparison on Pro, locked on Free**

- Priority: **Critical**. Comparison is a paid Pro feature. A Pro member not getting it means a paid purchase is not granted.
- Platform: iOS. Payment: No payment. Second device or account: Yes: one Pro account and one Free account.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** You need one account on Pro (A after the sandbox purchase in DT-IAP-02, or the website test-mode account W) and one on Free (for example B). The Pro account needs at least two photos. This test itself makes no purchase.

**Steps**

1. Signed in as the Pro account, open My Progress, then Overview, then Progress photos.
2. Tap Compare.
3. Read the prompt and take a screenshot.
4. Select two photos.
5. Tap Compare and take a screenshot of the side-by-side view.
6. Sign out and sign in as the Free account.
7. Open My Progress, then Overview, then Progress photos.
8. Take a screenshot where the Compare button would be.
9. Tap "Compare with Pro" and check where it goes.
10. Go back and check that you can still add and view photos.

**Expected result**

- Pro: "Select two photos to compare (n/2)", then a side-by-side view.
- Free: a "Compare with Pro" button that leads to Plans & billing.
- On Free, adding and viewing photos still works.

**It has failed if:** The Pro account sees the lock or cannot compare. The Free account can compare without Pro. The Free account cannot add or view photos. The button goes to the wrong page. The app crashes.

**Evidence to keep:** DT-PHOTO-08-a.png (Pro selection), DT-PHOTO-08-b.png (side by side), DT-PHOTO-08-c.png (Free locked view), DT-PHOTO-08-d.png (Plans & billing).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Offline workout persistence

### DT-OFF-01

**Log sets with no network**

- Priority: **Critical**. Sets logged with no signal must not be lost. A failure loses workout data.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Online, signed in as A. This starts a chain: DT-OFF-01 to 05 run in order on the same workout.

**Steps**

1. Tap Train, then Empty workout.
2. Add two exercises.
3. Complete one set.
4. Wait until the header says "Synced".
5. Swipe down from the top-right corner to open Control Center.
6. Turn on Airplane Mode. Make sure the Wi-Fi icon is off too.
7. Complete three more sets.
8. Change the weight on one set.
9. Type a workout note.
10. Start a rest timer and check that it counts.
11. Take a screenshot of the notice and the header.

**Expected result**

- A notice says "You're offline. Keep logging — everything is saved on this device and will sync when you reconnect."
- The header says "Saved on device".
- Every change stays on screen.
- The rest timer still works.
- Nothing blocks logging.

**It has failed if:** Any set, weight or note disappears. An error blocks logging. The app crashes. The header still says Synced while offline, or there is no saved-on-device sign.

**Evidence to keep:** DT-OFF-01-a.png (Synced before going offline), DT-OFF-01-b.png (offline notice and header). Write the sets, weights and note in Actual result so you can compare them later.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-OFF-02

**Force-quit with no network and reopen with no network**

- Priority: **Critical**. Reopening with no signal must not show a blank screen or a crash, and the device copy of the workout must survive.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 3 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Do DT-OFF-01 first and stay in Airplane Mode.

**Steps**

1. Swipe up from the bottom edge and pause to see open apps.
2. Swipe the Narrow Gate Fitness card up to force-quit it.
3. Tap the app icon to reopen it.
4. After the splash screen, take a screenshot.
5. Tap Try again while still offline.
6. Take another screenshot.

**Expected result**

- After the splash: "You're offline" with "Narrow Gate Fitness needs an internet connection. If you were logging a workout, it's saved on this device — reopen the workout when you're back online and it will sync."
- A Try again button is shown.
- Tapping Try again while still offline shows the same page again.
- No blank screen and no crash.

**It has failed if:** A blank or white screen. The app crashes or closes. Try again does nothing or freezes.

**Evidence to keep:** DT-OFF-02-a.png (offline page), DT-OFF-02-b.png (after Try again offline).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-OFF-03

**Reconnect and resume**

- Priority: **Critical**. Every set logged offline must come back and sync. A failure loses workout data.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Do DT-OFF-02 first. You should be on the "You're offline" page.

**Steps**

1. Open Control Center and turn Airplane Mode off. Wait for signal or Wi-Fi.
2. Tap Try again.
3. Check that Home shows Resume workout and the "Resume: <name>" pill. Take a screenshot.
4. Tap Resume workout.
5. Compare every set, weight and note with what you wrote down in DT-OFF-01.
6. Start a screen recording and watch the header for 10 seconds.
7. Check the elapsed time.

**Expected result**

- The app loads without needing a force-quit.
- No opening animation plays, because a workout is in progress.
- Home shows Resume workout and the "Resume: <name>" pill.
- The logger shows every set, weight and note from DT-OFF-01.
- The header goes from "Saving" to "Synced" within a few seconds.
- The elapsed time includes the time spent offline.

**It has failed if:** Try again does not load the app, or a force-quit is needed. Any set, weight or note is missing. The header never reaches Synced. There is no Resume option, or the workout restarts empty.

**Evidence to keep:** DT-OFF-03-a.png (Home with Resume), DT-OFF-03-b.mov (header going to Synced), DT-OFF-03-c.png (sets).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-OFF-04

**The offline sets reached the account**

- Priority: **Critical**. This proves the offline sets reached the server. If not, the workout exists only on the phone and can be lost.
- Platform: iOS. Payment: No payment. Second device or account: A computer with a web browser.. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build. A computer with a web browser is also needed.

**Before you start.** DT-OFF-03 must show "Synced". You need a computer with a browser. Do not change anything on the website.

**Steps**

1. On the computer, open the website and sign in as A.
2. Go to Home.
3. Click Resume workout.
4. Compare the sets with the ones logged offline on the phone.
5. Take a screenshot.
6. Close the browser tab without changing anything.

**Expected result**

- The website offers Resume workout for the same workout.
- Its logger shows the sets logged offline on the phone.

**It has failed if:** There is no Resume workout on the website. Sets logged offline are missing or different. A different workout is shown.

**Evidence to keep:** DT-OFF-04-a.png (website logger).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-OFF-05

**Finish offline, then online: saved exactly once**

- Priority: **Critical**. Finishing offline and then double-tapping must save exactly one complete copy. A failure loses or duplicates workout data.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** The workout from DT-OFF-03 must be open on the phone.

**Steps**

1. Open Control Center and turn on Airplane Mode.
2. Tap Finish.
3. Tap Finish & save.
4. Read the message and take a screenshot.
5. Turn Airplane Mode off and wait for signal or Wi-Fi.
6. Start a screen recording.
7. Tap Finish & save twice quickly.
8. Take a screenshot of the summary.
9. Open the workout history and count the copies of this workout.
10. Check that every set is there and that Home no longer shows the Resume pill.

**Expected result**

- Offline: "You appear to be offline. Your workout is saved on this device — try again when you're connected." The logger stays open.
- Online: one save, showing the "Workout complete" summary (Duration, volume, any records).
- History has exactly one copy of this workout, with every set.
- The Resume pill is gone.

**It has failed if:** The workout is lost after the offline attempt. Two copies appear in history. Sets are missing. The Resume pill stays after saving.

**Evidence to keep:** DT-OFF-05-a.png (offline message), DT-OFF-05-b.mov (double tap), DT-OFF-05-c.png (summary), DT-OFF-05-d.png (history).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-OFF-06

**Wi-Fi with no internet behind it**

- Priority: **Critical**. On gym Wi-Fi with no internet, the phone reports a connection, but sets must still not be lost.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a Wi-Fi router whose internet you can unplug, or a second phone to act as a hotspot with no internet.. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build. A second phone of any kind is also needed.

**Before you start.** You need a Wi-Fi network that connects but has no internet. Examples: a router with its internet cable unplugged, or another phone's hotspot with its mobile data off. Turn off mobile data on the test iPhone (Settings → Mobile Data or Cellular). Have a stopwatch.

**Steps**

1. While online, start a workout in the app.
2. Join the Wi-Fi that has no internet.
3. Complete three sets over about 2 minutes, watching the header.
4. Take a screenshot of the header.
5. Restore the internet (plug the cable back in, or turn the hotspot's mobile data on). Start the stopwatch.
6. Without touching the app, note how long it takes to show "Synced".
7. Complete one more set and note when "Synced" appears.

**Expected result**

- The header shows "Saved on device".
- The offline notice may not appear, because the phone still reports a connection.
- Nothing is lost.
- After the internet returns, "Synced" appears at the next retry (at most about 2 minutes) or right after the next change.

**It has failed if:** Any set disappears. The header says Synced while there is no internet. It never syncs after the internet returns, even after a new change. The app freezes or shows an error that blocks logging.

**Evidence to keep:** DT-OFF-06-a.png (Saved on device), DT-OFF-06-b.png (Synced). Write the times in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-OFF-07

**A workout left for 6 hours or more**

- Priority: **Critical**. Resuming an old unfinished workout must keep its sets and must not count the hours away as training time. A failure loses or corrupts the workout record.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Start a workout and complete two sets. Leave it unfinished for at least 6 hours. Do not change the phone's clock. Hands-on time is short.

**Steps**

1. Start a workout and complete two sets.
2. Leave it unfinished for at least 6 hours.
3. Open the app.
4. Tap Resume workout.
5. Read the screen and take a screenshot.
6. Tap Resume <name>.
7. Check the two sets and the elapsed training time. Take a screenshot.

**Expected result**

- An "Unfinished workout" screen: "You have an unfinished workout, <name> (last used N hours ago, 2 sets logged). Carry on with it, or discard it and start fresh?"
- Buttons: Resume <name> and Discard & start new.
- Resume keeps the sets.
- The hours away are not counted as training time (they are added as paused time).

**It has failed if:** There is no Unfinished workout screen. Sets are missing after Resume. Elapsed training time includes the 6+ hours. The workout is discarded without asking.

**Evidence to keep:** DT-OFF-07-a.png (Unfinished workout screen), DT-OFF-07-b.png (logger after Resume). Write the start time and the reopen time.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-OFF-08

**A finished run whose save failed offline**

- Priority: **Critical**. A finished walk or run whose save failed offline must survive a force-quit and be saved once. A failure loses member data.
- Platform: iOS. Payment: No payment. Second device or account: Pro access for A (sandbox, from DT-IAP-02) or account W. Must be outdoors.. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A must have Pro: from the sandbox purchase in DT-IAP-02, or use account W if in-app purchase is not available. This test itself makes no purchase. Be outdoors with location allowed for the app.

**Steps**

1. In the app, open Run and start an outdoor walk.
2. Walk for 3 minutes.
3. Tap Finish, then Finish again on the next screen.
4. Open Control Center and turn on Airplane Mode.
5. Tap Save walk. Read the message and take a screenshot.
6. Force-quit: swipe up from the bottom and pause, then swipe the app card up.
7. Reopen the app. The offline page should appear.
8. Turn Airplane Mode off and tap Try again. Note whether the opening animation plays.
9. Tap Run, then Outdoor walk.
10. Read the notice and take a screenshot.
11. Tap Review and save. Check that the distance is the same.
12. Tap Save walk and take a screenshot.
13. Check the walk history for exactly one copy.

**Expected result**

- Save offline: "You're offline. Your recording is kept on this device: save it when you're back online."
- The opening animation plays on this relaunch, because a finished recording does not count as in progress.
- The record page shows "Your walk from <time> wasn't saved yet." and "It is still on this device: review and save it, or discard it." with Review and save and Discard it.
- Review and save reopens the review with the same distance, and location is not turned on.
- Saving shows "Walk saved." The walk is saved once.

**It has failed if:** The walk is lost after the force-quit. There is no recovery notice. The distance changed. Location tracking turns back on. Two copies are saved. The app crashes.

**Evidence to keep:** DT-OFF-08-a.png (offline save message), DT-OFF-08-b.png (recovery notice), DT-OFF-08-c.png (review with distance), DT-OFF-08-d.png (Walk saved and history). Write the distance in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Offline discard and reconnection

### DT-DISC-01

**Discard a synced workout while offline, then reconnect**

- Priority: **Critical**. If the discard does not stick, a workout the member deleted can come back or land in their history. That corrupts their workout data and ignores a delete request.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as account A on the main iPhone, online. Write the TestFlight build number and deployed commit in the results sheet. Know how to open Control Center: swipe down from the top-right corner of the screen. When airplane mode is on, check that the Wi-Fi icon is grey too; if Wi-Fi stays on, tap it off so the phone is fully offline. Keep screenshots outside the code repository, in a private folder.

**Steps**

1. Check the phone is online (airplane mode off).
2. In the app, open Train and tap Empty workout.
3. Log and complete three sets.
4. Wait until the workout screen shows "Synced".
5. Swipe down from the top-right corner to open Control Center and tap the airplane icon so it turns orange. Make sure Wi-Fi is off too.
6. Close Control Center. In the workout, tap Discard workout.
7. Read the dialog and take a screenshot.
8. Tap Discard.
9. Take a screenshot of the screen you land on. Write down whether it is the "You're offline" page or Train.
10. Open Control Center and tap the airplane icon to turn airplane mode off.
11. If the "You're offline" page is showing, tap Try again.
12. Go to Home. Start a screen recording and watch Home for 10 seconds.
13. Open Train and tap Empty workout. Take a screenshot.
14. Open the workout history and look for the discarded workout. Take a screenshot.

**Expected result**

- The dialog says "Discard this workout?" and "Everything logged in this session will be deleted. This can't be undone."
- Discard works while offline. No "Couldn't discard on the server" error appears.
- The app then goes to Train or shows the "You're offline" page (either is fine; write down which).
- After reconnecting, Home may show Resume workout for a moment, then refreshes without it. No Resume pill.
- Empty workout opens a fresh workout, not the discarded one.
- The discarded workout is not in the workout history.

**It has failed if:** An error appears when you tap Discard offline; the app crashes or freezes; Resume workout is still on Home after 10 seconds, or a Resume pill shows; Empty workout reopens the three discarded sets; the discarded workout appears in history.

**Evidence to keep:** DT-DISC-01-a.png (dialog), DT-DISC-01-b.png (landing screen), DT-DISC-01-c.mov (Home for 10 s after reconnecting), DT-DISC-01-d.png (fresh workout), DT-DISC-01-e.png (history). Note the clock time of the discard and of turning airplane mode off.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-DISC-02

**Another device before and after the phone reconnects**

- Priority: **Critical**. If the server copy is never removed after the phone reconnects, a workout the member deleted stays on their account and can be resumed and saved from another device. That is deleted data not being deleted.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a computer with a web browser signed in as account A.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build. A computer with a web browser is also needed.

**Before you start.** Signed in as account A on the main iPhone, online. A computer with a web browser, signed in to the test website as account A. Record build number and deployed commit. Do not tap Resume workout on the computer at any point.

**Steps**

1. On the phone (online), open Train and tap Empty workout.
2. Log and complete three sets, and wait for "Synced".
3. Open Control Center and tap the airplane icon so it turns orange (Wi-Fi off too).
4. On the phone, tap Discard workout, then tap Discard in the dialog. Leave the phone in airplane mode.
5. On the computer, open the website's Home page.
6. Take a screenshot of the computer's Home page. Do not tap Resume workout.
7. On the phone, open Control Center and tap the airplane icon to turn airplane mode off.
8. On the phone, open any app screen (for example Home) and wait 10 seconds.
9. On the computer, press the browser's reload button on Home.
10. Take a screenshot of the computer's Home page.

**Expected result**

- Before the phone reconnects, the computer still offers Resume workout. This is by design: the server copy is removed only when the phone is back online.
- After the phone reconnects and you reload, the computer no longer offers Resume workout.

**It has failed if:** After the phone has been back online for 10 seconds and the computer page is reloaded, the computer still offers Resume workout (try one more reload a minute later before marking Fail). If the computer did not offer Resume workout before reconnecting, write that down as a difference from the expected design.

**Evidence to keep:** DT-DISC-02-a.png (computer Home before the phone reconnects), DT-DISC-02-b.png (computer Home after reload). Note the clock times of turning airplane mode off and of the reload.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-DISC-03

**"Discard & start new" while offline**

- Priority: **Critical**. A failure could bring back the discarded workout into history, or lose the sets logged in the new session. Both corrupt or lose workout data.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A signed in, online, with an active training program so that Train shows today's program session with a Start button. Record build number and deployed commit.

**Steps**

1. Online, open Train and tap Empty workout.
2. Complete one set and wait for "Synced".
3. Go to Train and tap Start on today's program session.
4. Check the screen says "Workout in progress … Resume it, or discard it and start <session>?". Take a screenshot.
5. Open Control Center and tap the airplane icon so it turns orange (Wi-Fi off too).
6. Tap Discard & start new.
7. Read the dialog and take a screenshot.
8. Tap Discard to confirm.
9. In the new program session, log and complete one set while still offline.
10. Turn airplane mode off in Control Center.
11. Wait until the workout shows "Synced".
12. Go to Home. Check that Resume workout points to the new program session. Take a screenshot.
13. Open the new session and finish it.
14. Open the workout history. Take a screenshot.

**Expected result**

- The dialog says "Discard <name>?" and "The unfinished workout and the sets you logged in it are deleted. This can't be undone."
- The program session opens while offline.
- After reconnecting, only the new session is offered on Home and it syncs.
- The discarded Empty workout never comes back and is not in the history. The finished program session is in the history.

**It has failed if:** The program session will not open offline; the discarded workout is offered again or appears in history; the set logged offline in the new session is missing after syncing; "Synced" never appears after reconnecting.

**Evidence to keep:** DT-DISC-03-a.png (conflict screen), DT-DISC-03-b.png (discard dialog), DT-DISC-03-c.png (Home Resume after reconnect), DT-DISC-03-d.png (history). Note clock times of discard and reconnect.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-DISC-04

**Discard offline, force-quit, reconnect later**

- Priority: **Critical**. If the app forgets the offline discard after a restart, the deleted workout can come back and be saved. That corrupts workout data and ignores a delete request.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A signed in. No other unfinished workout or GPS recording on this phone for any account (otherwise the opening animation will not play). Record build number and deployed commit. Force-quit means: swipe up from the bottom of the screen and pause to open the app switcher, then swipe the Narrow Gate Fitness card up and off the screen.

**Steps**

1. Online, open Train, tap Empty workout, complete three sets and wait for "Synced".
2. Open Control Center and turn airplane mode on (Wi-Fi off too).
3. Tap Discard workout, then tap Discard.
4. Still offline, force-quit the app.
5. Wait at least a few minutes (an hour is better). Write down how long you waited.
6. Turn airplane mode off in Control Center.
7. Start a screen recording, then tap the app icon to open it.
8. Watch the launch and Home for 10 seconds.
9. Open Train and tap Empty workout. Take a screenshot.

**Expected result**

- The opening animation plays on this launch (no workout copy is left on the phone).
- Home may show Resume workout for a moment, then not. No Resume pill.
- Empty workout opens a fresh workout, not the discarded one.

**It has failed if:** The opening does not play; Resume workout or the pill stays on Home; the discarded sets reappear in the logger; the app crashes on launch.

**Evidence to keep:** DT-DISC-04-a.mov (launch and Home), DT-DISC-04-b.png (fresh workout). Note the time you force-quit and the time you reopened.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-DISC-05

**Discard a GPS recording while offline**

- Priority: **High**. A recording only reaches the server when saved, so a failure here would most likely be the discarded walk being offered again on the phone. That is wrong but fixable by discarding again. If it ever appears in Run history, treat it as S1.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A with Pro (from the sandbox purchase in DT-IAP-02, or as the shared prerequisites say). Go outdoors with location allowed for the app. Record build number and deployed commit.

**Steps**

1. Open Run and tap Outdoor walk, then tap Start walk.
2. Walk for 2 minutes.
3. Open Control Center and turn airplane mode on.
4. Tap Pause.
5. Tap the trash button.
6. Read the dialog and take a screenshot.
7. Tap Discard.
8. Force-quit the app (swipe up and pause, then swipe the app card away).
9. Turn airplane mode off in Control Center.
10. Open the app again.
11. Open Run and tap Outdoor walk. Take a screenshot.
12. Open Run history. Take a screenshot.

**Expected result**

- The dialog says "Discard this walk?" and "The recording is deleted from this device and nothing is saved."
- On reopening, no unfinished walk is offered.
- Nothing from this walk is in Run history.

**It has failed if:** An "unfinished walk" notice appears after reopening; the walk appears in Run history; the app crashes when discarding or reopening.

**Evidence to keep:** DT-DISC-05-a.png (dialog), DT-DISC-05-b.png (Outdoor walk after reopening), DT-DISC-05-c.png (Run history).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Force-quit and relaunch

### DT-QUIT-01

**First launch after installing**

- Priority: **Critical**. This is the very first thing every new member sees. A crash or a launch that never reaches the welcome page blocks a core flow at launch.
- Platform: iOS. Payment: No payment. Second device or account: No. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** TestFlight installed on the phone and you are invited to the build. Ringer on and volume up, so you would notice any sound. Record build number and deployed commit.

**Steps**

1. Touch and hold the Narrow Gate Fitness icon, tap Remove App, then tap Delete App.
2. Open TestFlight and tap Install on Narrow Gate Fitness. Wait for it to finish.
3. Open Control Center and tap Screen Recording to start recording.
4. Tap the Narrow Gate Fitness icon.
5. Do not touch the screen. Wait until the opening ends by itself.
6. When the welcome page shows, stop the screen recording.

**Expected result**

- A black splash with the gold mark for about 1.5 seconds.
- Then the opening: a narrow arched door opens, light pours out, Matthew 7:13-14 and Enter Narrow Gate appear below the doorway, Skip intro at the top right.
- It ends by itself at about 5 seconds (at most 5.6 seconds).
- It ends on the welcome page with "Narrow Gate Fitness", Matthew 7:13-14, and Start free / Sign in.
- The welcome page does not draw a second gate. No sound at any point.

**It has failed if:** App crashes or stays on a black or white screen; the opening does not end by itself within about 6 seconds; it lands on Sign in or Home instead of the welcome page; a second gate appears on the welcome page; any sound plays.

**Evidence to keep:** DT-QUIT-01-a.mov (whole launch). Write down roughly how many seconds the opening lasted.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-QUIT-02

**Signed in: relaunch, tabs and returning from the background**

- Priority: **Critical**. This is the everyday launch for every signed-in member. If it does not reach Home, or tapping Enter breaks it, a core flow is blocked at launch.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A signed in, onboarding finished, no workout or GPS recording in progress on the phone. Screen recording on.

**Steps**

1. Force-quit the app (swipe up from the bottom and pause, then swipe the app card up).
2. Tap the app icon and let the opening end by itself.
3. Tap Home, then Train, then Run, then Food, then Faith in the bottom bar.
4. Open a few screens inside those tabs.
5. Swipe up to go to the iPhone Home Screen and wait 10 seconds.
6. Swipe up and pause to open the app switcher, then tap the Narrow Gate Fitness card.
7. Force-quit the app again.
8. Tap the app icon. As soon as Enter Narrow Gate appears, tap it several times quickly.

**Expected result**

- After the first relaunch the opening plays once and ends on Home.
- The opening never replays when switching tabs or opening links.
- Coming back from the background does not replay it; the screen is where you left it.
- Tapping Enter moves through the doorway into the light once (extra taps do nothing more), then Home.

**It has failed if:** The opening replays on a tab switch or after returning from the background; the screen resets to a different place after returning; repeated Enter taps replay the move, freeze the screen, or land somewhere other than Home; the app crashes.

**Evidence to keep:** DT-QUIT-02-a.mov (relaunch and tab switching), DT-QUIT-02-b.mov (background return), DT-QUIT-02-c.mov (rapid Enter taps).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-QUIT-03

**Signed out on a phone that was signed in before**

- Priority: **Medium**. A failure sends a returning member to the wrong first page or replays the opening. They can still tap Sign in, so there is a workaround and no data is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A signed in on this install of the app.

**Steps**

1. Open Profile and tap Sign out.
2. Force-quit the app.
3. Tap the app icon and let the opening end. Take a screenshot.
4. Reload the Sign in page if the app lets you pull down to reload; otherwise go to another screen (for example Start free) and come back to Sign in.
5. Take a screenshot.

**Expected result**

- The opening plays once, over the Sign in page (not the welcome page).
- It does not play again when the Sign in page is reloaded or reached again.

**It has failed if:** The launch ends on the welcome page instead of Sign in; the opening plays again when you return to or reload Sign in.

**Evidence to keep:** DT-QUIT-03-a.png (after the opening), DT-QUIT-03-b.png (after reload or return). A screen recording of the relaunch is also useful.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-QUIT-04

**Onboarding not finished**

- Priority: **Medium**. A new member who quits halfway through onboarding could skip or get stuck before onboarding. This is a less common path and no data is lost.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a new account (for example B) with e-mail access.. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** A brand-new account that has not finished onboarding (the script suggests account B before it finishes onboarding). Access to that account's e-mail. The confirmation link opens in Safari, not in the app.

**Steps**

1. In the app, tap Start free and sign up with the new account's e-mail and password.
2. Open the confirmation e-mail on the phone and tap the link. It opens in Safari; let it confirm.
3. Go back to the app and tap Sign in. Sign in with the same e-mail and password.
4. Answer only the first onboarding question.
5. Force-quit the app.
6. Tap the app icon and let the opening end. Take a screenshot.

**Expected result**

- The opening plays once and ends on onboarding.

**It has failed if:** The launch ends on Home and skips onboarding; it ends on Sign in or the welcome page; the opening does not play; the app freezes.

**Evidence to keep:** DT-QUIT-04-a.png (screen after the opening).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-QUIT-05

**Interrupting the opening**

- Priority: **High**. If the opening stalls after an interruption, the member cannot get into the app without force-quitting again. Core launch is affected but there is a workaround and no data loss.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a second person or phone to send a message during the opening.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build. A second phone of any kind is also needed.

**Before you start.** Account A signed in, nothing in progress. Someone who can send you a text message on cue. Screen recording on.

**Steps**

1. Force-quit the app, then tap the icon to reopen it.
2. About 2 seconds into the opening, force-quit again.
3. Tap the icon to reopen. Watch the opening.
4. Force-quit and reopen once more.
5. About 1 second into the opening, swipe up to the iPhone Home Screen.
6. Wait 3 seconds, then tap the app icon to return.
7. Force-quit and reopen once more, and ask your helper to send you a message so a banner appears during the opening. Do not touch the banner.

**Expected result**

- After the force-quit at 2 seconds, the opening plays from the start.
- After leaving for 3 seconds, the opening fades out at once on return and the destination screen shows. It does not resume or stall.
- A short interruption like a message banner leaves the opening running.

**It has failed if:** The opening resumes partway or stalls on return; a blank or frozen screen; the banner stops or restarts the opening; the app crashes.

**Evidence to keep:** DT-QUIT-05-a.mov (force-quit at 2 s), DT-QUIT-05-b.mov (leave and return), DT-QUIT-05-c.mov (message banner).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-QUIT-06

**Force-quit in the middle of a workout**

- Priority: **Critical**. If the sets are not restored after a force-quit, the member loses logged workout data.
- Platform: iOS. Payment: No payment. Second device or account: No. About 8 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A signed in. A workout in progress with three completed sets.

**Steps**

1. Open Train, tap Empty workout and complete three sets.
2. Force-quit the app (swipe up and pause, then swipe the app card away). Write down the time.
3. Wait 1 minute.
4. Tap the app icon. Watch what plays.
5. Take a screenshot of Home.
6. Tap Resume workout.
7. Take a screenshot of the workout.

**Expected result**

- The splash shows, then no opening animation.
- Home shows Resume workout and the "Resume: <name>" pill.
- The workout restores all three sets.
- The elapsed time includes the minute you were away.

**It has failed if:** The opening plays; no Resume workout or pill; any of the three sets are missing; the elapsed time restarted or does not include the minute away; the app crashes.

**Evidence to keep:** DT-QUIT-06-a.png (Home with Resume), DT-QUIT-06-b.png (restored workout). Write down the force-quit time and the elapsed time shown.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-QUIT-07

**Force-quit in the middle of a run**

- Priority: **Critical**. A force-quit during a run could lose the run or add invented distance to it. Both lose or corrupt member data.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A with Pro, outdoors, location allowed. Know what the blue location indicator looks like: a blue pill or arrow behind the clock at the top of the screen.

**Steps**

1. Open Run, tap Outdoor run (or Outdoor walk), and start recording.
2. Move for 3 minutes.
3. Force-quit the app. Write down the time.
4. Keep moving for 2 minutes.
5. Look at the top of the screen and check for the blue location indicator. Take a screenshot.
6. Tap the app icon to reopen it. Note whether the opening plays.
7. Open Run and tap the same activity you recorded (Outdoor run or Outdoor walk).
8. Read the notice and take a screenshot.
9. Tap Continue recording.
10. Move for 1 minute.
11. Tap Finish and open the review. Take a screenshot.

**Expected result**

- Location stops when the app is force-quit (no blue indicator).
- On reopening: no opening; Home.
- The record page says "You have an unfinished run from <time>." and "Continue it, or discard it. Any time the app was closed is kept as a gap: no distance is guessed for it." with Continue recording and Discard it.
- After Continue, location restarts. Time and Moving include the time the app was closed.
- The 2 minutes moved while closed add no distance, and the route line has a break.
- The review says "The signal dropped 1 time; no distance was added…".

**It has failed if:** The blue indicator stays on after force-quit; no unfinished-run notice; the first 3 minutes are lost; distance is added for the 2 minutes while closed; time excludes the closed period; the app crashes.

**Evidence to keep:** DT-QUIT-07-a.png (status bar after force-quit), DT-QUIT-07-b.png (recovery notice), DT-QUIT-07-c.png (review). Write down distance and times before and after the gap.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-QUIT-08

**Relaunch with Reduce Motion on**

- Priority: **Medium**. If Reduce Motion is ignored, members who turned it on still see movement. The app still works, so it is degraded behaviour on a less common path.
- Platform: iOS. Payment: No payment. Second device or account: No. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Nothing in progress on the phone (no unfinished workout or recording for any account). Screen recording on.

**Steps**

1. Open the Settings app.
2. Tap Accessibility, then Motion.
3. Turn Reduce Motion on.
4. Force-quit Narrow Gate Fitness.
5. Start a screen recording and tap the app icon. Watch the opening.
6. Stop the recording.
7. Go back to Settings > Accessibility > Motion and turn Reduce Motion off.

**Expected result**

- The opening still appears, but nothing moves.
- The scene and the words fade in with the door already open, then fade out.
- There is no move into the light.

**It has failed if:** The door opens with movement or the move into the light plays; the opening is skipped entirely; the app freezes.

**Evidence to keep:** DT-QUIT-08-a.mov (launch with Reduce Motion on).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Login session persistence

### DT-SESS-01

**Relaunch keeps the session**

- Priority: **High**. If members are signed out on every relaunch, the app is frustrating but nothing is lost: they can sign in again.
- Platform: iOS. Payment: No payment. Second device or account: No. About 3 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A's e-mail and password.

**Steps**

1. Sign in as account A.
2. Force-quit the app (swipe up and pause, then swipe the app card away).
3. Tap the app icon and let the opening end.
4. Take a screenshot.

**Expected result**

- After the opening, Home shows and you are still signed in.

**It has failed if:** The Sign in or welcome page appears; the app crashes or stays blank.

**Evidence to keep:** DT-SESS-01-a.png (Home after relaunch).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SESS-02

**Days later, after restarting the phone**

- Priority: **High**. Being signed out after a few days is a core-feature annoyance but loses no data. The time limit depends on hosted settings, so record it.
- Platform: iOS. Payment: No payment. Second device or account: No. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A's e-mail and password. This test takes at least 3 calendar days of not opening the app; only about 5 minutes of active work.

**Steps**

1. Sign in as account A. Write down the date and time.
2. Close the app and do not open it for at least 3 days.
3. During those days, restart the phone once (hold the side button and a volume button, slide to power off, then turn it back on). Write down when.
4. After at least 3 days, tap the app icon. Write down the date and time.
5. Take a screenshot of where the app lands.

**Expected result**

- Still signed in; Home shows.
- If the Sign in page appears instead, record after how many hours. The hosted project's session limits are not in the code, so this is a record-what-happens result.

**It has failed if:** The Sign in page appears (record the hours; the owner decides whether it is acceptable); the app crashes or stays blank.

**Evidence to keep:** DT-SESS-02-a.png (screen after opening). Write down the sign-in time, restart time, reopen time and total hours.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SESS-03

**Offline for longer than the access token**

- Priority: **Critical**. The test includes saving data after the sign-in token has expired. If the refresh fails, the save could be lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 80 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A's e-mail and password. Allow about 70 minutes of waiting with the phone in airplane mode.

**Steps**

1. Sign in as account A.
2. Swipe up to send the app to the background.
3. Open Control Center and turn airplane mode on (Wi-Fi off too). Write down the time.
4. Wait 70 minutes.
5. Turn airplane mode off.
6. Open the app from the app switcher.
7. Tap three different tabs in the bottom bar.
8. Save something small, for example a water entry or a weight.
9. Check that the saved entry shows. Take a screenshot.

**Expected result**

- Still signed in.
- Pages load.
- The save works.
- No Sign in page.

**It has failed if:** The Sign in page appears; pages fail to load; the save shows an error or the entry is missing after saving.

**Evidence to keep:** DT-SESS-03-a.png (the saved entry). Write down the times airplane mode went on and off.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SESS-04

**Password changed on another device**

- Priority: **Critical**. Two risks: the old password still working after a change (account security), and the unfinished workout being lost when the phone is signed out (data loss).
- Platform: iOS. Payment: No payment. Second device or account: Yes: a computer with a web browser, and access to account A's e-mail.. About 20 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build. A computer with a web browser is also needed.

**Before you start.** Account A signed in on the phone with an unfinished workout of two sets. A computer with a web browser. Access to account A's e-mail. Write down A's old password; you will set a new one.

**Steps**

1. On the phone, open Train, tap Empty workout and complete two sets. Leave it unfinished.
2. On the computer, sign in to the test website as account A.
3. On the computer, open Profile and click Change password.
4. Open the e-mail that arrives and follow its link to set a new password.
5. On the phone, without closing the app, tap between tabs.
6. On the phone, complete one more set in the workout.
7. Force-quit the app and reopen it. Take a screenshot.
8. If you are asked to sign in, try the old password first. Take a screenshot.
9. Then sign in with the new password.
10. Open the workout. Take a screenshot.

**Expected result**

- Not fixed by the code: record whether the phone stayed signed in.
- If the phone was signed out: the next screen goes to Sign in; the old password is refused; the new password works; the unfinished workout is still offered.
- If you try to finish while signed out, the app says "We couldn't reach your account, so the workout isn't saved yet. It's kept on this device. If you were signed out, sign in again and finish it from Resume."

**It has failed if:** The old password is accepted after the change; the new password is refused; the unfinished workout or any of its sets are missing; a finish attempt while signed out loses the workout with no message.

**Evidence to keep:** DT-SESS-04-a.png (phone after relaunch), DT-SESS-04-b.png (old password result), DT-SESS-04-c.png (workout after signing in). Write down whether the phone stayed signed in and the time of the password change.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SESS-05

**Sign out, then relaunch**

- Priority: **Critical**. If going back after sign-out shows a signed-in screen with data, private data is exposed to whoever has the phone next.
- Platform: iOS. Payment: No payment. Second device or account: No. About 5 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A signed in.

**Steps**

1. Open Profile and tap Sign out. Take a screenshot.
2. Try to go back to a signed-in screen: swipe from the left edge of the screen to the right, or tap a back link if one is shown.
3. Take a screenshot of what appears.
4. Force-quit the app.
5. Tap the app icon and let the opening end. Take a screenshot.

**Expected result**

- Sign out lands on Sign in.
- Going back does not show a signed-in screen with data; any protected screen sends you to Sign in.
- On relaunch, the opening plays over Sign in (as in DT-QUIT-03).

**It has failed if:** After sign-out, going back shows Home, workouts, photos or any of A's data; relaunch lands on Home signed in.

**Evidence to keep:** DT-SESS-05-a.png (after sign out), DT-SESS-05-b.png (after going back), DT-SESS-05-c.png (after relaunch).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SESS-06

**Reinstall**

- Priority: **Medium**. Landing on the wrong first page after a reinstall is a less common path. If Home appears signed in, the session survived deleting the app; record it and raise it with the owner.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A signed in. TestFlight installed.

**Steps**

1. With A signed in, touch and hold the app icon, tap Remove App, then Delete App.
2. Open TestFlight and tap Install on Narrow Gate Fitness.
3. Tap the app icon and let the opening end.
4. Take a screenshot.

**Expected result**

- Signed out. The opening ends on the welcome page, because the sign-in cookies and the "signed in here before" mark were deleted with the app.

**It has failed if:** Home appears signed in as A (the session survived deleting the app); Sign in appears instead of the welcome page (record it).

**Evidence to keep:** DT-SESS-06-a.png (screen after the opening).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Account switching

### DT-SWITCH-01

**A signs out with unsaved data and activities in progress**

- Priority: **Critical**. If location tracking keeps running after sign-out, or sign-out fails with activities in progress, private data keeps being collected for an account that is no longer signed in. This test also sets up the checks in DT-SWITCH-02, 03 and 05.
- Platform: iOS. Payment: No payment. Second device or account: No (account B is used in the next test).. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A with Pro, signed in. Be outdoors for the walk step, with location allowed. Do not force-quit the app after this test; DT-SWITCH-02 follows straight on.

**Steps**

1. Open AI Coach, type a message, and do not send it.
2. Open Faith, open the prayer journal, start a new entry, type some text, and do not save.
3. Open Food, tap Add food, choose Manual, type a food name, then close it.
4. In Add food, open the Search tab and type "oats".
5. Open Progress photos, tap Add photo, type a note, then close it.
6. Open Train, tap Empty workout and complete two sets. Leave it unfinished.
7. Open Run, tap Outdoor walk, tap Start walk, and wait until it says Recording.
8. Go straight to Profile and tap Sign out.
9. Take a screenshot.
10. Look at the top of the screen for the blue location indicator. Take a screenshot.

**Expected result**

- Sign out lands on Sign in.
- Location stops: no blue indicator.

**It has failed if:** Sign out fails or shows an error; the app lands somewhere other than Sign in; the blue location indicator is still on; the app crashes.

**Evidence to keep:** DT-SWITCH-01-a.png (Sign in after sign-out), DT-SWITCH-01-b.png (status bar).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SWITCH-02

**B signs in straight away: nothing of A's is visible**

- Priority: **Critical**. Any of A's personal content shown to B exposes another account's private data.
- Platform: iOS. Payment: No payment. Second device or account: Yes: account B.. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** DT-SWITCH-01 just done, app not force-quit. Account B's e-mail and password.

**Steps**

1. Sign in as account B.
2. On Home, check for Resume workout and the Resume pill. Screenshot.
3. Open AI Coach and check the message box and conversations. Screenshot.
4. Open Faith, the prayer journal, and a new entry. Check it is empty. Screenshot.
5. Open Food, tap Add food, check Manual and the Search tab. Screenshot.
6. Open Progress photos and tap Add photo; check the note. Screenshot.
7. Open Train and tap Empty workout. Screenshot.
8. Open Run and tap Outdoor walk. Screenshot.
9. Open My Progress; check photos, steps and sleep. Screenshot.
10. Open Profile; check name and e-mail. Screenshot.
11. Open Plans & billing. Screenshot.
12. Tap each bottom tab once and screenshot anything unexpected.

**Expected result**

- Every form is empty.
- No Resume workout or pill.
- Run offers no unfinished walk.
- Photos, steps, sleep, conversations and profile are B's only.
- Plans & billing shows B's plan.
- Known from the code: in the same app session, Add food may still show A's search text "oats", and a tab may reopen A's last screen (possibly as "not found"). Record exactly what appears.

**It has failed if:** Any of A's personal content shown to B: A's draft text, workout sets, walk, photos, notes, steps, sleep, coach messages, name, e-mail or plan. "oats" or a "not found" screen should be recorded but are known behaviour.

**Evidence to keep:** DT-SWITCH-02-a.png onward, one per screen checked. Write down exactly what you saw on each.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SWITCH-03

**The same check after a relaunch**

- Priority: **Critical**. Any of A's data shown to B after a relaunch exposes another account's private data.
- Platform: iOS. Payment: No payment. Second device or account: Yes: account B.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** DT-SWITCH-02 done; account B signed in. Screen recording on for the relaunch.

**Steps**

1. Force-quit the app.
2. Tap the app icon. Write down whether the opening animation plays.
3. Repeat every check from DT-SWITCH-02: Home, AI Coach, prayer journal, Add food (Manual and Search), Add photo, Train > Empty workout, Run > Outdoor walk, My Progress, Profile, Plans & billing, each bottom tab. Screenshot each.

**Expected result**

- Same as DT-SWITCH-02: nothing of A's is visible.
- The session navigation memory is gone: no "oats" in Add food search.
- From the code: the opening does not play while A's unfinished workout copy is on the phone. Record whether it played.

**It has failed if:** Any of A's personal content is shown to B; "oats" still appears after the relaunch.

**Evidence to keep:** DT-SWITCH-03-a.mov (relaunch), then DT-SWITCH-03-b.png onward for each screen. Write down whether the opening played.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SWITCH-04

**Reminders and notifications that belong to the phone, not the account**

- Priority: **Critical**. If A's reminders fire while B is signed in, B sees another account's schedule and settings. That exposes another account's data.
- Platform: iOS. Payment: No payment. Second device or account: Yes: account B.. About 20 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A signed in. Notifications allowed for the app (Settings > Narrow Gate Fitness > Notifications, or Settings > Apps > Narrow Gate Fitness on iOS 18). Account B's e-mail and password. A clock to watch the reminder times.

**Steps**

1. As A, open Profile and tap Notifications.
2. Turn on Scheduled workouts and set it 3 minutes ahead of now.
3. Turn on Bible reading and set it 4 minutes ahead of now.
4. Tap Save. Write down both times.
5. Open Profile and tap Sign out.
6. Sign in as B (do not force-quit).
7. Open Profile and tap Notifications. Take a screenshot.
8. Wait until both reminder times have passed. Note whether any notification arrives.
9. If possible: as A, set a reminder 3 minutes ahead, then get the app to open as B without A signing out (for example after A's session expires). Wait past the reminder time and record what happens. If you cannot do this, mark this part Blocked and say why.

**Expected result**

- B's Notifications screen shows B's own settings (all off).
- Neither of A's reminders fires: signing out removed everything this app had scheduled.
- In the last part: when the app opens as B, it removes A's reminders and schedules B's.

**It has failed if:** A's Scheduled workouts or Bible reading reminder arrives while B is signed in; B's Notifications screen shows A's settings.

**Evidence to keep:** DT-SWITCH-04-a.png (A's settings), DT-SWITCH-04-b.png (B's settings), and a screenshot of any notification that arrives. Write down reminder times and what arrived when.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SWITCH-05

**A signs back in**

- Priority: **Critical**. If A's unfinished workout is not offered back, A loses logged workout data.
- Platform: iOS. Payment: No payment. Second device or account: Yes: account B (to sign out of).. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** DT-SWITCH-01 to 03 done; account B signed in.

**Steps**

1. Open Profile and tap Sign out.
2. Sign in as account A.
3. On Home, check for Resume workout. Tap it. Take a screenshot.
4. Check the AI Coach message box, the prayer journal new entry, Add food (Manual), and Add photo. Take a screenshot of each.
5. Open Run and tap Outdoor walk. Take a screenshot.

**Expected result**

- A's unfinished workout is offered again (Resume) with its two sets.
- A's form drafts are gone (cleared at sign-out).
- The GPS walk is gone: no "unfinished walk" offer.

**It has failed if:** No Resume workout, or fewer than two sets; A's typed drafts are still there; an unfinished walk is offered.

**Evidence to keep:** DT-SWITCH-05-a.png (workout), DT-SWITCH-05-b.png onward (forms), DT-SWITCH-05-x.png (Outdoor walk).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SWITCH-06

**The App Store purchase identity follows the account**

- Priority: **Critical**. If B gets A's Pro membership, a paid entitlement is granted to the wrong account. That is wrong money and entitlement handling.
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: Yes: account B, plus the sandbox Apple Account used for A's purchase in DT-IAP-02.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A has Pro from an App Store sandbox purchase (DT-IAP-02). No real card anywhere. Account B on Free. Do not tap Restore purchases in this test.

**Steps**

1. As A, open Profile and tap Sign out.
2. Sign in as account B.
3. Open Profile and tap Plans & billing.
4. Take a screenshot.
5. Do not tap Restore purchases.

**Expected result**

- B's current membership is B's own (Free).
- The screen offers B the purchase.
- A's subscription is not shown as B's.

**It has failed if:** B shows as Pro or shows A's subscription; Pro features unlock for B; the screen does not offer B a purchase.

**Evidence to keep:** DT-SWITCH-06-a.png (B's Plans & billing).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Subscriptions

### DT-IAP-01

**The Plans & billing screen**

- Priority: **Critical**. App Review commonly rejects a paywall that lacks clear renewal terms, Terms/Privacy links or a Restore purchases button, or that shows a website checkout inside the app. A wrong or missing price also risks charging money wrongly.
- Platform: iOS. Payment: No payment. Second device or account: No. Owner must confirm store products and RevenueCat are set up.. About 10 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so.

**Before you start.** Fill in the 'Build to test' table first (TestFlight build number, deployed commit from https://<site>/api/health). Sign in as account A, which must still be on Free. The owner must already have set up the App Store products (ngf_pro_monthly, ngf_pro_yearly), RevenueCat and the In-App Purchase capability; if not, mark the whole subscriptions section Blocked. No purchase is made in this test.

**Steps**

1. Open the Narrow Gate Fitness app and make sure you are signed in as account A.
2. Tap Profile.
3. Tap Plans & billing.
4. Watch the screen as it loads. Note whether 'Loading App Store prices…' appears briefly.
5. Take a screenshot of the top of the screen.
6. Tap the monthly option. Take a screenshot.
7. Tap the yearly option. Take a screenshot.
8. Scroll down slowly, taking a screenshot of each part, until you reach 'How to cancel'.
9. Tap the Terms of Service link, check it opens, then go back.
10. Tap the Privacy Policy link, check it opens, then go back.
11. Look over the whole screen for any button or link that would take you to pay on the website. Write down if you see one.

**Expected result**

- 'Loading App Store prices…' shows briefly.
- Free and Pro All Access are shown, with the App Store's monthly and yearly prices in your local currency. Yearly appears only if the App Store returns it; no made-up price.
- Renewal terms read: 'Payment is charged to your Apple Account when you confirm. Pro All Access renews automatically… Deleting the app or your Narrow Gate account does not cancel it. Refunds are handled by Apple.'
- Terms of Service · Privacy Policy links are shown (with '(drafts awaiting legal review)' until the final documents are set).
- A Restore purchases button is shown.
- No website checkout anywhere in the app.
- If the App Store can't be reached, the screen says: 'In-app purchases aren't available right now. Please update the app or try again later. Your current membership works everywhere you sign in.'

**It has failed if:** Prices never load or a price appears that the App Store did not provide; renewal terms, Terms/Privacy links or Restore purchases missing; any link or button to pay on the website; the app crashes or freezes on this screen.

**Evidence to keep:** Screenshots DT-IAP-01-a.png, -b.png, -c.png ... covering the whole screen from top to 'How to cancel', in both monthly and yearly views. Write down the prices shown and the date/time.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-02

**Buy Pro All Access monthly**

- Priority: **Critical**. A purchase that does not unlock Pro is failing to grant a paid purchase. Later Pro-only tests depend on it.
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: No. Owner must allow-list account A or turn on the server's sandbox setting.. About 15 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so.

**Before you start.** Account A on Free. Ask the owner to confirm that sandbox purchases count for A (A is on the admin 'Sandbox testers' list, or the server's sandbox setting is on) and write the answer in 'Build to test'. Use the TestFlight build only. Never use a real card: if the Apple sheet does not say it is a sandbox or TestFlight purchase, cancel it and stop.

**Steps**

1. Open the app signed in as account A.
2. Tap Profile, then Plans & billing.
3. Tap the monthly option.
4. Tap the subscribe button.
5. When Apple's purchase sheet slides up, take a screenshot. Check it says sandbox or TestFlight. If it does not, tap Cancel and stop.
6. Confirm the purchase on Apple's sheet (Face ID, Touch ID or password).
7. Take a screenshot of the message the app shows.
8. Take a screenshot of the Current membership area on Plans & billing.
9. Go back to Profile and take a screenshot of the current plan line.
10. Open Run, then Outdoor run. Take a screenshot showing whether Start run is available.
11. Open My Progress, then Body Scan. Take a screenshot.
12. Open the program library. Take a screenshot.

**Expected result**

- Apple's sheet marks the purchase as sandbox / TestFlight.
- After confirming: 'Welcome to Pro All Access. Thank you!'
- Current membership shows 'Pro All Access' with 'Billed through the App Store · Monthly · Renews <date>'.
- Profile shows 'Current plan: Pro All Access'.
- Pro features open at once: Start run available, Body Scan opens, full program library.

**It has failed if:** Apple sheet does not mention sandbox/TestFlight (stop at once); no thank-you message; plan stays Free; Pro features still locked; wrong billing detail; app crashes during or after the purchase.

**Evidence to keep:** DT-IAP-02-a.png (Apple sheet), -b.png (thank-you message), -c.png (Current membership), -d.png (Profile plan), -e/-f/-g.png (Run, Body Scan, program library). Write down the purchase time and renewal date shown.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-03

**A sandbox purchase that isn't counted**

- Priority: **Critical**. If a purchase that should not count unlocks Pro anyway, entitlement handling is wrong (the source's S1 'wrong money or entitlement handling').
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: Yes: a second Narrow Gate account that is NOT allow-listed (or a deployment with sandbox counting off), provided by the owner.. About 15 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so.

**Before you start.** Only possible if the owner gives you an account (not on the Sandbox testers list) or a deployment where sandbox purchases are not counted. If the owner can't, mark Blocked. The account must be on Free. Same no-real-card rule as DT-IAP-02.

**Steps**

1. Sign in to the app with the uncounted account the owner gave you.
2. Tap Profile, then Plans & billing.
3. Tap the monthly option, then the subscribe button.
4. Check Apple's sheet says sandbox or TestFlight; screenshot it. If it does not, cancel and stop.
5. Confirm the purchase.
6. Take a screenshot of the message the app shows.
7. Wait one minute.
8. Drag the Plans & billing screen down from the top and let go to refresh.
9. Take a screenshot of Current membership.

**Expected result**

- The app shows: 'Purchase received. Your membership will update in a moment. Pull down to refresh if it hasn't.'
- After refreshing, the plan is still Free.

**It has failed if:** Pro unlocks for this account; a different or no message; the app crashes or freezes.

**Evidence to keep:** DT-IAP-03-a.png (Apple sheet), -b.png (message), -c.png (after refresh). Note the times of purchase and refresh.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-04

**Cancel the purchase sheet**

- Priority: **High**. Core purchase flow; a wrong result would confuse members but Apple does not charge a cancelled sheet. Rises to critical if the plan changes or the app crashes.
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: No (any Free account).. About 5 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so.

**Before you start.** Any account on Free (for example C, or B before DT-IAP-10). TestFlight build. No real card.

**Steps**

1. Sign in with an account that is on Free.
2. Tap Profile, then Plans & billing.
3. Tap the subscribe button.
4. When Apple's sheet appears, close it without confirming (tap Cancel or the X, or swipe it down).
5. Take a screenshot of the message the app shows.
6. Drag the screen down to refresh and take a screenshot of Current membership.

**Expected result**

- The app shows: 'Purchase cancelled. You haven't been charged.'
- The plan does not change (still Free).

**It has failed if:** Plan changes to Pro; an error or no message; the app freezes or crashes after closing the sheet.

**Evidence to keep:** DT-IAP-04-a.png (message), -b.png (plan after refresh).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-05

**Switch from monthly to yearly**

- Priority: **Critical**. A change of billing period could charge the wrong amount or leave the paying member showing the wrong plan or losing Pro.
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: No.. About 25 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so.

**Before you start.** DT-IAP-02 passed: account A is a monthly Pro member. Apple applies this change at the next renewal, so you will need to wait (sandbox periods are sped up; the script does not say how long). No real card.

**Steps**

1. Open the app signed in as A (monthly Pro).
2. Tap Profile, then Plans & billing.
3. Tap the yearly option.
4. Read and screenshot the text under the button.
5. Tap 'Switch to yearly · <price>'.
6. Check Apple's sheet says sandbox or TestFlight; screenshot it.
7. Confirm on Apple's sheet.
8. Write down the time.
9. Later, after the next (sped-up) renewal, open Plans & billing again and drag down to refresh.
10. Screenshot Current membership and write down the time it first shows Yearly.

**Expected result**

- Text under the button: 'The App Store moves your membership to yearly billing; it confirms when the change takes effect.'
- Plans & billing shows Yearly once Apple applies the change (usually at renewal). Record when.
- Pro stays active throughout.

**It has failed if:** Switch button missing or does nothing; Pro is lost during or after the switch; Yearly never appears after renewal; a second subscription is created; crash.

**Evidence to keep:** DT-IAP-05-a.png (button text), -b.png (Apple sheet), -c.png (Plans & billing showing Yearly). Timestamps of confirming and of Yearly first appearing.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-06

**Turn off auto-renew; Manage subscription**

- Priority: **Critical**. Members must be able to cancel (App Review expects a working manage/cancel route), and a cancelled member must keep paid Pro until the end date; losing it early is failing to grant a paid purchase.
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: No.. About 15 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so.

**Before you start.** An active App Store Pro subscription (account A after DT-IAP-02 or DT-IAP-05). Note: after this test and DT-IAP-07, A will no longer have an active subscription.

**Steps**

1. Open the app signed in as A.
2. Tap Profile, then Plans & billing.
3. Tap Manage subscription.
4. Screenshot Apple's subscription screen that opens.
5. In Apple's screen, cancel the subscription and confirm.
6. Go back to the app.
7. Wait a few minutes (the server learns about the change by webhook).
8. Drag Plans & billing down from the top to refresh.
9. Screenshot the message and the membership detail.
10. Open a Pro feature (for example Run, then Outdoor run) and check it still works.

**Expected result**

- Manage subscription opens Apple's subscription management.
- After cancelling: 'Your membership is set to cancel. You keep Pro All Access until <date> and won't be charged again.'
- The detail line reads '… · Ends <date>'.
- Pro keeps working until that date.

**It has failed if:** Manage subscription does nothing or opens the wrong place; message never appears after refreshing; Pro lost straight away; still says Renews.

**Evidence to keep:** DT-IAP-06-a.png (Apple's manage screen), -b.png (set-to-cancel message), -c.png (Pro feature still open). Note time of cancelling and of the message appearing.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-07

**The subscription expires**

- Priority: **Critical**. On expiry nothing may be deleted; a failure would lose member data (runs, photos, Body Scans).
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: No.. About 30 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so.

**Before you start.** DT-IAP-06 done. Account A has Pro data saved: at least one run and one Body Scan (and progress photos). The script does not say how long the sped-up sandbox period takes; ask the owner if unsure.

**Steps**

1. Before expiry, take screenshots of a saved run, the progress photos and the Body Scan history.
2. Wait until the end date shown in DT-IAP-06 has passed.
3. Open the app as A, tap Profile, then Plans & billing.
4. Drag down to refresh. Screenshot Current membership.
5. Open a saved run. Screenshot it.
6. Open the progress photos. Screenshot them.
7. Open Body Scan history. Screenshot it.
8. Open Run, then Outdoor run. Screenshot what it shows.

**Expected result**

- Plan is back to Free.
- Nothing is deleted: saved runs, photos and Body Scans can still be viewed.
- Run → Outdoor run shows 'Live GPS recording is included with Pro All Access'.

**It has failed if:** Any saved run, photo or Body Scan is missing or won't open; plan stays Pro long after the end date; Outdoor run still allows recording; crash.

**Evidence to keep:** DT-IAP-07-a.png ... before/after screenshots of run, photos, Body Scan history, Outdoor run, Plans & billing. Note the end date and the time Free first appeared.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-08

**Restore after reinstalling**

- Priority: **Critical**. Restore purchases is a common App Review rejection point; failing to restore is failing to grant a paid purchase.
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: Yes: a second sandbox/TestFlight Apple Account that has never bought.. About 20 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so.

**Before you start.** Account A must have an ACTIVE App Store Pro subscription (after DT-IAP-07 it will have expired, so buy again as in DT-IAP-02 first). For step 2 you also need a second sandbox/TestFlight Apple Account that has never bought; ask the owner how to switch Apple Accounts for your build (for a development build: Settings > App Store > Sandbox Account).

**Steps**

1. Press and hold the Narrow Gate Fitness icon on the Home Screen, tap Remove App, then Delete App.
2. Open TestFlight and install the app again.
3. Open the app and sign in as A.
4. Tap Profile, then Plans & billing.
5. Tap Restore purchases.
6. Screenshot the 'Restoring…' message and then the result message.
7. Now switch the phone to the Apple Account that has never bought (as the owner tells you).
8. Open the app, go to Profile > Plans & billing, tap Restore purchases.
9. Screenshot the result message.

**Expected result**

- Part 1: 'Restoring…', then 'Purchases restored. You're on Pro All Access.'
- Part 2 (Apple Account that never bought): 'No active memberships were found for your App Store account.'

**It has failed if:** Restore button missing; restore shows an error or Free for a paying account; the never-bought Apple Account unlocks Pro; crash.

**Evidence to keep:** DT-IAP-08-a.png (Restoring…), -b.png (restored), -c.png (no memberships found). Timestamps.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-09

**Restore on another iPhone**

- Priority: **Critical**. Restoring a paid purchase on a new phone must work; failure is failing to restore a paid purchase.
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: Yes: a second iPhone on the same Apple Account.. About 20 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so. A second iPhone (any supported iOS) is also needed.

**Before you start.** A has an active App Store Pro subscription. You need a second iPhone signed in to the same sandbox/TestFlight Apple Account as the first. If you have no second iPhone, mark Blocked.

**Steps**

1. On the second iPhone, open TestFlight and install the same build.
2. Open the app and sign in as A.
3. Tap Profile, then Plans & billing.
4. Tap Restore purchases.
5. Screenshot the result message.
6. On both phones, open Profile > Plans & billing and screenshot Current membership.

**Expected result**

- 'Purchases restored. You're on Pro All Access.'
- Both phones show Pro.

**It has failed if:** Restore fails or shows Free; the first phone drops to Free; crash.

**Evidence to keep:** DT-IAP-09-a.png (restored message, second phone), -b.png and -c.png (membership on each phone). Record second phone model and iOS version.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-10

**Restore while signed in to a different Narrow Gate account**

- Priority: **Critical**. Moves a paid entitlement between two member accounts; a wrong result means one account keeps or loses paid access wrongly.
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: Yes: a second Narrow Gate account (B).. About 20 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so.

**Before you start.** A has an active App Store Pro subscription. Account B exists. This test is expected to MOVE Pro from A to B; if later tests need A on Pro, sign in as A and restore again afterwards (the script does not say this; check with the owner).

**Steps**

1. On the phone whose Apple Account bought Pro for A, sign out of the app.
2. Sign in as B.
3. Tap Profile, then Plans & billing.
4. Tap Restore purchases.
5. Screenshot the result message and B's Current membership.
6. Sign out and sign in as A (on any device).
7. Tap Profile, then Plans & billing, and drag down to refresh.
8. Screenshot A's Current membership.

**Expected result**

- B: 'Purchases restored. You're on Pro All Access.'
- A: back to Free.
- This is the designed behaviour (the purchase moves to the account that restored it). Record what you see.

**It has failed if:** B stays Free; both A and B end up on Pro; A stays Pro; error or crash.

**Evidence to keep:** DT-IAP-10-a.png (B restored), -b.png (B membership), -c.png (A membership). Timestamps.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-11

**Refund (if it can be tested)**

- Priority: **Critical**. Wrong entitlement handling (Pro kept after a refund) loses the business money but no member data, money or privacy; it is also a less common path. (Raised in review: The source's S1 list includes "wrong money or entitlement handling" (severity table, lines 140-145). Keeping Pro after a refund is the mirror image of DT-IAP-03, which is already critical, so the two should match.)
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: Possibly: a Mac with Xcode if using StoreKit testing; owner help.. About 20 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so. A Mac with Xcode may also be needed (see the next column).

**Before you start.** An active App Store sandbox subscription. You need Apple's sandbox refund tool, or StoreKit testing in Xcode for a development build. If neither is available to you, mark Blocked (likely for a TestFlight-only tester).

**Steps**

1. Ask the owner how to request a sandbox refund for your build. If there is no way, mark Blocked and stop.
2. Request the refund the way the owner described. Write down the time.
3. Open the app, tap Profile, then Plans & billing.
4. Drag down to refresh. Screenshot Current membership.
5. Try a Pro feature (Run > Outdoor run) and screenshot it.

**Expected result**

- Access ends at the refund time.
- Plans & billing shows Free.

**It has failed if:** Pro continues after the refund; plan never changes to Free; crash.

**Evidence to keep:** DT-IAP-11-a.png (Free after refund), -b.png (Pro feature locked). Times of the refund and of the change.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-12

**Billing problem (if it can be tested)**

- Priority: **Critical**. Member must be told to fix payment and keep access during the grace period; a failure harms a paying member's access or messaging but no data is lost. (Raised in review: The source expects that "access continues during the grace period" (lines 2278-2289). If a paying member loses Pro during that time, the app is failing to grant a paid purchase. The rubric marks that critical.)
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: Yes: a sandbox Apple Account with the billing-problem option.. About 30 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so.

**Before you start.** An active subscription on a sandbox Apple Account that offers a 'billing problem' option. If your account has no such option, mark Blocked.

**Steps**

1. Open the sandbox account settings (for a development build: Settings > App Store > Sandbox Account) and look for a billing problem option. If none, mark Blocked.
2. Turn on the billing problem option. Write down the time.
3. Wait for the next (sped-up) renewal.
4. Open the app, tap Profile, then Plans & billing, drag down to refresh.
5. Screenshot the message.
6. Open a Pro feature and screenshot it.

**Expected result**

- Message: 'App Store couldn't renew your membership. Update your payment method in your App Store account to keep Pro All Access.'
- Pro access continues during the grace period.

**It has failed if:** No message; Pro cut off at once during the grace period; wrong message; crash.

**Evidence to keep:** DT-IAP-12-a.png (message), -b.png (Pro still working). Timestamps of turning the option on and of the message appearing.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-13

**A website (Stripe) subscriber in the iPhone app**

- Priority: **Critical**. A paying website member must see Pro (else failing to grant a paid purchase), must not be offered a second subscription (double charge), and a Stripe billing button in the app breaks App Store rules.
- Platform: iOS. Payment: No payment. Second device or account: Yes: account W and a computer with a web browser for the Stripe test subscription.. About 10 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so. A computer with a web browser is also needed.

**Before you start.** Account W subscribed on the TEST website using Stripe test mode and Stripe test card numbers only (never a real card). Do this on the computer first.

**Steps**

1. On the computer, confirm W is subscribed to Pro on the test website (Stripe test mode).
2. On the iPhone, open the app and sign in as W.
3. Tap Profile, then Plans & billing.
4. Screenshot Current membership.
5. Scroll the whole screen and screenshot where the buy button would be.
6. Look for any 'Manage billing' (Stripe) button or any offer to buy Pro again. Write down what you see.

**Expected result**

- Current membership: 'Pro All Access' with 'Billed through Stripe on our website…'.
- In place of a buy button: 'Your membership was purchased outside the App Store. Manage it where you subscribed; it works here too.'
- No Stripe 'Manage billing' button inside the app.
- No second subscription offered.

**It has failed if:** W shows as Free; a buy button for Pro appears; a Stripe Manage billing button appears in the app; crash.

**Evidence to keep:** DT-IAP-13-a.png (membership), -b.png (message in place of buy button).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-14

**An App Store subscriber on the website**

- Priority: **Critical**. An App Store subscriber offered Stripe checkout on the website could be charged twice; showing them Free would fail to grant a paid purchase.
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: Yes: a computer with a web browser.. About 10 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so. A computer with a web browser is also needed.

**Before you start.** Account A has an active App Store sandbox subscription (buy or restore first if it lapsed). This test is done on a computer, not the iPhone. No purchase is made.

**Steps**

1. On the computer, open the test website in a browser.
2. Sign in as A.
3. Go to Profile, then Plans & billing.
4. Take a screenshot of the membership area.
5. Look for any Stripe checkout or 'buy Pro' button. Write down what you see.

**Expected result**

- 'Billed through the App Store'.
- 'Your membership is billed through the App Store. Manage or cancel it on your phone in your Apple Account subscription settings; it works here too.'
- No Stripe checkout for Pro.

**It has failed if:** Website shows A as Free; a Stripe checkout for Pro is offered; wrong text.

**Evidence to keep:** DT-IAP-14-a.png (computer screenshot of Plans & billing).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-15

**Buy yearly, then switch to monthly**

- Priority: **Critical**. A downgrade that loses Pro or double-charges is wrong money or entitlement handling.
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: Yes: a Free account and an Apple Account with no active test subscription. About 30 minutes.
- Device and iOS: One iPhone on iOS 26 (repeat on the iOS 16 or 17 phone if time allows). TestFlight build, with test purchases set up by the owner: purchases in a TestFlight build are test purchases with no charge, and Apple's sheet says so.

**Before you start.** A Free account (C or a new one), on an Apple Account with no active test subscription to this app. Test purchases set up by the owner as for DT-IAP-02. Never a real card: cancel any Apple sheet that does not say sandbox or TestFlight.

**Steps**

1. Open the app signed in as the Free account. Tap Profile, then Plans & billing.
2. Choose the yearly option and subscribe. Check Apple's sheet says sandbox or TestFlight; screenshot it; confirm.
3. Screenshot Current membership.
4. Choose the monthly option and the switch button. Read and screenshot the text under it. Confirm on Apple's sheet.
5. After the next (sped-up) renewal, open Plans & billing and drag down to refresh. Screenshot it.

**Expected result**

- After buying: Pro All Access, billed through the App Store, Yearly, with a renewal date; the price shown is Apple's ($149.99 in the US).
- Switching to monthly: the App Store applies it at renewal; Pro stays active throughout.
- After renewal: Monthly ($24.99 in the US).

**It has failed if:** Pro lost during the switch; two subscriptions; the plan never changes to Monthly; a price other than Apple's.

**Evidence to keep:** DT-IAP-15-a.png (Apple sheet), -b.png (Yearly), -c.png (switch text), -d.png (Monthly), with times.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-16

**Interrupted purchase in the sandbox**

- Priority: **High**. Interrupted purchases are a real-world path (new terms, payment checks); mishandling them is wrong entitlement handling.
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: Yes: a Mac with Xcode and a Sandbox Apple Account set to interrupt purchases. About 20 minutes.
- Device and iOS: One iPhone (either iOS version) running a development build from Xcode on a Mac, signed in to a Sandbox Apple Account (Settings > App Store > Sandbox Account on the iOS versions the repo's guides were written for; newer iOS may put it elsewhere).

**Before you start.** A development build run from Xcode (interrupted purchases are a sandbox-tester setting, so this does not apply to TestFlight). A Free account, and a Sandbox Apple Account the owner has set to interrupt purchases in App Store Connect (Users and Access, Sandbox, the tester's settings), if App Store Connect offers it. If it does not, mark Blocked and rely on DT-IAP-18.

**Steps**

1. Open Plans & billing as the Free account and subscribe monthly.
2. Follow Apple's prompts for the interrupted purchase (for example accepting new terms) until Apple returns you to the app.
3. Screenshot what the app shows.
4. Wait a minute, drag down on Plans & billing to refresh and screenshot it.

**Expected result**

- While interrupted: the app shows a calm message, not Pro and not an error loop.
- Once Apple completes the purchase: Pro All Access after refreshing.
- Exactly one subscription.

**It has failed if:** Pro granted before Apple completes the purchase; Pro never granted after it completes; an error loop; crash.

**Evidence to keep:** DT-IAP-16-a.png (during), -b.png (after).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-17

**Local StoreKit test from Xcode: both products, prices, buy and cancel**

- Priority: **High**. Checks the purchase sheet and prices before any sandbox setup; no real money and no real entitlement involved.
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: Yes: a Mac with Xcode. About 30 minutes.
- Device and iOS: A Mac with Xcode and the repository checked out, plus the iOS Simulator or one iPhone (any supported iOS) connected to the Mac. A Debug build run from Xcode, not TestFlight.

**Before you start.** A Mac with Xcode. Open ios/App/App.xcodeproj; the shared App scheme already uses NarrowGateFitness.storekit when run from Xcode (docs/device-testing/IOS_BACKUP_AND_STOREKIT.md, section 2). The app must load a server with purchases set up for testing; with purchases off the paywall shows no store prices, as intended. Purchases made this way never reach Apple, so the server never grants Pro: that is expected.

**Steps**

1. In Xcode, check Product, Scheme, Edit Scheme, Run, Options: StoreKit Configuration reads NarrowGateFitness.storekit.
2. Run the app (Product, Run) on the Simulator or a connected iPhone.
3. Open Profile, then Plans & billing. Screenshot the prices.
4. Start a monthly purchase and cancel Apple's sheet. Screenshot the app.
5. Start it again and confirm. Screenshot the app.
6. In Xcode, open Debug, StoreKit, Manage Transactions and screenshot the transaction.

**Expected result**

- The StoreKit Configuration is already set; no manual setup was needed.
- Both products show, at $24.99 a month and $149.99 a year.
- Cancelling returns to the paywall calmly, with nothing granted.
- Confirming creates one transaction in Xcode; the app does not show Pro (local transactions cannot be verified by the server).

**It has failed if:** The scheme does not have the StoreKit file set; wrong or missing prices; cancel shows an error loop; the app shows Pro from a local purchase; crash.

**Evidence to keep:** DT-IAP-17-a.png (scheme options), -b.png (prices), -c.png (after cancel), -d.png (after confirm), -e.png (Manage Transactions). Note the Xcode version.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-IAP-18

**Local StoreKit test: Ask to Buy, a failed purchase and Restore**

- Priority: **High**. These paths are hard to reach in the sandbox; mishandling them confuses buyers but involves no real money.
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: Yes: a Mac with Xcode. About 30 minutes.
- Device and iOS: A Mac with Xcode and the repository checked out, plus the iOS Simulator or one iPhone (any supported iOS) connected to the Mac. A Debug build run from Xcode, not TestFlight.

**Before you start.** DT-IAP-17 done, on the same Mac and run from Xcode.

**Steps**

1. With the .storekit file open in Xcode, turn on Ask to Buy (Editor menu). Start a purchase in the app. Screenshot the app.
2. Approve the request in Manage Transactions. Note what the app shows.
3. Turn Ask to Buy off. In the Editor menu, turn on failing transactions (choose a purchase error). Start a purchase. Screenshot the app.
4. Turn failing transactions off. Tap Restore purchases. Screenshot the app.
5. Speed up renewals (Editor, Subscription Renewal Rate) and watch two renewals in Manage Transactions.

**Expected result**

- Ask to Buy: the app shows a calm 'waiting for approval' style message, not an error and not Pro.
- A failed purchase: a clear message; nothing granted; the paywall still works.
- Restore: the app reports it calmly (the server cannot verify local transactions, so Pro is not granted).
- No crash at any point.

**It has failed if:** An error loop or crash; the app shows Pro from a pending, failed or local purchase; Restore hangs.

**Evidence to keep:** DT-IAP-18-a.png to -d.png, and the Xcode version.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Data export

### DT-EXP-01

**Download my data in the app**

- Priority: **High**. Members must be able to get their data; failure blocks this feature (and could trap the member on a JSON page) but no data is lost.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A with some data: a workout, a run, a photo, steps and sleep. Add Screen Recording to Control Center if needed (Settings > Control Center). Exports contain account data: keep evidence out of the code repository.

**Steps**

1. Swipe down from the top-right corner to open Control Center and start Screen Recording.
2. Open the app signed in as A.
3. Tap Profile, then Privacy & data.
4. Tap Download my data.
5. Watch what iOS shows (a save/share sheet, JSON text in the app, a download icon, or nothing).
6. If a save or share option appears, try to save the file to Files or share it to yourself.
7. If JSON text appears, look for a way to save or share it.
8. Try to get back to the normal app screens without force-quitting.
9. Stop the screen recording.
10. Write down exactly what happened at each step.

**Expected result**

- Not fixed by the code: record exactly what iOS shows.
- Pass only if you can get the file (or its full contents) out of the app AND get back to the app without force-quitting.
- JSON shown in the app with no way back is a Fail.

**It has failed if:** No way to save or share the file; stuck on a JSON page with no way back (must force-quit); crash.

**Evidence to keep:** DT-EXP-01-a.mov (screen recording of the whole attempt). Save the exported file if you got it. Note the time.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-EXP-02

**What the file contains**

- Priority: **Critical**. The file must contain only this member's data; anything of account B would expose another account's data. Missing tables would mean data the member asked for is not given.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a computer to open the file; account B must exist to check nothing of B's appears.. About 25 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build. A computer with a web browser is also needed.

**Before you start.** The export file from DT-EXP-01. If that failed, download it from the website on the computer instead and write down which you used. Account A should already have: an offline workout, a GPS run, Apple Health steps, sleep, progress photos and a Body Scan (from earlier sections). Photo links last only 1 hour, so check them soon after exporting.

**Steps**

1. Copy the export file to the computer.
2. Open it in a text editor or browser.
3. Find 'format' and check its value.
4. Find 'exported_at' and 'account'; check the id and e-mail are A's.
5. Find workout_sessions and workout_sets; look for the offline workout.
6. Find activities; look for the GPS run and its route.
7. Find daily_steps; check source says apple_health.
8. Find sleep_sessions and sleep_stages; check they are per-night figures with no raw heart-rate samples.
9. Find progress_photos and progress_photo_files; open one link in the browser (within an hour).
10. Find body_scans, body_scan_photos and body_scan_photo_files.
11. Search the file for account B's e-mail and anything of B's.

**Expected result**

- format is 'narrow-gate-fitness/export@1'; exported_at present; account has A's id and e-mail.
- workout_sessions / workout_sets include the offline workout.
- activities include the GPS run with its route.
- daily_steps with source 'apple_health'.
- sleep_sessions and sleep_stages (per-night figures, no raw heart-rate samples).
- progress_photos and progress_photo_files with links that work within an hour.
- body_scans, body_scan_photos and body_scan_photo_files present.
- Nothing belonging to B.

**It has failed if:** Any of B's data in the file; a listed section missing or empty when A has that data; photo links fail inside the hour; raw heart-rate samples present.

**Evidence to keep:** DT-EXP-02-a.json (the export file, kept in the private evidence folder), plus notes of which sections were found. Note the export time and when links were tested.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-EXP-03

**Deleted items are not exported**

- Priority: **Critical**. A deleted photo or run still appearing in full would be failing to delete member data on request.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a computer to search the file.. About 20 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build. A computer with a web browser is also needed.

**Before you start.** A run deleted in DT-GPS-13 and a photo deleted in DT-PHOTO-06 (write down what they were: date, time, distance). Count earlier exports: only 3 are allowed per hour.

**Steps**

1. Open the app as A. Tap Profile, then Privacy & data, then Download my data.
2. Get the file out as in DT-EXP-01 and copy it to the computer.
3. Open the file and search for the deleted photo (by date or id).
4. Search for the deleted run (by date, time or distance).
5. If the run is there, check deleted_at has a value and route, splits and gps_quality are empty (null).

**Expected result**

- The deleted photo is not in progress_photos or progress_photo_files.
- The deleted run is either absent, or present with deleted_at set and route, splits and gps_quality empty (null).

**It has failed if:** The deleted photo or its link appears; the deleted run appears with its route, splits or GPS quality still filled in.

**Evidence to keep:** DT-EXP-03-a.json (the export file) and notes of what was searched and found.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-EXP-04

**More than 3 exports in an hour**

- Priority: **Medium**. A limit on a less common path; failure is degraded behaviour, as long as the app stays usable.
- Platform: iOS. Payment: No payment. Second device or account: No.. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** None. Exports already done in the last hour count toward the 3.

**Steps**

1. Write down how many exports you did in the last hour.
2. Open the app, tap Profile, then Privacy & data.
3. Tap Download my data, write down the time, and come back to the app. Repeat until you have done four in one hour.
4. On the fourth tap, screenshot what the app shows.
5. Check you can still move around the app normally.

**Expected result**

- The fourth request is refused by the server (message 'Please wait before exporting again.').
- How the app shows this is not fixed by the code: record it.
- The app must stay usable.

**It has failed if:** The fourth export succeeds; the app gets stuck or crashes after the refusal.

**Evidence to keep:** DT-EXP-04-a.png (screen at the fourth attempt), with the times of all four attempts.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-EXP-05

**Export with no network**

- Priority: **Medium**. Less common path; failure is degraded behaviour with a workaround (reconnect and retry).
- Platform: iOS. Payment: No payment. Second device or account: No.. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** None.

**Steps**

1. Open the app and go to Profile.
2. Swipe down from the top-right corner to open Control Center and tap the airplane icon to turn on airplane mode.
3. Tap Privacy & data, then Download my data.
4. Screenshot what happens.
5. Turn airplane mode off in Control Center.
6. If a 'Try again' button is shown, tap it.
7. Check the app works normally again.

**Expected result**

- No file is produced.
- Either the 'You're offline' page appears or nothing happens (record which).
- After reconnecting, the app works normally.

**It has failed if:** App freezes or crashes; still broken after reconnecting; you must force-quit to recover.

**Evidence to keep:** DT-EXP-05-a.png (offline result), -b.png (app working after reconnecting).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Account deletion

### DT-DEL-01

**Mistakes are refused**

- Priority: **Critical**. If a wrong confirmation or wrong password still deletes the account, member data is lost.
- Platform: iOS. Payment: No payment. Second device or account: Yes: throwaway account C.. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Throwaway account C signed in. Do not type the correct DELETE and correct password together.

**Steps**

1. Open the app as C. Tap Profile, then Privacy & data, and scroll to Delete account.
2. Leave both fields empty and tap Delete my account. Screenshot the message.
3. Type 'delete' in lower case and the correct password. Tap Delete my account. Screenshot.
4. Type 'DELETE' in capitals and a wrong password. Tap Delete my account. Screenshot.
5. Make more wrong attempts until you have made five within 15 minutes. Screenshot the message.
6. Check C is still signed in and its data is still there.

**Expected result**

- Empty fields: 'Type DELETE to confirm.'
- Lower-case 'delete': 'Type DELETE to confirm.'
- Wrong password: 'That password isn't right.'
- Nothing is deleted.
- After five attempts in 15 minutes: 'Too many attempts. Please wait a few minutes and try again.'

**It has failed if:** The account is deleted; a mistake is accepted; no limit after five attempts; crash.

**Evidence to keep:** DT-DEL-01-a.png to -d.png (one per message), with times of each attempt.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-DEL-02

**Deleting a Free account**

- Priority: **Critical**. Failing to delete an account and its data on request is an App Review rejection and a privacy failure.
- Platform: iOS. Payment: No payment. Second device or account: Yes: throwaway account C; owner access to Supabase.. About 30 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account C on Free with: a logged workout, a progress photo, synced steps, an unfinished workout on the phone and a form draft. Ask the owner to be ready to check Supabase afterwards.

**Steps**

1. Open the app as C. Tap Profile, then Privacy & data.
2. Read the Delete account section and screenshot it.
3. Type DELETE (capitals) and C's password.
4. Tap Delete my account. Screenshot the 'Deleting…' state if you can.
5. Screenshot the screen you land on.
6. Force-quit the app: swipe up from the bottom and pause, then swipe the app away.
7. Open the app again and screenshot where it ends up.
8. Try to sign in as C. Screenshot the result.
9. Ask the owner to check the auth user is gone and C's folders are gone from the avatars, progress-photos and body-scans storage.

**Expected result**

- Section text: 'This cancels any subscription bought on this website and permanently deletes your account and data. It can't be undone.' and the form text, including 'If you subscribed through the App Store or Google Play, deleting your account doesn't stop those charges: cancel in your iPhone's Settings → your name → Subscriptions, or in Google Play → Payments & subscriptions.'
- 'Deleting…' shows.
- You are signed out, on the welcome page.
- After reopening, the app ends on the welcome page, not Sign in.
- Signing in as C fails.
- Owner: the auth user is gone and C's folders are gone from all three storage buckets.

**It has failed if:** Deletion fails or hangs; you can still sign in as C; after relaunch the app opens on Sign in; owner still finds C's user or files.

**Evidence to keep:** DT-DEL-02-a.png (Delete section), -b.png (landing page), -c.png (after relaunch), -d.png (failed sign-in). Owner note with time checked.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-DEL-03

**An App Store subscriber: the warning, and the subscription keeps running**

- Priority: **Critical**. Account deletion with a store subscription is an App Review focus; without the warning a member could keep being charged after deleting.
- Platform: iOS. Payment: Sandbox only (no real money). Second device or account: Yes: a separate account with an active sandbox subscription; owner access to RevenueCat.. About 25 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** An account with an active App Store sandbox Pro subscription (can be a fresh account that bought under DT-IAP-02 conditions). This account will be deleted. Owner ready to check RevenueCat.

**Steps**

1. Open the app as this account. Tap Profile, then Privacy & data.
2. Screenshot the Delete account section, including any warning above the form.
3. Type DELETE and the password, tap Delete my account.
4. Check you land on the welcome page, as in DT-DEL-02.
5. Open the iPhone Settings app, tap your name, then Subscriptions (sandbox subscriptions may be under the Sandbox Account settings).
6. Screenshot the subscription status.
7. Ask the owner to check the RevenueCat customer record is deleted.

**Expected result**

- Above the form: 'Your Pro All Access subscription is billed by the App Store. Deleting your account won't cancel it — cancel it first in your App Store subscription settings (Settings → your name → Subscriptions).' plus the form text from DT-DEL-02.
- Deletion completes as in DT-DEL-02.
- The Apple subscription is still active (deletion does not cancel it).
- Owner: the RevenueCat customer record is deleted.

**It has failed if:** No App Store warning; deletion fails; owner still finds the RevenueCat customer.

**Evidence to keep:** DT-DEL-03-a.png (warning), -b.png (welcome page), -c.png (Apple subscription still active). Owner note.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-DEL-04

**A website (Stripe test) subscriber**

- Priority: **Critical**. If deletion does not cancel the website subscription, the member keeps being charged after deleting.
- Platform: iOS. Payment: No payment. Second device or account: Yes: account W (or another Stripe test subscriber); owner access to Stripe test dashboard.. About 20 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** An account subscribed on the test website with Stripe test mode (can be W, at the end of the run, after DT-IAP-13). Never a real card. Owner ready to open the Stripe test dashboard.

**Steps**

1. Open the app signed in as the website subscriber.
2. Tap Profile, then Privacy & data, and scroll to Delete account.
3. Screenshot the form text.
4. Type DELETE and the password, tap Delete my account.
5. Screenshot where you land.
6. Ask the owner to open the Stripe test dashboard and check the subscription and customer.

**Expected result**

- Form says: 'A membership bought on this website is cancelled for you, with no further charges.'
- Deletion completes.
- Stripe shows the subscription cancelled and the customer deleted.

**It has failed if:** Form text missing; deletion fails; Stripe subscription still active or customer still present.

**Evidence to keep:** DT-DEL-04-a.png (form text), -b.png (after deletion). Owner screenshot of Stripe test dashboard.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-DEL-05

**The same phone afterwards**

- Priority: **Critical**. A new account seeing the deleted account's workouts, drafts or photos on the same phone would expose another account's data.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a new account D (new e-mail).. About 20 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** DT-DEL-02 done on this same phone. Have a new e-mail ready for a new account D.

**Steps**

1. On the welcome page, tap Start free.
2. Create account D with a new e-mail (confirm the e-mail in Safari if asked, then sign in in the app).
3. Finish onboarding.
4. Open Home; look for any Resume workout. Screenshot.
5. Open Train. Screenshot.
6. Open Run; look for any unfinished run. Screenshot.
7. Open the forms C had drafts in; check they are empty. Screenshot.
8. Open the photo dialog; check no photos of C appear. Screenshot.

**Expected result**

- Nothing of C's: no Resume workout, no unfinished run, empty forms, no photos.

**It has failed if:** Any Resume workout, unfinished run, draft text or photo from C appears for D.

**Evidence to keep:** DT-DEL-05-a.png to -e.png (Home, Train, Run, forms, photo dialog).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Health Connect

### DT-AHC-01

**Health Connect not installed**

- Priority: **High**. Checks that the app copes when Health Connect is missing. A failure is a crash or a misleading message on a less common setup. No member data, money or privacy is at risk because nothing can be read or saved.
- Platform: Android. Payment: No payment. Second device or account: Yes: needs an Android 9-13 phone (on Android 14+ Health Connect is built in and cannot be removed). No second account.. About 10 minutes.
- Device and iOS: Android phones, not an iPhone: one on Android 14 or later, and for the rows that say so an Android 9 to 13 phone with the Health Connect app.

**Before you start.** Use the older Android phone (Android 9 to 13). Health Connect must NOT be installed: if it is, open Play Store, search 'Health Connect', tap Uninstall. Install the online Narrow Gate test build, not the offline demo APK. Sign in as account A. Give wellness consent first: My Progress > Sleep & Recovery > tick 'I agree to store my sleep and wellness information in my account.' > tap Allow sleep logging. Write down the Android version (Settings > About phone).

**Steps**

1. Open Narrow Gate.
2. Tap Home, then My Progress.
3. On the Steps card, tap Sync Health Connect.
4. Take a screenshot (DT-AHC-01-a).
5. Go back to My Progress and tap Sleep & Recovery.
6. Wait 5 seconds without touching the screen.
7. Take a screenshot of the sleep source card (DT-AHC-01-b).
8. Tap Connect Health Connect.
9. Take a screenshot (DT-AHC-01-c).
10. Write down the Android version in your notes.

**Expected result**

- After step 3: red text 'Health Connect isn't available on this phone. Install or update Health Connect from the Play Store (Android 8 or newer).'
- After step 6: the card shows 'Connect Health Connect'. The automatic sync on opening fails quietly, with no message.
- After step 8: 'Health Connect isn't available on this phone. Install or update it from the Play Store.'
- No Health Connect permission screen opens at any point.
- The app does not crash.

**It has failed if:** The app crashes or freezes (S1). A permission screen opens. No message appears, or the message is different or points somewhere wrong (S3). An error message pops up by itself in step 6 when it should stay silent. Wording differences only are S4.

**Evidence to keep:** Screenshots DT-AHC-01-a (steps message), DT-AHC-01-b (sleep card after 5 s), DT-AHC-01-c (connect message). Note the phone model, Android version and time of each step. Keep files in a private folder outside the code repository.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-AHC-02

**Health Connect installed but out of date**

- Priority: **Medium**. Less common path (an old Health Connect version that needs an update). A failure means a confusing message or a missing permission screen, with an easy workaround (update Health Connect). No data, money or privacy at risk.
- Platform: Android. Payment: No payment. Second device or account: Yes: an Android 9-13 phone with an outdated Health Connect app. No second account.. About 20 minutes.
- Device and iOS: Android phones, not an iPhone: one on Android 14 or later, and for the rows that say so an Android 9 to 13 phone with the Health Connect app.

**Before you start.** Use an Android 9 to 13 phone with an old Health Connect app that Play Store says needs an update. If you cannot find one, mark this test Blocked and say why. Online Narrow Gate build installed, signed in as account A, wellness consent given (as in DT-AHC-01).

**Steps**

1. Open Narrow Gate and tap My Progress.
2. On the Steps card, tap Sync Health Connect.
3. Take a screenshot (DT-AHC-02-a).
4. Go to My Progress > Sleep & Recovery and tap Connect Health Connect.
5. Take a screenshot (DT-AHC-02-b).
6. Open Play Store, search 'Health Connect' and tap Update. Wait until it finishes.
7. Go back to Narrow Gate > My Progress > Steps card and tap Sync Health Connect again.
8. Take a screenshot of what opens (DT-AHC-02-c).
9. If the Health Connect permission screen opens, carry on as in DT-AHC-03.

**Expected result**

- Before the update, the same two messages as DT-AHC-01: 'Health Connect isn't available on this phone. Install or update Health Connect from the Play Store (Android 8 or newer).' and 'Health Connect isn't available on this phone. Install or update it from the Play Store.'
- The plugin's own text 'Health Connect needs an update.' is not shown.
- After the update, the Health Connect permission screen opens.

**It has failed if:** Crash (S1). No message, or a message that does not tell you to update. After updating, no permission screen opens and syncing still fails. Note it if 'Health Connect needs an update.' appears, because the source says it should not.

**Evidence to keep:** Screenshots DT-AHC-02-a, -b (before update) and -c (after update). Write down the Health Connect version before and after the update (Play Store > Health Connect > About this app).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-AHC-03

**First steps sync: the permission screen**

- Priority: **High**. This is the core steps feature. A failure means steps do not import, but nothing already saved is lost and no private data is exposed.
- Platform: Android. Payment: No payment. Second device or account: No. Run on the Android 14+ phone; also run on the Android 9-13 phone if you plan DT-AHC-13 there.. About 10 minutes.
- Device and iOS: Android phones, not an iPhone: one on Android 14 or later, and for the rows that say so an Android 9 to 13 phone with the Health Connect app.

**Before you start.** Use a phone where Health Connect is available (Android 14+, or Android 9-13 with the Health Connect app installed). Narrow Gate must never have asked for Health Connect access (a fresh install is easiest). The phone, a watch or a step app must have written steps to Health Connect for the last 7 days. Online build, signed in as account A. Pro is not needed.

**Steps**

1. Open Narrow Gate and tap My Progress.
2. On the Steps card, tap Sync Health Connect.
3. When the Health Connect permission screen opens, take a screenshot (DT-AHC-03-a).
4. Check which data types it lists.
5. Turn on Steps (or tap Allow).
6. Return to Narrow Gate (tap Back if it does not return by itself).
7. Watch the Steps card and take a screenshot once the message appears (DT-AHC-03-b).

**Expected result**

- The permission screen is for Narrow Gate Fitness and asks only to read Steps.
- After allowing: 'Syncing…', then a toast 'Synced N days from Health Connect.'
- The Steps card shows today's steps followed by '· Health Connect'.
- If Health Connect holds no steps: 'No steps found in Health Connect for the last 7 days. Check that your step-counting app writes to Health Connect.'

**It has failed if:** Crash (S1). The permission screen asks for other data types or for write access. No 'Syncing…' or toast. Steps do not appear, or the '· Health Connect' label is missing (S2). A 'no steps' message although Health Connect has steps.

**Evidence to keep:** Screenshots DT-AHC-03-a (permission screen) and DT-AHC-03-b (card after sync). Note the time of the sync and the number shown.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-AHC-04

**Only the five read permissions; the privacy-policy link**

- Priority: **Critical**. Checks the app cannot write or read health data beyond the five types it declares, and that the privacy-policy rationale opens. Extra access would expose private health data. Google Play review requires the rationale link, so a failure here blocks store approval.
- Platform: Android. Payment: No payment. Second device or account: No. Running it on both Android phones is useful because the link wording differs by version.. About 10 minutes.
- Device and iOS: Android phones, not an iPhone: one on Android 14 or later, and for the rows that say so an Android 9 to 13 phone with the Health Connect app.

**Before you start.** Finish DT-AHC-03 on this phone first. Find Health Connect's settings. Android 14+: open Settings and search 'Health Connect' (often Settings > Security & privacy > Privacy > Health Connect). Android 9-13: open the Health Connect app. Write down the path you used.

**Steps**

1. Open Health Connect's settings (see 'Before you start').
2. Tap App permissions.
3. Tap Narrow Gate Fitness.
4. Scroll through the whole list and take screenshots of all of it (DT-AHC-04-a, -b if needed).
5. Tap the link Health Connect offers to read the app's privacy policy. The wording depends on the Android version.
6. Take a screenshot of the page that opens (DT-AHC-04-c).
7. Read the title and the first sentence.

**Expected result**

- The list offers only Steps, Sleep, Heart rate, Heart rate variability and Respiratory rate.
- All five are read access only.
- There is no write access and no other data types (no distance, calories, weight, exercise and so on).
- The link opens a page titled 'Privacy Policy' that starts 'This page explains what Narrow Gate Fitness does with your information, including health data from Apple Health and Health Connect.'

**It has failed if:** Any write permission, or any data type other than the five. The privacy-policy link is missing, opens nothing, shows an error or a blank page, or shows a different page. Record any of these: Play review needs the rationale.

**Evidence to keep:** Screenshots of the full permission list (DT-AHC-04-a, -b) and of the privacy-policy page (DT-AHC-04-c). Note the Android version and the exact wording of the link.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-AHC-05

**Steps refused**

- Priority: **Critical**. Tests what happens when you say no to a permission. A crash on refusal is a classic store rejection. The test also checks that earlier step days are not deleted, so member data could be lost if it fails.
- Platform: Android. Payment: No payment. Second device or account: No.. About 10 minutes.
- Device and iOS: Android phones, not an iPhone: one on Android 14 or later, and for the rows that say so an Android 9 to 13 phone with the Health Connect app.

**Before you start.** Either use a fresh install of Narrow Gate, or turn Steps off: Health Connect > App permissions > Narrow Gate Fitness > turn off Steps. If step days are already saved, screenshot the Steps card first so you can compare.

**Steps**

1. Open Narrow Gate > My Progress.
2. On the Steps card, tap Sync Health Connect.
3. On the permission screen, leave Steps turned off. Tap Back.
4. Take a screenshot of the message (DT-AHC-05-a).
5. Tap Sync Health Connect again.
6. Note whether the permission screen opens again. If it does, leave Steps off and tap Back.
7. Repeat steps 5-6 until the screen stops appearing, or three times in total.
8. Write down how many times the permission screen appeared.
9. Check that step days saved earlier are still shown.

**Expected result**

- Message: 'Step access wasn't allowed. Open Health Connect > App permissions > Narrow Gate and allow Steps.'
- Nothing new is saved. Earlier days stay.
- The permission screen comes back on later taps until Android stops showing it. You record how many times.
- No crash.

**It has failed if:** Crash (S1). Earlier step days disappear (S1). Steps get saved anyway. No message, or the message points to the wrong place (S3).

**Evidence to keep:** Screenshot DT-AHC-05-a of the refusal message, more screenshots each time the permission screen reappears, and the count of reappearances. Before/after screenshots of the Steps card.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-AHC-06

**Steps match Health Connect**

- Priority: **Critical**. Checks the saved step totals are correct and that a synced day never wipes out a day the member typed in by hand. Wrong totals or an overwritten hand entry is corrupted member data.
- Platform: Android. Payment: No payment. Second device or account: Needs a computer to read the export. No second phone or account.. About 25 minutes.
- Device and iOS: Android phones, not an iPhone: one on Android 14 or later, and for the rows that say so an Android 9 to 13 phone with the Health Connect app. A computer with a web browser is also needed.

**Before you start.** Steps allowed and synced (DT-AHC-03 done). Have a computer ready to open the exported data file. Keep the export private: it contains account data.

**Steps**

1. Open Narrow Gate > My Progress. Write down today's number on the Steps card. Take a screenshot (DT-AHC-06-a).
2. Open Health Connect > Data and access > Activity > Steps (or open the source app).
3. Write down the daily step totals for today and the previous 6 days. Take screenshots (DT-AHC-06-b).
4. In Narrow Gate, go to Profile > Download my data (or do this from the website on the computer).
5. Open the downloaded file on the computer.
6. Find the daily_steps rows.
7. Compare each row's total with Health Connect's total for that date.
8. Check each row's source says 'health_connect'.
9. Check that days with no steps have no row.

**Expected result**

- Today's number on the card equals Health Connect's total for today (allowing for steps taken since the sync).
- Each daily_steps row equals Health Connect's daily total for that date, with source 'health_connect'.
- Days without steps have no row.
- A synced day replaces a hand entry for that day; a day with no steps never overwrites a hand entry.

**It has failed if:** Any total differs from Health Connect (S2). A day is missing or a day appears twice. A row exists for a day with no steps. Source is wrong. A hand entry was overwritten by a day with no steps (data loss).

**Evidence to keep:** Screenshot of the Steps card, screenshots of Health Connect's daily totals, and the exported file saved privately as DT-AHC-06-c.json. Write the 7 pairs of numbers in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-AHC-07

**Sleep: consent, permission screen, everything allowed**

- Priority: **Critical**. The main sleep import. It also covers the consent step for storing wellness data. If nights are saved with wrong stages or times, member data is corrupted. If import fails entirely, the core sleep feature is broken.
- Platform: Android. Payment: No payment. Second device or account: Needs a sleep-tracking watch, ring or app with at least two nights in Health Connect. No second account.. About 20 minutes.
- Device and iOS: Android phones, not an iPhone: one on Android 14 or later, and for the rows that say so an Android 9 to 13 phone with the Health Connect app.

**Before you start.** A watch, ring or app (Fitbit / Pixel Watch, Samsung Galaxy Watch with Samsung Health 6.22.5+, or Oura) that writes sleep with stages to Health Connect, with at least two recorded nights. Narrow Gate has never asked for sleep access. Signed in as account A. Pro is not needed.

**Steps**

1. Open Narrow Gate > My Progress > Sleep & Recovery.
2. Tick 'I agree to store my sleep and wellness information in my account.'
3. Tap Allow sleep logging.
4. Wait 5 seconds without touching the screen. Note whether the permission screen opens by itself.
5. If it did not open, tap Connect Health Connect.
6. Take a screenshot of the permission screen (DT-AHC-07-a).
7. Allow all four: Sleep, Heart rate, Heart rate variability, Respiratory rate.
8. Return to Narrow Gate. Take a screenshot of the message and the card (DT-AHC-07-b).
9. Open the most recent night. Take a screenshot (DT-AHC-07-c).
10. Open the same night in the source app (Fitbit, Samsung Health or Oura). Take a screenshot.
11. Compare stages, times, heart rate, HRV and breathing rate.
12. Repeat steps 9-11 for a second night.

**Expected result**

- The permission screen may open by itself right after consent. Record which happened.
- It asks to read Sleep, Heart rate, Heart rate variability and Respiratory rate.
- Message 'Health Connect: N added.' The card becomes '<device> via Health Connect' with 'Last synced just now · N new'.
- Nights show stages (light, deep, REM, awake); a session without stages shows as asleep.
- Each night shows 'Recorded by <device>', heart rate 'bpm average · min–max', HRV 'ms RMSSD · N readings', and respiratory rate.
- Stage totals never exceed time in bed and match the source app (rounding aside).

**It has failed if:** Crash (S1). A night is missing or appears twice (S2). Stage totals exceed time in bed or differ from the source app beyond rounding (S2). The permission screen asks for other types or write access. Heart rate, HRV or respiratory rate missing although allowed.

**Evidence to keep:** Screenshots DT-AHC-07-a (permission screen), -b (message and card), -c and -d (two nights in Narrow Gate), plus matching source-app screenshots. Write the stage minutes from both apps in Actual result. Keep files private: they show health data.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-AHC-08

**Partial permission: sleep only**

- Priority: **Critical**. A permission-refusal path: a crash here is a store rejection risk. It also checks the app does not make up heart-rate or breathing values it was not allowed to read, which would corrupt member data.
- Platform: Android. Payment: No payment. Second device or account: Needs the sleep watch/ring/app from DT-AHC-07. No second account.. About 50 minutes.
- Device and iOS: Android phones, not an iPhone: one on Android 14 or later, and for the rows that say so an Android 9 to 13 phone with the Health Connect app.

**Before you start.** DT-AHC-07 done (all four sleep types allowed, nights imported). Have a timer ready for a 30+ minute wait.

**Steps**

1. Open Health Connect > App permissions > Narrow Gate Fitness.
2. Turn off Heart rate, Heart rate variability and Respiratory rate. Leave Sleep on. Take a screenshot (DT-AHC-08-a).
3. Open Narrow Gate > Sleep & Recovery and tap Sync now.
4. If the permission screen opens, leave those three off and tap Back.
5. Take a screenshot of the message (DT-AHC-08-b).
6. Press Home and leave Narrow Gate for more than 30 minutes (set a timer).
7. Open Narrow Gate and go to the Sleep hub.
8. Note whether the permission screen opens again. If it does, leave the three off and tap Back.
9. Write down how many times the permission screen has appeared so far.
10. Open last night. Take a screenshot of the measurement tiles (DT-AHC-08-c).

**Expected result**

- The permission screen reopens at each sync while any of the four is not granted, including the automatic sync in step 7. Android may stop showing it. Record how often.
- After going back, the import still runs. Its message ends with 'heart rate, heart-rate variability, respiratory rate not allowed on this phone.'
- Last night's heart rate, HRV and breathing tiles say 'Not recorded'.
- Nothing is estimated.

**It has failed if:** Crash (S1). The tiles show numbers although access was off (made-up data). The import does not run at all. The message does not name the denied types. If the permission screen keeps opening every time the hub opens, record it as S3.

**Evidence to keep:** Screenshots DT-AHC-08-a (permissions), -b (message), -c (tiles), and one each time the permission screen appears. Note the times of each sync and the count of appearances.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-AHC-09

**Sleep refused**

- Priority: **Critical**. A permission-refusal path: a crash is a store rejection risk. It also checks nights imported earlier are not deleted, so member data could be lost if it fails.
- Platform: Android. Payment: No payment. Second device or account: No (sleep source only needed if you want earlier nights to check they stay).. About 10 minutes.
- Device and iOS: Android phones, not an iPhone: one on Android 14 or later, and for the rows that say so an Android 9 to 13 phone with the Health Connect app.

**Before you start.** Either a fresh install with wellness consent given, or Sleep turned off: Health Connect > App permissions > Narrow Gate Fitness > turn off Sleep. If nights are already imported, screenshot the sleep history first.

**Steps**

1. Open Narrow Gate > My Progress > Sleep & Recovery.
2. Tap Connect Health Connect (or Sync now).
3. On the permission screen, leave Sleep turned off. Tap Back.
4. Take a screenshot of the message (DT-AHC-09-a).
5. Open the sleep history and check that nights imported earlier are still there. Take a screenshot (DT-AHC-09-b).

**Expected result**

- Message: 'Sleep access wasn't allowed. Open Health Connect > App permissions > Narrow Gate and allow Sleep.'
- Nothing is imported.
- Nights imported earlier stay.

**It has failed if:** Crash (S1). Earlier nights disappear (S1). Nights are imported anyway. No message, or it points to the wrong place (S3).

**Evidence to keep:** Screenshots DT-AHC-09-a (message) and DT-AHC-09-b (history after), plus the 'before' history screenshot if nights existed.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-AHC-10

**All access revoked after importing**

- Priority: **Critical**. Revoking permissions after data is imported is a permission-denial path (crash risk) and must not delete anything already saved. A failure could lose member data.
- Platform: Android. Payment: No payment. Second device or account: Needs the sleep source so nights were imported earlier. No second account.. About 15 minutes.
- Device and iOS: Android phones, not an iPhone: one on Android 14 or later, and for the rows that say so an Android 9 to 13 phone with the Health Connect app.

**Before you start.** Steps and sleep already imported. Take screenshots of the Steps card and the sleep history first so you can compare.

**Steps**

1. Open Health Connect > App permissions > Narrow Gate Fitness.
2. Remove all permissions (turn everything off, or use 'Remove all' if offered). Confirm.
3. Switch back to Narrow Gate from Recents. Note whether the app reloaded or restarted.
4. Go to Sleep & Recovery and tap Sync now.
5. If the permission screen opens, do not allow anything. Tap Back.
6. Take a screenshot of the message (DT-AHC-10-a).
7. Go to My Progress > Steps card and tap Sync Health Connect.
8. If the permission screen opens, do not allow anything. Tap Back.
9. Take a screenshot of the message (DT-AHC-10-b).
10. Check that earlier nights and step days are still shown.

**Expected result**

- The permission screen may open, because access is missing.
- After refusing: 'Sleep access wasn't allowed…' and 'Step access wasn't allowed…'.
- Everything imported earlier stays.
- No crash.

**It has failed if:** Crash (S1). Imported nights or step days disappear (S1). No message, or a message that does not point to Health Connect > App permissions (S3).

**Evidence to keep:** Before screenshots, DT-AHC-10-a and -b (messages), and after screenshots of history and the Steps card. Note whether Android restarted the app.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-AHC-11

**Re-sync without duplicates; overlap with a hand entry**

- Priority: **Critical**. Checks that syncing again never creates duplicate nights and never overwrites a night the member entered by hand. Duplicates or an overwritten hand entry is corrupted or lost member data.
- Platform: Android. Payment: No payment. Second device or account: Needs the sleep source with imported nights. No second account.. About 15 minutes.
- Device and iOS: Android phones, not an iPhone: one on Android 14 or later, and for the rows that say so an Android 9 to 13 phone with the Health Connect app.

**Before you start.** All four sleep types allowed and nights imported (DT-AHC-07 done, or permissions turned back on after DT-AHC-08 to 10).

**Steps**

1. Open Narrow Gate > Sleep & Recovery and tap Sync now. Take a screenshot of the message (DT-AHC-11-a).
2. Tap Sync now again. Take a screenshot.
3. Pull the hub down to refresh. Take a screenshot.
4. Open the sleep history and check that no night appears twice.
5. Open Sleep settings and tap Delete imported entries. Confirm.
6. Enter a night by hand whose times overlap last night. Save it and note the times.
7. Tap Sync now. Take a screenshot of the message (DT-AHC-11-b).
8. Open your hand entry and check it is exactly as you typed it.

**Expected result**

- Steps 1-3: each time the message is 'Health Connect: 0 added, N already imported.' No night appears twice in history.
- Step 7: the message includes '1 skipped (overlap an entry you made)'.
- The hand entry stays as entered.

**It has failed if:** Any night shown twice (S2). A sync adds nights that were already imported. The imported night replaces or changes the hand entry (data loss, S1). No '1 skipped' in the message.

**Evidence to keep:** Screenshots of each sync message, the history list, and the hand entry before and after. Write the hand entry's times in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-AHC-12

**Background sync limits**

- Priority: **High**. Checks sleep syncs on opening and after 30 minutes away, and that steps wait for a tap. A failure means sleep or steps do not appear when expected, but nothing is lost: a manual sync still works.
- Platform: Android. Payment: No payment. Second device or account: Needs the sleep watch/ring worn overnight. Spans an evening and the next day; about 45 minutes of hands-on time. No second account.. About 45 minutes.
- Device and iOS: Android phones, not an iPhone: one on Android 14 or later, and for the rows that say so an Android 9 to 13 phone with the Health Connect app.

**Before you start.** Sleep connected with all access allowed. You need to wear the watch or ring overnight, so this runs from one evening to the next day. Have a timer for a 40-minute wait.

**Steps**

1. In the evening, open Narrow Gate > Sleep & Recovery and tap Sync now.
2. Open Recents and swipe Narrow Gate away to close it.
3. Sleep with the watch or ring on.
4. In the morning, open Health Connect or the source app and confirm last night is there.
5. Open Narrow Gate and go to Sleep & Recovery. Do not tap anything.
6. After 5 seconds, take a screenshot (DT-AHC-12-a).
7. Later in the day, press Home and leave Narrow Gate in the background for 40 minutes.
8. Bring Narrow Gate back while it is on the Sleep hub. Take a screenshot (DT-AHC-12-b).
9. Go to My Progress and write down today's number on the Steps card. Press Home.
10. Walk about 500 steps with Narrow Gate in the background.
11. Return to the Steps card without tapping Sync. Take a screenshot (DT-AHC-12-c) and compare the number.
12. Tap Sync Health Connect and note the new number.

**Expected result**

- Nothing is imported while the app is closed or in the background.
- Step 6: within a few seconds of opening the hub, last night appears ('Last synced just now · 1 new').
- Step 8: coming back after more than 30 minutes syncs by itself.
- Step 11: the step number has not changed. It only changes after Sync Health Connect is tapped.

**It has failed if:** Last night does not appear after opening the hub (S2). No automatic sync after 40 minutes away (S2). Steps change without tapping Sync (unexpected; record). Crash (S1).

**Evidence to keep:** Screenshots DT-AHC-12-a, -b, -c with times written down (evening sync time, morning open time, background start and return times, step numbers before and after).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-AHC-13

**Health Connect removed after connecting**

- Priority: **Critical**. Checks imported nights and step days survive Health Connect being removed, and that reconnecting adds no duplicates. A failure could lose or duplicate member data.
- Platform: Android. Payment: No payment. Second device or account: Yes: the Android 9-13 phone (Health Connect cannot be uninstalled on Android 14+), plus the sleep source. No second account.. About 25 minutes.
- Device and iOS: Android phones, not an iPhone: one on Android 14 or later, and for the rows that say so an Android 9 to 13 phone with the Health Connect app.

**Before you start.** Use the Android 9-13 phone. DT-AHC-03 and DT-AHC-07 must already be done on it, so steps and nights are imported. Screenshot the Steps card and sleep history first.

**Steps**

1. Open Play Store, search 'Health Connect' and tap Uninstall. Confirm.
2. Open Narrow Gate > Sleep & Recovery and tap Sync now. Take a screenshot (DT-AHC-13-a).
3. Go to My Progress > Steps card and tap Sync Health Connect. Take a screenshot (DT-AHC-13-b).
4. Check that imported nights and step days are still shown.
5. Open Play Store and install Health Connect again.
6. Open Narrow Gate > Sleep & Recovery and tap Sync now.
7. Note whether the permission screen opens. If it does, allow access and return.
8. Go to the Steps card and tap Sync Health Connect. Allow access if asked.
9. Take a screenshot of the results (DT-AHC-13-c).
10. Check the sleep history and steps for duplicates.

**Expected result**

- Steps 2-3: the two 'isn't available' messages from DT-AHC-01.
- Imported nights and step days stay.
- After reinstalling: record whether permissions survived (the permission screen opens if they did not).
- After allowing, syncing works and adds no duplicates.

**It has failed if:** Crash (S1). Imported nights or step days disappear (S1). Duplicate nights or days after reconnecting (S2). Syncing fails after reinstall and allowing access.

**Evidence to keep:** Before screenshots, DT-AHC-13-a, -b, -c, and after screenshots of history. Note the Health Connect version reinstalled and whether permissions survived.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-AHC-14

**Disconnect, remove imported nights, and nothing written to Health Connect**

- Priority: **Critical**. Checks the member can remove imported data on request, that hand entries are not deleted with it, and that the app never writes into Health Connect. Failure means data not deleted on request, member data lost, or health data written without permission.
- Platform: Android. Payment: No payment. Second device or account: Needs the sleep source with imported nights. No second account.. About 20 minutes.
- Device and iOS: Android phones, not an iPhone: one on Android 14 or later, and for the rows that say so an Android 9 to 13 phone with the Health Connect app.

**Before you start.** Nights imported from Health Connect. Have at least one hand-entered night too (for example the one from DT-AHC-11) so you can check it stays. Screenshot the sleep history first.

**Steps**

1. Open Narrow Gate > Sleep & Recovery and tap Manage.
2. Tap Connected devices, then Disconnect.
3. Read the message and take a screenshot. Tap confirm.
4. Back on the hub, take a screenshot of the card (DT-AHC-14-a).
5. Try tapping Connect Health Connect. Note whether it is disabled and whether anything explains why.
6. Open Sleep settings and tap Switch import on.
7. Tap Connect Health Connect again. Note whether it works.
8. Go to Manage > Connected devices and tap Disconnect and remove imported. Confirm.
9. Open the sleep history. Take a screenshot (DT-AHC-14-b).
10. Open Health Connect > App permissions (or Data and access) > Narrow Gate Fitness. Look for any data written by the app. Take a screenshot (DT-AHC-14-c).
11. Open the source app (Fitbit, Samsung Health or Oura) and check its sleep data is unchanged.

**Expected result**

- Step 3: message 'Imports stop and the connection is forgotten. Nights already imported stay unless you remove them below.'
- After disconnecting, nights stay. The card shows 'Connect Health Connect' with its button disabled (import is switched off) and no explanation on the card. Record whether that is clear (S3 if not).
- After Switch import on, the button works again.
- After Disconnect and remove imported: imported nights are gone; hand entries stay.
- Health Connect holds no data from Narrow Gate Fitness. The source app's data is unchanged.

**It has failed if:** Imported nights remain after 'Disconnect and remove imported' (data not deleted on request). Hand entries deleted (data loss, S1). Nights removed by plain Disconnect. Any data in Health Connect from Narrow Gate, or source-app data changed. Button stays disabled after switching import on. Disabled button with no explanation is S3.

**Evidence to keep:** Screenshots of the disconnect message, DT-AHC-14-a (card), -b (history after removal), -c (Health Connect, no Narrow Gate data), and the source app. Note the times.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________


## Accessibility: VoiceOver and larger text

Added on 11 December 2026 (E-28a), after the first 138 tests: **12 more rows, DT-A11Y-01 to DT-A11Y-12.** They are
in the totals at the top, in `beginner-checklist.csv`, in `device-test-results.csv` and in `beginner-checklist.xlsx`
(sorted in with the other High and Medium rows; the By area sheet has an Accessibility row). None has been run on a
phone yet. The automated checks that run in CI are described in `docs/ACCESSIBILITY_CHECKS.md`; they cannot judge what
VoiceOver actually says, which is what these rows are for.

**VoiceOver basics (read once before DT-A11Y-01).** Settings > Accessibility > Accessibility Shortcut > tick VoiceOver,
so a triple-click of the side button turns VoiceOver on and off. With VoiceOver on: swipe right with one finger = next
item, swipe left = previous item, double-tap anywhere = press the item in the black box, two-finger swipe up = read the
whole screen from the top, three-finger swipe up or down = scroll. If you get stuck, triple-click the side button to turn
VoiceOver off. Each item VoiceOver reads is shown in a black box (the "VoiceOver cursor").

**Severity for these rows:** S2 if something cannot be done at all with VoiceOver or at the larger text size (a button
you cannot reach or press, a step you cannot finish, text you cannot read at all); S3 if it can be done but is confusing
(a vague label such as "button", a wrong reading order, cut-off text you can still guess).

### DT-A11Y-01

**VoiceOver: the sign-in screen**

- Priority: **High**. A member who relies on VoiceOver must be able to sign in; otherwise nothing else can be used. No data, money or privacy at risk.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** TestFlight build installed. Account A's email and password to hand. Signed out (Profile > Sign out). VoiceOver shortcut set up as in "VoiceOver basics".

**Steps**

1. Open Narrow Gate Fitness and get to the sign-in screen ("Welcome back").
2. Triple-click the side button to turn VoiceOver on.
3. Touch the top of the screen, then swipe right one item at a time to the end of the screen. Write down what is read, in order.
4. When you reach the email box, double-tap it and type account A's email with the on-screen keyboard. Swipe right to the password box, double-tap and type the password.
5. Swipe right to the sign-in button and double-tap it.
6. Take a screenshot when Home appears (DT-A11Y-01-a).
7. Triple-click the side button to turn VoiceOver off.

**Expected result**

- The order is top to bottom: the heading "Welcome back" (announced as a heading), the short sentence under it, the email box, the password box, the sign-in button, then the "New here?" link.
- The boxes are announced by their names ("Email", "Password"), not just "text field". The password is not read aloud letter by letter.
- The sign-in button is announced with its words and "button". Double-tapping it signs you in and Home opens.

**It has failed if:** You cannot reach or press the sign-in button (S2). A box is read only as "text field" with no name (S3). The password is read out (S2, privacy). The order jumps around the screen (S3).

**Evidence to keep:** Your written list of what VoiceOver read in step 3, and DT-A11Y-01-a. Keep files in a private folder outside the repository.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-A11Y-02

**VoiceOver: Home and the tab bar**

- Priority: **High**. The tab bar is how every section is reached. If VoiceOver users cannot move between sections, most of the app is out of reach. No data, money or privacy at risk.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as account A. On Home.

**Steps**

1. Turn VoiceOver on (triple-click).
2. Two-finger swipe up to have the whole of Home read. Listen to the end. Note anything read as just "button", "image" or a file name.
3. Touch the tab bar at the bottom. Swipe left and right along it. Write down how each of the five tabs is announced.
4. Double-tap "Train". Listen to what is announced when the screen changes.
5. Swipe to the tab bar again and check how "Train" is announced now.
6. Go back to Home with the tab bar.
7. Turn VoiceOver off.

**Expected result**

- Home is read top to bottom in the order you see it; headings are announced as headings.
- Every button and link has words: no bare "button" and no icon file names. Decorative icons are skipped.
- The five tabs are announced as Home, Train, Nutrition, Faith and You. The tab you are on is announced as the current or selected one (for example "Train, current page").
- Changing tab moves the VoiceOver cursor to the new screen (not left on the old one).

**It has failed if:** A tab has no name or the wrong name (S2). You cannot tell which tab you are on (S3). Any item is read as just "button" or as an image file name (S3). The cursor gets lost after a tab change (S3).

**Evidence to keep:** Your notes of what was read, and a screenshot with the VoiceOver box on the current tab (DT-A11Y-02-a).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-A11Y-03

**VoiceOver: the training hub and a program**

- Priority: **Medium**. Reaching programs and exercises with VoiceOver. A failure makes training harder to start but nothing is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as account A. VoiceOver off.

**Steps**

1. Tap Train. Turn VoiceOver on.
2. Swipe right through the whole screen. Write down anything with no clear name.
3. Find the programs list, double-tap one program to open it, and swipe through its detail screen.
4. Find an exercise and open it. If a movement demonstration plays, check what VoiceOver says about it.
5. Turn VoiceOver off.

**Expected result**

- Each card and button on the training hub is read with words that say what it does (for example "Empty workout").
- A program's name, length and days per week are read.
- The movement demonstration has a description (it is a picture, so it should say what it shows) and its controls (replay, speed, enlarge) have names.

**It has failed if:** A control cannot be reached or pressed (S2). A control or picture has no name (S3).

**Evidence to keep:** Notes and one screenshot per screen with a problem (DT-A11Y-03-a, -b ...).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-A11Y-04

**VoiceOver: log a whole workout**

- Priority: **High**. Logging a workout is the app's core job. If it cannot be done with VoiceOver, a blind or low-vision member cannot use the app's main feature. Saved data is not at risk.
- Platform: iOS. Payment: No payment. Second device or account: No. About 20 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as account A. No workout in progress. VoiceOver off.

**Steps**

1. Tap Train, then Empty workout. Turn VoiceOver on.
2. Find and double-tap Add exercise. Search for "bench" with the keyboard, then pick a bench press from the results.
3. On the logger, swipe to set 1. Write down how the weight and reps are announced, and the buttons next to them that raise or lower them.
4. Set a weight and a number of reps, by typing or with the raise and lower buttons.
5. Swipe to the button that completes the set (the tick; VoiceOver may call it "Done") and double-tap it. Listen.
6. Log one more set the same way.
7. Find the button to finish the workout and double-tap it. Follow the finish screen to the end.
8. Turn VoiceOver off. Open Train > history and check the workout is there with both sets.

**Expected result**

- The search results are announced as you type (the list updates and VoiceOver can read it).
- Weight and reps are announced with what they are (weight, reps) and their value, not just "text field" or a bare number. The raise and lower buttons say what they change (for example "More reps", "Less reps").
- The button that completes the set has a name (for example "Done"). After it is pressed, the change (the next set, or the rest timer starting) is announced or easy to find.
- The workout can be finished and saved without turning VoiceOver off. Both sets are in the history with the right numbers.

**It has failed if:** Any step cannot be done with VoiceOver on (S2). A set is saved with the wrong numbers or lost (S1, data). Weight, reps or the complete button have no useful name (S3).

**Evidence to keep:** Screenshots of the logger with VoiceOver on (DT-A11Y-04-a) and the saved workout in history (DT-A11Y-04-b). Write down the numbers you entered.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-A11Y-05

**VoiceOver: the rest timer**

- Priority: **High**. The rest timer starts after every set. If VoiceOver reads it every second it drowns out everything else; if its buttons have no names they cannot be used. No data at risk.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Run DT-REST-01 first, so notifications are allowed. Signed in as account A with a workout open in the logger and an exercise added. VoiceOver on.

**Steps**

1. Complete a set (double-tap its tick button) so the rest timer starts.
2. Wait 20 seconds without touching the screen. Note whether VoiceOver keeps speaking the time on its own.
3. Swipe to the rest timer. Listen to how it is announced.
4. Swipe through its buttons and write down each name. Double-tap the one that adds time, then the one that takes time away.
5. Let the rest run to zero, or double-tap Skip. Listen for what is announced when the rest ends.

**Expected result**

- The timer is announced as a rest timer with the time left when you move to it, but VoiceOver does not read the time aloud every second on its own.
- The buttons have names that say what they do (add time, take time away, skip), not just "+15" or "button".
- When the rest ends, you can tell: the "Rest complete" banner (if it appears) is read, or the timer disappears and the next set is easy to find.

**It has failed if:** VoiceOver reads the countdown continuously (S3). A timer button has no name or cannot be pressed (S2). The end of the rest cannot be noticed at all (S3).

**Evidence to keep:** Notes of what was read, and a screenshot with the VoiceOver box on the timer (DT-A11Y-05-a).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-A11Y-06

**VoiceOver: Nutrition, adding a food**

- Priority: **Medium**. Logging food with VoiceOver. A failure makes the diary hard to use; nothing saved is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as account A. VoiceOver off. An internet connection (food search needs it).

**Steps**

1. Tap Nutrition. Turn VoiceOver on. Two-finger swipe up to hear the summary at the top.
2. Find the button to add a food to a meal and double-tap it.
3. Type "banana" in the search box. Swipe through the first three results; write down what is read for each.
4. Double-tap one, choose an amount, and add it.
5. Swipe back to the day's summary and check the totals changed.
6. Turn VoiceOver off.

**Expected result**

- The summary reads calories and the main nutrients with their units (for example "kilocalories", "grams"), not bare numbers.
- Each search result reads the food's name and its calories. A missing value is read as unknown, never as zero.
- The amount controls have names, and the food can be added with VoiceOver on.

**It has failed if:** A food cannot be added with VoiceOver (S2). Numbers are read with no unit or no label (S3). A missing value is read as 0 (S3).

**Evidence to keep:** Notes, and a screenshot of a search result with the VoiceOver box on it (DT-A11Y-06-a).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-A11Y-07

**VoiceOver: Faith and the Bible reader**

- Priority: **Medium**. Reading Scripture with VoiceOver. A failure makes the Faith section hard to use; nothing is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as account A. VoiceOver off.

**Steps**

1. Tap Faith. Turn VoiceOver on. Swipe through the Faith screen and note anything with no clear name (the cross icon should be skipped or named, never read as an image file).
2. Open the Bible, then John, then chapter 3.
3. Two-finger swipe up to have the chapter read. Let it read at least verses 1 to 5.
4. Swipe through a few verses one at a time. Note whether verse numbers are read with each verse.
5. Find the buttons to go to the next and previous chapter and use one.
6. Turn VoiceOver off.

**Expected result**

- The chapter is read in order with its heading ("John 3" or similar). Verse numbers are read once with each verse, not merged into the words.
- The Scripture text is read exactly as written (Berean Standard Bible), with no extra symbols read aloud.
- Next and previous chapter buttons have names that say where they go.

**It has failed if:** The chapter cannot be read through (S2). Verses are read out of order, or numbers run into the words so the text is confusing (S3). Navigation buttons have no names (S3).

**Evidence to keep:** Notes, and a screenshot with the VoiceOver box on a verse (DT-A11Y-07-a).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-A11Y-08

**VoiceOver: progress charts**

- Priority: **Medium**. Charts are pictures; a VoiceOver user needs the numbers another way. A failure hides progress information; nothing is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as account A, which has at least two logged workouts (from DT-A11Y-04 or earlier tests). VoiceOver off.

**Steps**

1. Tap Home, then My Progress. Turn VoiceOver on.
2. Swipe to the first chart. Listen to how it is announced.
3. Find the button next to the chart's title that shows the numbers as a table, and double-tap it.
4. Swipe through the table. Write down whether each row reads a date and a value with its unit.
5. Double-tap the button again to go back to the chart.
6. Repeat steps 2 to 4 for one more chart. Turn VoiceOver off.

**Expected result**

- Each chart is announced by its title.
- A button named "Show <chart name> as table" is next to the title; the table reads each date with its value and unit.
- The button then reads "Show <chart name> as chart" and switches back.

**It has failed if:** A chart's numbers cannot be reached at all with VoiceOver (S2). The table reads values without dates or units (S3).

**Evidence to keep:** Notes, and a screenshot of a chart in table view with VoiceOver on (DT-A11Y-08-a).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-A11Y-09

**VoiceOver: Profile, settings and the membership screen**

- Priority: **Medium**. Settings and the plan screen must be usable and the prices read correctly. No purchase is made in this test.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as account A on the Free plan. VoiceOver off. Do not buy anything in this test.

**Steps**

1. Tap You (the last tab). Turn VoiceOver on. Swipe through the Profile screen.
2. On the same screen, swipe to the Text size choices and to Reduce motion. Note how each is announced, and change Text size to Large and back.
3. Open Preferences and swipe through it. Then go back and open the membership (billing) screen. Swipe through the plans. Write down exactly how the prices are read.
4. Stop at the buttons to choose a plan. Do not double-tap them. Note their names.
5. Turn VoiceOver off.

**Expected result**

- Text size is announced as a group of three choices with the selected one marked; Reduce motion is announced as a switch with its on/off state.
- The Pro prices are read as $24.99 a month and $149.99 a year (no other amounts).
- Each plan button says which plan and period it is for.

**It has failed if:** A setting cannot be changed with VoiceOver (S2). A price is read wrongly or a plan button does not say which plan it is (S2, money). Choices are read with no selected state (S3).

**Evidence to keep:** Notes of exactly how the prices were read, and a screenshot of the plans with VoiceOver on (DT-A11Y-09-a). No purchase.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-A11Y-10

**Larger Text (iPhone's text size setting) at its largest**

- Priority: **High**. Many members raise the iPhone's text size. If the app ignores it, or breaks at large sizes, they cannot read it. No data at risk.
- Platform: iOS. Payment: No payment. Second device or account: No. About 20 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as account A. VoiceOver off. In the app, You > Text size is set to Default. Note: the code was not found to follow the iPhone's text size setting (it has no Dynamic Type support as of 11 December 2026), so step 3 may show no change. Record exactly what you see; that is the purpose of this test.

**Steps**

1. Take a screenshot of Home at normal size (DT-A11Y-10-a).
2. Open Settings > Accessibility > Display & Text Size > Larger Text. Turn on Larger Accessibility Sizes and drag the slider all the way to the right.
3. Go back to Narrow Gate Fitness (swipe up and close it from the app switcher, then open it again). Take a screenshot of Home (DT-A11Y-10-b).
4. Visit Train, Nutrition, Faith, a Bible chapter, My Progress, You, Preferences and the membership screen. On each, scroll to the bottom.
5. On each screen check: does the text get bigger than in step 1? Is any text cut off or overlapping? Can you scroll sideways? Is any button's text cut off or running outside the button?
6. Put the Larger Text slider back to the middle and turn Larger Accessibility Sizes off.

**Expected result**

- Either the app's text grows with the setting, or it stays at its normal size (the expected result from the code today). Write down which.
- In both cases, nothing is cut off or overlapping, nothing scrolls sideways, and every button's words fit inside it.
- The iPhone's own parts (the status bar, the keyboard, notification banners) do grow; that is iOS, not the app.

**It has failed if:** Text is cut off, overlaps other text, or the page scrolls sideways (S2 if it hides something you need, otherwise S3). If the app text does not grow at all, record it as a finding (S3) so the owner can decide whether to support the iPhone's text size.

**Evidence to keep:** DT-A11Y-10-a and -b, plus a screenshot of every screen with a problem (DT-A11Y-10-c, -d ...).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-A11Y-11

**The app's own Extra large text size on every main screen**

- Priority: **High**. The app's own text-size setting is the way to enlarge its text. If screens break at Extra large, members who need it cannot use them. No data at risk.
- Platform: iOS. Payment: No payment. Second device or account: No. About 20 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as account A. iPhone text size back to normal (after DT-A11Y-10). Use the smallest iPhone you have, if you have more than one.

**Steps**

1. Open You (the last tab), find Text size and choose Extra large. Also turn Reduce motion on.
2. Visit Home, Train, Nutrition, Faith, John 3 in the Bible, My Progress, You, Preferences and the membership screen. Scroll each to the bottom.
3. On each, check: text is visibly larger than before; nothing cut off or overlapping; no sideways scrolling; the last item can be scrolled clear of the tab bar; every button's words are fully inside the button.
4. Take a screenshot of Home (DT-A11Y-11-a) and of any screen with a problem.
5. Look in particular at Home's "Start today's workout" button, the "Choose a journey" button on Faith, and "Apply new schedule" in Preferences. The automated check had found that at twice the normal text size these three labels ran past the edge of their buttons (A11Y-K1 to K3). On 11 December 2026 these buttons were changed to let their labels wrap onto a second line; the browser check of that fix is still pending (see `docs/ACCESSIBILITY_CHECKS.md`). Note whether any of these labels still runs past the edge of its button at Extra large on the phone.
6. Set Text size back to Default and Reduce motion off.

**Expected result**

- Every screen is readable at Extra large: larger text, nothing cut off, no sideways scrolling, nothing hidden under the tab bar.
- The three buttons named in step 5 show their whole label (if one does not, write it down; the fix for this is not yet confirmed).

**It has failed if:** Any screen has text cut off, overlapping, or hidden under the tab bar, or scrolls sideways (S3; S2 if it hides a button you need).

**Evidence to keep:** DT-A11Y-11-a and a screenshot of each problem, named with the screen.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-A11Y-12

**Log a workout and use the rest timer at Extra large text with Bold Text and Display Zoom**

- Priority: **Medium**. The logger is the busiest screen. It must stay usable for members who enlarge everything. Saved data is not at risk unless a value goes into the wrong box.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as account A, no workout in progress. In the app: Text size Extra large. On the iPhone: Settings > Accessibility > Display & Text Size > Bold Text on; Settings > Display & Brightness > Display Zoom > Larger Text (the phone restarts its screen).

**Steps**

1. Tap Train > Empty workout. Add one exercise.
2. Type a weight and reps in set 1 and tick it. Check that the numbers went into the right boxes and are fully visible.
3. While the rest timer runs, use its add-time, take-time and Skip buttons.
4. Log a second set, then finish the workout.
5. Take a screenshot of the logger during step 2 (DT-A11Y-12-a) and during step 3 (DT-A11Y-12-b).
6. Check Train > history shows both sets with the right numbers.
7. Put Display Zoom back to Default, Bold Text off, and the app's Text size back to Default.

**Expected result**

- The set row's boxes, the tick button and the rest timer's buttons are all on screen without sideways scrolling, large enough to tap, and their numbers are not cut off.
- The workout saves with the right numbers.

**It has failed if:** A box, the tick button or a timer button is off the screen or cannot be tapped (S2). A value is cut off so you cannot check it (S3). A value is saved in the wrong field or lost (S1, data).

**Evidence to keep:** DT-A11Y-12-a and -b, and the history screenshot. Write down the numbers you entered.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Added on 14 December 2026: the rest of the iPhone checklist

**38 more rows** (all still to be run), so every numbered test in `docs/production-consolidation/IPHONE_DEVICE_TESTING.md` and every required iPhone check now has a row here, in `beginner-checklist.csv`, in `device-test-results.csv` and in `beginner-checklist.xlsx`: wake-up alarm, reminders and lock-screen text, keyboard, screen edges, backups (Mac), IPv6-only networks, email links, speed and Low Power Mode, the store build's inspectability, onboarding and workout basics, run recovery and the run map, and the rest of the purchase matrix (DT-IAP-15 to DT-IAP-18, in the Subscriptions section above). `tests/unit/device-checklist-coverage.test.ts` keeps the lists in step. These rows are written from that checklist and from the code; they are not in `DEVICE_TEST_SCRIPT.md`.

**Every row now has a Device and iOS line** (a column in the CSV and the workbook): which phone and iOS version it needs, and any Mac or watch. Record the phone model and iOS version with each result (`device_model` and `os_version` in `device-test-results.csv`). Speed targets in the DT-PERF rows are projected, not measured.

## Wake-up alarm

### DT-ALARM-01

**Alarm with the phone locked, on silent and under Sleep Focus**

- Priority: **High**. A member who relies on it could oversleep. The results also decide whether it is renamed a wake-up reminder or moved to Apple's own alarm feature on iOS 26.
- Platform: iOS. Payment: No payment. Second device or account: No. About 25 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as account A. Notifications allowed for Narrow Gate Fitness (DT-REST-01). The app is closed (force-quit). Write down the build number and the iOS version.

**Steps**

1. Open My Progress, then Sleep & Recovery, then Wake-up alarm.
2. Read the 'What to expect' card and take a screenshot.
3. Set Wake time to 3 minutes from now, tick today in Days, choose a Snooze length and tap Save alarm.
4. Check that 'Next alarms' lists today's time. Take a screenshot.
5. Force-quit the app and lock the phone with the Ring/Silent switch on ring. Wait for the alarm. Write down what you hear and feel, and the clock time.
6. Repeat steps 3 to 5 with the switch on silent.
7. Repeat steps 3 to 5 with Sleep Focus (or Do Not Disturb) on.
8. Repeat steps 3 to 5 with Low Power Mode on.

**Expected result**

- The 'What to expect' card says plainly that this is a reminder notification, not the iPhone's own alarm.
- With the ring switch on: one notification arrives at the set minute on the lock screen, with its sound.
- On silent, under Focus and in Low Power Mode: record exactly what happens (sound, vibration, banner, nothing). iOS may silence a notification in these modes; the screen must not promise otherwise.
- The app does not need to be open for the notification to arrive.

**It has failed if:** No notification at all with the ring switch on; it arrives more than a minute late; the screen promises it will sound on silent or under Focus and it does not; the app crashes when saving.

**Evidence to keep:** DT-ALARM-01-a.png ('What to expect'), -b.png (Next alarms), and one note per run: mode, set time, arrival time, what you heard and felt.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-ALARM-02

**Snooze and I'm up from the lock screen; follow-up rings once**

- Priority: **High**. Duplicate or endless rings are a broken feature and annoy members; no data, money or privacy is at risk.
- Platform: iOS. Payment: No payment. Second device or account: No. About 20 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** DT-ALARM-01 done. Signed in as A. App closed, phone locked, ring switch on.

**Steps**

1. Set the alarm 2 minutes ahead and lock the phone.
2. When it arrives, do not answer it. Wait for the follow-up ring and write down the time.
3. On the follow-up, long-press the notification and tap Snooze. Write down the time.
4. Wait for the snoozed ring and write down the time and how many rings arrive.
5. On that ring, tap I'm up.
6. Note which screen opens, then reopen Wake-up alarm and take a screenshot of 'Next alarms'.
7. Wait 15 minutes with the phone locked and note any further ring.

**Expected result**

- One follow-up ring if the first is not answered.
- Snooze gives exactly one ring after the snooze time (not two).
- I'm up opens the morning check-in, and no further ring arrives that morning.
- Tomorrow's alarm is still listed under 'Next alarms'.

**It has failed if:** Two rings for one snooze; rings continue after I'm up; I'm up opens the wrong screen; tomorrow's alarm disappears; crash.

**Evidence to keep:** Times of every ring, DT-ALARM-02-a.png (screen opened by I'm up), -b.png (Next alarms afterwards).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Reminders and lock-screen text

### DT-REM-01

**Workout and Faith reminders arrive and open the right screen**

- Priority: **High**. Reminders are a core habit feature. A failure is a broken feature; no data, money or privacy is at risk.
- Platform: iOS. Payment: No payment. Second device or account: No. About 20 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as A. Notifications allowed. Lock-screen previews: Settings > Notifications > Show Previews: Always.

**Steps**

1. Open Profile, then Notifications. Turn on a workout reminder and a Faith reminder, each 2 minutes apart, starting 3 minutes from now.
2. Force-quit the app and lock the phone.
3. When each reminder arrives, take a screenshot of the lock screen and write down the time.
4. Tap the second reminder.
5. Note which screen the app opens on.

**Expected result**

- Each reminder arrives once, at its time, with the app closed.
- Tapping a reminder opens the screen it is about (for example the workout or the Faith screen), not Home.
- No reminder arrives twice.

**It has failed if:** A reminder is missing, late by more than a minute, or arrives twice; tapping it opens Home or the wrong screen; crash.

**Evidence to keep:** DT-REM-01-a.png and -b.png (lock screen), and the arrival times.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-REM-02

**Quiet hours and a time-zone change**

- Priority: **Medium**. Wrong-time reminders are an edge case for travellers; annoying but no data, money or privacy is at risk.
- Platform: iOS. Payment: No payment. Second device or account: No. About 25 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** DT-REM-01 done. Signed in as A with at least two reminders on.

**Steps**

1. Open Profile, then Notifications. Set quiet hours that cover the next 30 minutes and put one reminder inside them.
2. Lock the phone and wait past that reminder's time. Note whether anything arrives.
3. Turn quiet hours off again.
4. Open Settings > General > Date & Time, turn off Set Automatically and choose a time zone 8 hours away.
5. Reopen the app, then open Profile, then Notifications. Take a screenshot.
6. Put the time zone back to automatic and reopen the app.

**Expected result**

- Nothing arrives inside quiet hours.
- After the time-zone change, reminders are rescheduled to the same local times in the new zone, and none falls inside quiet hours.
- After switching back, the times are right again.

**It has failed if:** A reminder arrives inside quiet hours; after the time-zone change a reminder fires at the old zone's time or not at all; crash.

**Evidence to keep:** DT-REM-02-a.png (Notifications after the change) and a note of any arrivals with their times.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-REM-03

**Faith reminder text on the lock screen stays private by default**

- Priority: **Critical**. Religious content on a lock screen can reveal a member's beliefs to anyone nearby. Showing it without the member's choice is a privacy failure.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as A. Settings > Notifications > Show Previews: Always. Notifications allowed.

**Steps**

1. Turn on a Faith reminder for 2 minutes from now (Faith, then Reminders, or Profile, then Notifications).
2. Lock the phone and wait for it. Take a screenshot of the lock screen.
3. Tap it and note which Faith screen opens.
4. Open Profile, then Notifications, then Faith, and turn on 'Show what each Faith reminder is about'.
5. Repeat steps 1 to 3.

**Expected result**

- By default the lock screen shows only 'Your reminder' / 'A reminder you set is ready. Tap to open.', with no faith wording.
- With the setting on, the reminder's own title appears (for example 'Bible reading').
- Tapping opens the right Faith screen both times.

**It has failed if:** Faith wording appears on the lock screen while the setting is off; the setting has no effect; tapping opens the wrong screen.

**Evidence to keep:** DT-REM-03-a.png (default lock screen), -b.png (with the setting on).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Keyboard and screen edges

### DT-KEY-01

**Keyboard never hides the field you are typing in**

- Priority: **High**. Typing is how every set and food is logged. A hidden box blocks a core flow but does not lose saved data.
- Platform: iOS. Payment: No payment. Second device or account: No. About 20 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build. Include an SE-size phone if you have one.

**Before you start.** Signed in as A. Use the smallest-screen iPhone you have (an SE-size phone if possible), then repeat on the other phone.

**Steps**

1. Train: start an empty workout, add an exercise and add sets until the last set row is near the bottom of the screen. Tap its weight box and type.
2. Nutrition: open food search and type a food; then open a food's amount step and type an amount.
3. Faith: open the prayer journal, start an entry and type several lines.
4. Sign out and open the sign-up form. Tap each box in turn and type.
5. If the AI Coach is available in this build, type in the coach chat box.
6. Take a screenshot of each screen while the keyboard is up.

**Expected result**

- The box you are typing in stays visible above the keyboard on every screen.
- The bottom tab bar does not cover the box or the keyboard while you type.
- The page scrolls to the box by itself, and closing the keyboard returns the layout to normal.

**It has failed if:** A box is hidden behind the keyboard or the tab bar; you cannot scroll to it; the layout stays broken after the keyboard closes; text goes into the wrong box.

**Evidence to keep:** DT-KEY-01-a.png to -e.png, one per screen, with the keyboard showing. Note the phone model.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-SAFE-01

**Notch, Dynamic Island and home indicator: nothing hidden, portrait and landscape**

- Priority: **High**. A control under the Dynamic Island or home indicator can block a flow on newer iPhones; App Review checks layouts on current devices.
- Platform: iOS. Payment: No payment. Second device or account: No. About 20 minutes.
- Device and iOS: Both test iPhones, at least one with a Dynamic Island (iPhone 14 Pro or later) on iOS 26, and an SE-size phone if you have one.

**Before you start.** Signed in as A. One iPhone with a Dynamic Island (or notch) and, if you have one, an SE-size phone with a Home button.

**Steps**

1. Open each of the five tabs in portrait. Take a screenshot of the top and the bottom of each.
2. Open the workout logger, the rest timer, the run screen and the paywall (Profile, then Plans & billing). Take screenshots.
3. Turn on rotation (Control Center) and turn the phone to landscape on Home, the logger and the Bible reader. Take screenshots.
4. Repeat on the second phone.

**Expected result**

- No text, button or icon sits under the notch, the Dynamic Island, the status bar or the home indicator, in either orientation.
- The status bar text stays readable against the app's background.
- Every button at the bottom of the screen can be tapped without triggering the home gesture.

**It has failed if:** Anything cut off or unreachable at an edge; status bar text unreadable; a bottom button that cannot be tapped.

**Evidence to keep:** Screenshots as listed, named DT-SAFE-01-<screen>-<portrait|landscape>.png, with the phone model in Actual result.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Backups and restore (Mac)

### DT-BACKUP-01

**Sign-in session, drafts and route journal are kept out of a computer backup**

- Priority: **Critical**. The sign-in session and unsent workout data must not leave the phone in a backup. A failure is a privacy and security problem.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a Mac with Finder and a backup browser. About 40 minutes.
- Device and iOS: One iPhone (either iOS version; repeat on the other if the first shows any web data) and a Mac with Finder. Record the iOS version: some versions name the web data folder differently.

**Before you start.** A Mac with Finder. The iPhone with this build, signed in as A. Follow docs/device-testing/IOS_BACKUP_AND_STOREKIT.md, section 1. The backup is unencrypted for this test only and is deleted afterwards.

**Steps**

1. Sign in, start a workout, log two sets and leave it unfinished.
2. Send the app to the background, then open it again.
3. Connect the iPhone to the Mac. In Finder, choose 'Back up all of the data on your iPhone to this Mac', leave 'Encrypt local backup' off, and click Back Up Now.
4. Open the backup with a backup browser (or sqlite3 on the backup's Manifest.db) and find the app's domain, AppDomain-<bundle id>.
5. List the paths under it and take a screenshot.
6. Delete the unencrypted backup (Finder, Manage Backups, Delete).

**Expected result**

- No Library/WebKit/... and no Library/Cookies/... entries for the app.
- No run-journal entries.
- Library/Preferences/<bundle id>.plist may appear; it holds no member data.

**It has failed if:** Any WebKit, Cookies or run-journal path appears in the backup (the sign-in session or drafts would be copied off the phone).

**Evidence to keep:** DT-BACKUP-01-a.png (the list of paths). Write down which paths appeared. Keep nothing from the backup itself.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-BACKUP-02

**Restore onto a second iPhone: the member signs in again and no draft appears**

- Priority: **Critical**. A restored session would let whoever holds a backup open the member's account without a password.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a second iPhone you can erase, and a Mac. About 60 minutes.
- Device and iOS: Two iPhones (the second can be erased) and a Mac with Finder.

**Before you start.** DT-BACKUP-01 passed. A second iPhone you can erase, on a supported iOS. The backup from DT-BACKUP-01 made again (this time it may be encrypted).

**Steps**

1. Restore the backup onto the second iPhone from Finder.
2. Install the TestFlight build on it if the restore did not.
3. Open the app on the second iPhone. Take a screenshot.
4. Sign in as A. Open Train and take a screenshot.
5. Afterwards, erase the second iPhone or remove the restored data as you normally would.

**Expected result**

- The app opens signed out: the session was not restored.
- After signing in, the unfinished workout's sets that had already reached the account are there; nothing appears that only existed on the first phone.
- No crash on first launch after the restore.

**It has failed if:** The app opens already signed in as A; a draft from the first phone appears before signing in; crash after restore.

**Evidence to keep:** DT-BACKUP-02-a.png (first launch), -b.png (Train after signing in).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Network and email links

### DT-NET-01

**IPv6-only network (NAT64): the app loads, signs in and saves**

- Priority: **Critical**. Apple requires apps to work on IPv6-only networks (App Review Guideline 2.5.5) and tests on one; a failure there commonly causes rejection.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a Mac that can share its connection with NAT64. About 40 minutes.
- Device and iOS: One iPhone (either iOS version) and a Mac with Internet Sharing.

**Before you start.** A Mac that can share its connection over Wi-Fi with NAT64 (Apple's documented way to test IPv6-only networks: Internet Sharing with 'Create NAT64 Network'; where the option sits differs between macOS versions). The iPhone joins that Wi-Fi with mobile data off.

**Steps**

1. On the Mac, turn on Internet Sharing over Wi-Fi with 'Create NAT64 Network' ticked.
2. On the iPhone, turn off mobile data and join the Mac's network.
3. Force-quit the app and open it. Take a screenshot when Home or the welcome page appears.
4. Sign in as A (sign out first if needed).
5. Log one set in an empty workout and finish it.
6. Open the Bible and a food search.
7. Turn sharing off and rejoin your normal Wi-Fi.

**Expected result**

- The app opens normally on the IPv6-only network; no offline page.
- Sign-in, saving the workout, the Bible and food search all work.
- The finished workout shows once in history afterwards on normal Wi-Fi.

**It has failed if:** The offline page or a blank screen on the NAT64 network; sign-in or saving fails there but works on normal Wi-Fi.

**Evidence to keep:** DT-NET-01-a.png (opened on NAT64), -b.png (workout saved), and the macOS version used.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-LINK-01

**Sign-up confirmation email opened from the Mail app**

- Priority: **Critical**. If confirmation fails, a new member cannot get in at all: a crash of the first flow.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** A new email address you can read on this iPhone's Mail app. Signed out of the app. Universal links are not switched on in the first builds, so the link is expected to open Safari.

**Steps**

1. In the app, sign up with the new address.
2. Open the confirmation email in the Mail app on the same iPhone and tap the link.
3. Note whether Safari or the app opens, and what it shows. Take a screenshot.
4. Go back to the app and sign in with the new account.

**Expected result**

- The link confirms the account (in Safari until universal links are switched on).
- Signing in in the app then succeeds, and onboarding starts.
- Record which opened, Safari or the app.

**It has failed if:** The link shows an error or an expired page on first use; signing in afterwards fails; the app opens but does not confirm.

**Evidence to keep:** DT-LINK-01-a.png (what the link opened), -b.png (after signing in in the app).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-LINK-02

**Password reset email opened from the Mail app**

- Priority: **Critical**. A member who cannot reset a password is locked out of their data.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Account A's email can be read in Mail on this iPhone. Signed out of the app.

**Steps**

1. On the sign-in screen, tap the forgotten-password link and request a reset for A.
2. Open the reset email in Mail and tap the link. Note whether Safari or the app opens.
3. Set a new password there. Take a screenshot of the confirmation.
4. In the app, sign in with the new password.
5. Try the old password once and note the message.

**Expected result**

- The link opens a page where a new password can be set (in Safari until universal links are switched on).
- The new password works in the app; the old one is refused.

**It has failed if:** The reset link fails or expires on first use; the new password does not work in the app; the old password still works.

**Evidence to keep:** DT-LINK-02-a.png (reset page), -b.png (signed in).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Speed and Low Power Mode

### DT-PERF-01

**Cold start to a usable Home, on Wi-Fi and on mobile data**

- Priority: **High**. Slow starts drive members away, but nothing is lost. Real numbers replace the projected targets.
- Platform: iOS. Payment: No payment. Second device or account: No. About 25 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build. Record the model: an iPhone 12-class phone is the reference.

**Before you start.** Signed in as A. The targets below are PROJECTED, not measured: record real numbers. TestFlight builds cannot be inspected with Safari, so time with a screen recording.

**Steps**

1. Force-quit the app. Start a screen recording.
2. Tap the icon. Stop the recording once Home responds to a tap.
3. Repeat three times on Wi-Fi.
4. Turn Wi-Fi off and repeat three times on mobile data.
5. From each recording, write down the seconds from the tap to Home responding.

**Expected result**

- Record every time. Projected targets for comparison only: about 3 s on Wi-Fi and 5 s on mobile data on an iPhone 12-class phone.
- No white flash and no stuck screen.

**It has failed if:** A cold start over 10 seconds; a white or black screen that stays; the app needs a second tap to respond.

**Evidence to keep:** The recordings (DT-PERF-01-wifi-1.mov ...) and a table of the six times with the phone model and iOS version.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-PERF-02

**Tab switches and logging a set feel immediate**

- Priority: **Medium**. Lag in the logger makes logging frustrating; no data is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 20 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as A, on Wi-Fi. The targets are PROJECTED: record what you see.

**Steps**

1. Start a screen recording.
2. Switch between the five tabs, twice each.
3. Start an empty workout and log five sets, tapping the tick as soon as each set is typed.
4. Stop the recording. Count, from the recording, how long each tab switch took and whether any tick lagged.

**Expected result**

- Record the times. Projected targets: a tab switch within about 1 second; a tick shows within a moment, with no visible freeze while logging.

**It has failed if:** A tab switch over 3 seconds; a tick that does not register or shows late; a freeze while logging.

**Evidence to keep:** The recording and a short table of tab-switch times.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-PERF-03

**A 60-minute session without the page reloading**

- Priority: **High**. Long sessions are how members actually train. A reload that loses a set is data loss; one that keeps every set is still worth recording.
- Platform: iOS. Payment: No payment. Second device or account: No. About 75 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as A, battery above 80%. Write down the battery percentage.

**Steps**

1. Start an empty workout and log a set every 3 to 4 minutes for 60 minutes, using the rest timer between sets.
2. In between, open Nutrition, the Bible and Progress once each, then return to the workout.
3. Finish the workout.
4. Write down the battery percentage and whether the page ever reloaded (a white flash or the splash).

**Expected result**

- No reload during the hour; the workout keeps every set; finishing saves it once.
- Record the battery used.

**It has failed if:** The page reloads and a set is lost; the app crashes; the phone becomes too hot to hold.

**Evidence to keep:** Battery at start and end, a note of any reload with its time, DT-PERF-03-a.png (the finished workout).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-LPM-01

**Low Power Mode outside a run: opening, exercise player, timers**

- Priority: **Medium**. Many members keep Low Power Mode on. A freeze is a broken flow, but no data is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Settings > Battery > Low Power Mode on. Signed in as A.

**Steps**

1. Force-quit the app and open it. Watch the opening.
2. Open three exercises and play their demonstrations.
3. Start a workout, log a set and let the rest timer run to zero with the app open.
4. Turn Low Power Mode off.

**Expected result**

- The opening plays or is skipped cleanly; no frozen frame.
- Exercise demonstrations play, perhaps less smoothly; no stuck animation.
- The rest timer counts down and ends normally.

**It has failed if:** A frozen opening or animation; the rest timer stops counting; crash.

**Evidence to keep:** DT-LPM-01-a.mov (opening), and a note of anything that froze.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-REL-01

**The store build's web view cannot be inspected**

- Priority: **Critical**. An inspectable store build would let anyone with a cable read a member's session from the web view.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a Mac with Safari. About 10 minutes.
- Device and iOS: One iPhone (either iOS version) with the TestFlight build, and a Mac with Safari.

**Before you start.** A Mac with Safari and the Develop menu turned on (Safari Settings, Advanced). The TestFlight build installed on the iPhone. On the iPhone: Settings > Safari > Advanced > Web Inspector on.

**Steps**

1. Connect the iPhone to the Mac with a cable and open the app.
2. On the Mac, open Safari's Develop menu and choose the iPhone.
3. Take a screenshot of the list.

**Expected result**

- The app's web view is not listed for the TestFlight build. (A Debug build run from Xcode is listed; that is expected and not a failure.)

**It has failed if:** The TestFlight build's web view appears in the Develop menu.

**Evidence to keep:** DT-REL-01-a.png (the Develop menu list) and the build number.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Onboarding and workouts

### DT-ONB-01

**Complete onboarding on a new account**

- Priority: **Critical**. Every new member goes through this. If it fails, no one can start.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a new account (new email). About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** A new account (new email) that has never finished onboarding.

**Steps**

1. Sign in with the new account.
2. Answer every onboarding question. Choose units you can check (for example pounds and feet).
3. At the last step, tap Build my plan.
4. Take a screenshot of the plan summary and of Home.

**Expected result**

- The plan summary appears and Home opens.
- The units shown match what you chose.

**It has failed if:** Onboarding cannot be finished; wrong units; crash; the plan summary is empty.

**Evidence to keep:** DT-ONB-01-a.png (plan summary), -b.png (Home).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-ONB-02

**Onboarding loses nothing when the network drops at the last step**

- Priority: **High**. A new member on a weak connection must not have to start again; nothing else is lost.
- Platform: iOS. Payment: No payment. Second device or account: Yes: a new account (new email). About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** A new account that has answered every question up to the last step (as in DT-ONB-01, steps 1 and 2).

**Steps**

1. At the last step, turn on Airplane Mode.
2. Tap Build my plan. Take a screenshot of the message.
3. Turn Airplane Mode off and tap Build my plan again.

**Expected result**

- Offline: a message about being offline; the answers are kept.
- Online again: the plan is built from the same answers.

**It has failed if:** Answers lost; a blank or error screen with no way forward; a duplicate plan.

**Evidence to keep:** DT-ONB-02-a.png (offline message), -b.png (plan built).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-WO-01

**Log three sets in today's workout and finish it**

- Priority: **Critical**. This is the app's core flow; a lost or doubled workout is data loss.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as A, online, with a plan from onboarding.

**Steps**

1. Open Train and start today's workout.
2. Log three sets with weights and reps, ticking each one.
3. Tap Finish and confirm.
4. Take a screenshot of the summary.
5. Open the workout history and take a screenshot.

**Expected result**

- Each tick saves the set and starts the rest timer.
- The summary shows the sets and any personal records.
- History shows the workout exactly once.

**It has failed if:** A set is lost or changed; the workout appears twice or not at all; crash.

**Evidence to keep:** DT-WO-01-a.png (summary), -b.png (history). Write down the weights and reps you entered.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-WO-02

**A workout survives heavy use of other apps**

- Priority: **Critical**. iOS can clear the app's web content in the background; losing sets then is data loss.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as A. A workout in progress with two logged sets.

**Steps**

1. Open about 10 other apps one after another (camera, maps, a game, video), using each for a few seconds.
2. Return to Narrow Gate Fitness.
3. Take a screenshot.
4. Log one more set and finish the workout.

**Expected result**

- The page may reload, but the workout is restored with all its sets.
- Finishing saves it once with all three sets.

**It has failed if:** A logged set is missing after returning; the workout is gone; it saves twice.

**Evidence to keep:** DT-WO-02-a.png (after returning), and the history screenshot.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-WO-03

**Exercise demonstrations play smoothly**

- Priority: **Medium**. Demonstrations help members train safely; a failure is a secondary feature broken.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as A, on Wi-Fi.

**Steps**

1. Open the exercise library.
2. Open 10 exercises from different categories and play each demonstration.
3. Note any that stutter, are cut off or whose form cues cannot be read.

**Expected result**

- Demonstrations play smoothly, nothing is clipped, and the form cues are readable.

**It has failed if:** A demonstration does not play, is cut off or freezes; cues unreadable.

**Evidence to keep:** A list of the 10 exercises with a note for each; screenshots of any problem.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-WO-04

**Exercise video links open outside the app**

- Priority: **Medium**. A secondary feature; no data, money or privacy is at risk.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as A. An exercise with a published YouTube or Vimeo video (ask the owner which one).

**Steps**

1. Open that exercise in the app.
2. Take a screenshot of the video area.
3. Tap the 'Watch on YouTube' (or Vimeo) link. Note what opens.
4. Return to the app.
5. Open the same exercise on the website in Safari and take a screenshot.

**Expected result**

- In the app: no player inside the page, a 'Watch on YouTube' (or Vimeo) link instead; it opens Safari or the YouTube app on that video; returning shows the exercise page.
- On the website: the player is embedded.

**It has failed if:** A player inside the app's page; the link does nothing or opens the wrong video; returning loses the page.

**Evidence to keep:** DT-WO-04-a.png (in the app), -b.png (website).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Runs: recovery, cues and map

### DT-GPS-14

**A locked run survives iOS clearing the web content**

- Priority: **Critical**. Runs must never be lost; the native recorder exists for exactly this case.
- Platform: iOS. Payment: No payment. Second device or account: No. About 25 minutes.
- Device and iOS: Both test iPhones, TestFlight build, outdoors with a clear view of the sky.

**Before you start.** Signed in as A with Pro. Outdoors, location allowed for recording with the phone locked (as in DT-GPS-03).

**Steps**

1. Start an outdoor run and lock the phone. Keep moving.
2. After 3 minutes, unlock and open 10 to 15 heavy apps one after another (camera, maps, games), then lock the phone again.
3. Keep moving for 5 more minutes.
4. Return to the app. Take a screenshot of the run.
5. Finish the run and open its map.

**Expected result**

- The page may reload, but the run continues.
- The 5 minutes after the heavy apps are in the route and the distance (the native recorder keeps running and its record is merged back).

**It has failed if:** The run is gone; the 5 minutes are missing; a straight line jumps across them; two runs are saved.

**Evidence to keep:** DT-GPS-14-a.png (on return), -b.png (finished map).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-15

**Tapping a notification during a run keeps the run recording**

- Priority: **High**. A notification must not end a member's run.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones, TestFlight build, outdoors.

**Before you start.** Signed in as A with Pro. A reminder or the wake-up alarm set to arrive during the run.

**Steps**

1. Start an outdoor run and lock the phone.
2. When the notification arrives, tap it (or I'm up).
3. Note which screen opens and whether the page reloads.
4. Return to the run and finish it after a few more minutes.

**Expected result**

- The target screen opens without a full reload.
- The run keeps recording throughout; the route has no gap.

**It has failed if:** The run stops or is lost; a full reload drops the recording; a gap in the route.

**Evidence to keep:** DT-GPS-15-a.png (screen opened), -b.png (finished route).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-16

**Guided interval cues with the screen locked**

- Priority: **Medium**. A secondary feature; no data is at risk.
- Platform: iOS. Payment: No payment. Second device or account: No. About 20 minutes.
- Device and iOS: Both test iPhones, TestFlight build, outdoors.

**Before you start.** Signed in as A with Pro. A guided run with at least three phases. Voice cues on if the build offers them.

**Steps**

1. Start the guided run and lock the phone.
2. At each phase change, note whether you feel a vibration and hear a voice cue.
3. Finish the run.

**Expected result**

- A vibration (and voice, if on) at each phase change. Record whether cues play with the screen locked: iOS may hold back web audio, and the screen's wording must say so honestly.

**It has failed if:** No cue at all even with the screen on; the screen promises locked-screen voice cues that do not play.

**Evidence to keep:** A note per phase change: felt, heard, or nothing.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-17

**Moving time and auto-pause at a stop**

- Priority: **Medium**. Wrong pace figures mislead members, but no data is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 25 minutes.
- Device and iOS: Both test iPhones, TestFlight build, outdoors.

**Before you start.** Signed in as A with Pro. A route with a place to stand still for one minute (a crossing).

**Steps**

1. Run 5 minutes, stand still for 1 minute, run 2 minutes, finish. Note moving time, total time and pace.
2. Turn Auto-pause on before starting and repeat.

**Expected result**

- Both runs: moving time about 7 minutes, total time about 8 minutes, and the average pace matches your running pace.
- With Auto-pause on: 'Auto-paused' appears about 5 seconds after you stop (with a short vibration), 'Recording' returns when you move, and the GPS indicator stays on.

**It has failed if:** Moving time includes the stop; Auto-pause never triggers or never resumes; the run stops recording.

**Evidence to keep:** DT-GPS-17-a.png and -b.png (each run's summary).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-GPS-18

**Climb (elevation) is shown only when the phone measured it well**

- Priority: **Low**. A cosmetic estimate; no data, money or privacy at risk.
- Platform: iOS. Payment: No payment. Second device or account: No. About 30 minutes.
- Device and iOS: Both test iPhones, TestFlight build, outdoors. Record the model: altitude quality differs by phone.

**Before you start.** Signed in as A with Pro. A route with a known climb of 15 m or more (a hill or bridge), and a flat route.

**Steps**

1. Record a run over the known climb and finish it.
2. Record a run on flat ground and finish it.
3. Open each run and note the climb figure, if any.

**Expected result**

- 'Climb (estimate)' appears only if the phone gave altitude readings rated within 10 m for most of the run; compare with the known climb.
- Flat ground reads 0 or shows no figure. No figure is better than a guess.

**It has failed if:** A large climb shown on flat ground; a figure shown when readings were poor.

**Evidence to keep:** Screenshots of both run pages and the known climb of the first route.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-MAP-01

**Live run map: dot, route, follow mode and the saved map**

- Priority: **High**. The map is a main reason members record runs; the route itself is saved either way.
- Platform: iOS. Payment: No payment. Second device or account: No. About 20 minutes.
- Device and iOS: Both test iPhones, TestFlight build, outdoors.

**Before you start.** Signed in as A with Pro. Outdoors.

**Steps**

1. Start a run and watch the map for 2 minutes.
2. Drag the map with two fingers, pinch to zoom, and tap +, - and the third (follow) button.
3. Finish the run and open the saved run's map.
4. Note whether the interactive map or the plain drawing of the route appeared.

**Expected result**

- A blue position dot and a gold line that grows; the map follows you until you move it, and the third button follows again.
- The saved map fits the whole route with a green start and a red finish.
- If the phone cannot draw the interactive map, the plain drawing appears instead: record which one appeared.

**It has failed if:** A blank map box; the route missing from the saved run; the follow button does nothing; crash.

**Evidence to keep:** DT-MAP-01-a.png (live), -b.png (saved), and which kind of map appeared.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-MAP-02

**Street-map background online and offline (only in a build with it switched on)**

- Priority: **Medium**. A secondary feature, off by default.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Only in a build where the owner switched on the map background (NEXT_PUBLIC_MAP_STYLE_URL set). Otherwise mark Blocked. A saved run exists.

**Steps**

1. On Wi-Fi, open a saved run. Take a screenshot.
2. Turn on Airplane Mode and open the same run. Take a screenshot.

**Expected result**

- Online: a street map under the route, with the provider's credit visible at the bottom.
- Offline: the route on a plain background with one line saying the street map could not load. Never a blank box.

**It has failed if:** A blank box; no provider credit; an error screen offline.

**Evidence to keep:** DT-MAP-02-a.png (online), -b.png (offline).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

## Food, photos, Bible and journal

### DT-SCAN-11

**Ingredients sheet after a scan keeps the amount you typed**

- Priority: **Medium**. A secondary feature; nothing saved is lost.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as A. A packaged food with an ingredient list.

**Steps**

1. Scan the product and reach the amount step.
2. Type an amount. Scroll below Log food and open 'Ingredients and what each one is'. Close it.
3. Open it again, tap the product's page link, then come back.
4. Take a screenshot of the amount step.

**Expected result**

- The block lists additives by class, added sugars, caffeine and allergens (or 'No ingredient list from the source').
- Closing the sheet leaves the amount as typed; coming back from the product's page reopens the amount step with the same amount and meal.
- Nothing scrolls sideways.

**It has failed if:** The typed amount is lost; the sheet cannot be closed; sideways scrolling.

**Evidence to keep:** DT-SCAN-11-a.png (sheet), -b.png (amount step after returning).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-CAM-07

**Meal photo estimate (only when AI and the meal-photo feature are on)**

- Priority: **High**. A meal photo goes to the AI provider; it must only happen with the member's permission and must not log food unasked.
- Platform: iOS. Payment: No payment. Second device or account: No. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Only if the owner has switched on AI and the meal_photo feature for this build; otherwise check that no Meal photo tile appears and mark the rest Blocked. Signed in as A with Pro and AI allowed.

**Steps**

1. Open Nutrition. Note whether a Meal photo tile appears.
2. If it does, photograph a meal and wait for the estimate.
3. Note whether anything is logged before you confirm.
4. Confirm, then check the food diary.

**Expected result**

- With the feature off: no Meal photo tile on Nutrition.
- With it on: an estimate to confirm; nothing is logged until you confirm; after confirming, the diary shows it once.

**It has failed if:** A tile appears while the feature is off; food is logged without confirming; logged twice.

**Evidence to keep:** DT-CAM-07-a.png (Nutrition), -b.png (estimate), -c.png (diary).

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-BIBLE-01

**The Bible keeps reading after the network drops**

- Priority: **High**. Offline reading is one of the app's native features; no data is at risk.
- Platform: iOS. Payment: No payment. Second device or account: No. About 10 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as A, online.

**Steps**

1. Open the Bible and a chapter.
2. Turn on Airplane Mode.
3. Open another book and chapter. Take a screenshot.
4. Turn Airplane Mode off.

**Expected result**

- The bundled Bible reads offline: the new chapter opens with its text.

**It has failed if:** An offline page or a blank chapter; crash.

**Evidence to keep:** DT-BIBLE-01-a.png.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________

### DT-FAITH-01

**Prayer journal: an unsaved entry survives a force-quit; a saved one stays private**

- Priority: **Critical**. Prayer journal entries are among the most private things members write; exposure is a privacy failure.
- Platform: iOS. Payment: No payment. Second device or account: Yes: account B on another device or a computer. About 15 minutes.
- Device and iOS: Both test iPhones: an older one on iOS 16 or 17 (the app's minimum is iOS 16) and a current one on iOS 26. TestFlight build.

**Before you start.** Signed in as A, with account B available on another device or the website.

**Steps**

1. Open the prayer journal and start an entry. Type two lines but do not save.
2. Force-quit the app and reopen it. Open the journal. Take a screenshot.
3. Save the entry.
4. Sign in as B on another device or the website and look for A's entry anywhere B can see.

**Expected result**

- The draft is kept after the force-quit.
- The saved entry is visible only to A.

**It has failed if:** The draft is lost; the entry appears to B anywhere.

**Evidence to keep:** DT-FAITH-01-a.png (draft kept), and a note of where B looked.

**Your result:** ☐ Pass ☐ Fail ☐ Blocked. Actual result and notes: ________________________________
