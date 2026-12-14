# App Review notes (DRAFT template)

**Status: draft for E-21a. Not approved, not submitted.** The founder fills the placeholders and counsel/the release
professional checks it agrees with the build (E-21b). Never write a real password, key or personal email address into
this file: the repository is public. The real demo-account sign-in goes only into App Store Connect → App Review
Information.

Placeholders are in `[SQUARE BRACKETS]`. Every path below was checked against the code on 11 December 2026; re-check it
on the release build, because screens move.

---

## 1. Before you paste: the founder's checklist

1. **Create the demo account** on the production deployment the build points at (`CAP_SERVER_URL`): sign up in the
   app with an address you control (for example a `+appreview` alias), finish onboarding, and log a few workouts,
   meals, a night of sleep and a journal entry so the screens are not empty. Use made-up data only.
2. **Put the demo account on the sandbox tester allow-list** (admin → Subscriptions → Sandbox testers, note "App Review
   demo account"). Without this, the reviewer's sandbox purchase unlocks nothing, because production ignores sandbox
   purchases from unlisted accounts (`docs/MOBILE_BILLING.md`, "Sandbox purchases"; dd-reports item NEW-ARACCT). If
   the reviewer creates a **new** account and buys Pro on it, that account will also get nothing; the notes below ask
   them to use the demo account, and the founder should decide whether that is acceptable or whether a controlled
   allowance is needed (open decision, NEW-ARACCT).
3. **Leave the demo account on Free** so the reviewer can see the paywall and make the sandbox purchase themselves.
   (Alternative: provide a second demo account already on Pro, also allow-listed.)
4. **Confirm the server switches** on production match section 4 below (AI off, Friends off, accountability partners
   off, Meal photo off). The hosted check is dd-reports item E-13d.
5. **Support address**: the notes need a contact. There is none yet (`LEGAL_BLOCKERS_REMAINING.md`, T1).
6. Re-check every "Where" path on the release build and update this file if a screen moved.

## 2. Paste-ready notes (App Store Connect → App Review Information → Notes)

The Notes field has a length limit (check the current limit in App Store Connect; this text is written to stay under
4,000 characters).

```text
Thank you for reviewing Narrow Gate Fitness.

SIGN IN
Use the demo account given in the Sign-In Information fields. It already has sample workouts, meals, sleep and a journal entry. Sign-in is email and password only (no third-party sign-in). Please use this account for purchases: sandbox purchases are only honoured for accounts our team has registered as testers, and this account is registered.

SUBSCRIPTION (in-app purchase)
You tab > Plans & billing. Pro All Access is offered monthly or yearly through in-app purchase. The screen shows the price from the App Store, the renewal terms, links to the Terms of Use and Privacy Policy, "Restore purchases" and "Manage subscription". After a sandbox purchase, Pro features unlock (for example every program under Train > Programs, and live GPS recording under Train > Run).

RESTORE PURCHASES
You tab > Plans & billing > Restore purchases.

ACCOUNT DELETION
You tab > Privacy & data (also reached from "Export or delete my data") > Delete my account. The member confirms with their password; the account and its data are deleted. A web page for deletion requests is at [DELETE-ACCOUNT URL].

PERMISSIONS (each is asked only when the member uses the feature)
- Location: when a member starts a run or walk recording (Train > Run > record), the app asks for location permission, including Always (iOS offers While Using first), so the recording continues while the phone is locked. It measures distance, pace and the route. Location is never read outside a recording the member started. Live GPS recording is a Pro feature.
- Health (HealthKit, read only): steps, sleep (time asleep and stages) and overnight heart rate, heart-rate variability and respiratory rate, only after the member chooses to connect Apple Health (You > Apple Health & sleep). The app never writes to Apple Health.
- Camera: to scan food barcodes (Nutrition > Scan barcode), and to take progress photos and Body Scan photos, which are stored privately for the member only.
- Notifications: optional local reminders the member switches on (workouts, Bible reading, prayer, water, wind-down).

AI FEATURES ARE NOT AVAILABLE
This version has no AI features available to members. The app contains code for an AI coach and a Bible study assistant, but both are switched off on our server: members cannot use them, and they are not advertised in the App Store listing or sold. [FOUNDER: KEEP THE NEXT SENTENCE ONLY WHILE OPEN ITEM R7 IS UNFIXED IN THE SUBMITTED BUILD] Some settings screens under the You tab (Privacy & data) still list AI coach privacy settings and a link to the coach screen, which shows that the coach is not available. If we turn any AI feature on later, we will describe it in the review notes and update the App Store listing and privacy answers first.

OTHER FEATURES SWITCHED OFF
Friends & Challenges and accountability partners (sharing between members) are switched off and not visible. There is no user-to-user content or chat in this version.

FAITH CONTENT
The app is built for Christians. The Faith tab contains the Bible text (Berean Standard Bible), reading plans, devotionals, a private prayer journal, Scripture memory and guided studies. It is free for every member. Journal entries are private to the member.

HOW THE APP IS BUILT
The app shows our web app inside a native shell and adds native features: Apple Health import, GPS recording that continues while the phone is locked (with a native store so a run is not lost), barcode scanning, local notifications, in-app purchase and an offline Bible page when there is no connection.

HEALTH INFORMATION
The app gives general fitness and nutrition information. It is not a medical device and does not diagnose or treat any condition.

CONTACT
[NAME], [SUPPORT EMAIL], [PHONE]
```

Characters: 3780 of 4000 (within limit), counted by script with the placeholders as written; filling them adds a little.

## 3. Evidence for each statement (for the professional checking E-21b)

| Statement in the notes | Where it comes from |
|---|---|
| Email and password only | `src/app/(auth)/` has login, signup, forgot/reset password; no OAuth sign-in in `src` |
| Sandbox purchases only for registered testers | `docs/MOBILE_BILLING.md` "Sandbox purchases"; migration `20261103000052_sandbox_testers.sql`; `src/server/services/sandbox-testers.ts` |
| Plans & billing, price, terms, links, Restore, Manage | `src/app/(app)/profile/billing/page.tsx`; `src/components/profile/store-paywall.tsx` (Restore at line ~186); `renewalTerms("ios")` in `src/lib/billing/paywall.ts` |
| Account deletion with password confirmation | `DeleteAccountForm` in `src/components/profile/profile-forms.tsx` ("Delete my account"); `src/app/(app)/profile/page.tsx` (Privacy & data section, "Export or delete my data" row); `src/server/services/account-deletion.ts`; web page `src/app/legal/delete-account/page.tsx` |
| Location strings, and the Always request | `ios/App/App/Info.plist`: `NSLocationWhenInUseUsageDescription`, `NSLocationAlwaysAndWhenInUseUsageDescription`, `UIBackgroundModes` = `location`. `watchLocation` in `src/lib/native/location.ts` calls `BackgroundGeolocation.addWatcher` with a `backgroundMessage` and `requestPermissions: true`; the plugin (`@capacitor-community/background-geolocation`, `ios/Plugin/Swift/Plugin.swift`, `addWatcher`) treats a background message as background use and calls `requestAlwaysAuthorization`, escalating from When In Use to Always. The watcher is added only when a recording starts |
| Health strings, read only | `Info.plist`: `NSHealthShareUsageDescription`, `NSHealthUpdateUsageDescription` ("only reads"); `App.entitlements` HealthKit; connection screen `src/app/(app)/progress/sleep/settings/page.tsx`, linked from You as "Apple Health & sleep" |
| Camera uses | `src/components/nutrition/barcode-scanner.tsx`; `src/components/progress/progress-photos.tsx`; `src/components/body-scan/scan-capture.tsx`. The `NSCameraUsageDescription` was changed on 11 December 2026 to cover only barcode scanning, progress photos and Body Scan photos, matching what members can use (see docs/app-store/README.md) |
| Local notifications | `@capacitor/local-notifications`; `src/lib/native-notifications.ts`, `src/lib/reminders.ts` |
| AI cannot be used by members (not "not shown": see R7) | Flags `ai_coach` (fail-closed), `biblical_ai` and the live-AI tester rule: `src/server/flags.ts`, `src/lib/domain/membership.ts` (`aiReleaseFrom`), `src/components/shell/nav-config.ts` (`requiresAiCoach`); entry points test `tests/integration/ai-live-gate-entry-points.test.ts` |
| Friends and accountability partners off | Strict flags `friends_challenges` and `accountability_partners` in `src/server/flags.ts` (off unless the row exists and is enabled) |
| Bible text | `public/bible/bsb/` (Berean Standard Bible) |
| Native features | `capacitor.config.ts`; `ios/App/App/RunJournalPlugin.swift`, `RunJournalStore.swift`; `native-shell/error.html` and the offline Bible copied at `cap sync` |
| Not a medical service | Privacy Policy draft, "Not medical advice" (`src/app/legal/privacy/page.tsx`) |

## 4. Features switched on the server (dd-reports item NEW-252)

The native app loads the hosted web app, so the server decides what members see. App Review guideline 2.3.1 expects
hidden or switchable features to be disclosed. State of the switches the notes assume:

| Feature | Switch | State the notes assume at submission |
|---|---|---|
| AI Coach, AI plans, AI meal plans, nutrition-label reading, "Ask AI about this food" (the older Bible study helper was retired; it answers nothing) | `ai_coach` kill switch plus the founder-only live-AI rule | Off |
| Biblical AI | `biblical_ai` plus the same rule | Off |
| Meal photo | `meal_photo` (strict) | Off |
| Friends & Challenges | `friends_challenges` (strict) | Off |
| Accountability partners | `accountability_partners` (strict) | Off |
| Coach feedback | `coach_feedback` (strict) | Off |

**Change policy to agree before submission (founder decision):** switching any of these on for members is treated as
a product change: first update the listing (`DESCRIPTION.md`), the privacy answers (`PRIVACY_ANSWERS.md`), the age
rating (`AGE_RATING.md`, especially for Friends and AI chat) and these notes, and submit a new build or at least
tell App Review in the next submission. Friends additionally needs the moderation process in
`docs/legal/MODERATION_AND_USER_CONTENT_POLICY_DRAFT.md` (guideline 1.2).

## 5. Open items found while drafting (for the founder and the professional)

| # | Item | Suggested action |
|---|---|---|
| R1 | `NSCameraUsageDescription` mentions meal photos, which members cannot use at launch. A reviewer may look for the feature and not find it | Change the text to cover only barcode scanning, progress photos and Body Scan photos (dd-reports E-21a "camera text"; the change belongs to whoever owns `Info.plist`). **Done 11 December 2026** (`ios/App/App/Info.plist`). **Changed 13 December 2026** after a privacy review: the text again names meal and food-label photos and says they are sent to the AI provider, so it never understates where a photo goes; the reviewer risk above returns. Owner decision before submission (`docs/app-store/README.md`). |
| R2 | `TARGETED_DEVICE_FAMILY = "1,2"` (iPhone and iPad). If iPad stays, App Review tests on iPad and iPad screenshots are required | Founder decides iPhone-only or iPad (dd-reports E-21a "iPad decision"); see `SCREENSHOTS.md` |
| R3 | A reviewer who buys on a fresh account gets no Pro (NEW-ARACCT) | Decide: rely on the demo account (these notes) or add a controlled allowance |
| R4 | No support address, final legal pages or deletion-page URL yet | Founder and counsel (T1, P1) |
| R5 | Production flag state not yet checked on the hosted deployment | E-13d hosted check before submission |
| R6 | The In-App Purchase capability must be added in Xcode before an archive can sell (`docs/MOBILE_BILLING.md`, owner setup step 5) | iOS build owner |
| R7 | **The You tab still shows AI Coach entries with AI off.** `src/app/(app)/profile/page.tsx`: the Privacy & data list has an "AI Coach memory" row (to `/coach/memory`) and a "Prayer journal" row that says "shared with the coach only per entry"; the "AI Coach data sharing" block says "The AI Coach (a Pro feature) asks before it sends anything to the AI provider" and links to `/coach`. None of these checks whether AI is released (the billing page does, through `aiReleaseFrom`). The `/coach` page itself is not blocked by the flag: a Free member reads "AI coaching is included with Pro All Access.", a Pro member "The coach is unavailable right now." (`src/app/(app)/coach/page.tsx`). The deletion path in these notes sends the reviewer to this very screen, and a Free reviewer may read the coach screen as Pro selling a feature that does not work (guidelines 2.1 and 3.1.2) | Owner of the profile and coach pages: show those rows and the paragraph only when `aiRelease.coach` is true, and have `/coach` and `/coach/memory` say plainly that the coach is not available (no Pro upsell) while AI is off; add both screens to the AI-off wording tests. Until it ships, keep the bracketed sentence in the AI paragraph above; delete it once fixed |
