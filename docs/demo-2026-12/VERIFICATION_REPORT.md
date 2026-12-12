# Owner demo: verification report (12 December 2026)

How to open the demo: `OWNER_DEMO.md` in this folder. This report says what was checked, how, and what each feature is
in the demo. Nothing here claims a device test, a purchase or a live AI call that did not happen.

## 1. Source

| | |
|---|---|
| Latest verified engineering commit | `f97a5f52` (`claude/sharp-cray-8y0uuv`, 12 Dec 2026 19:49 UTC). Every check on it passed: lint/typecheck/unit (`checks`), `integration`, phone-size browser tests, `preview`, `security-scan`, and on macOS the iOS compile check, the Release device archive, the native Swift tests and the full app in the iOS Simulator (runs 49018494583, 49018496482, 49018498592) |
| Demo branch | `claude/jolly-planck-rhqs7o` = `f97a5f52` + the demo commits below. The development branch (`claude/sharp-cray-8y0uuv`), the preview branch (`claude/narrow-gate-biblical-ai`) and `main` were not changed |
| Demo commits | `1a1ded51` name, demo administrator, simulated-only AI; `333ee18e` settings inventory; `75f25861` simulated-only rule first in the start-up |

What the demo commits change (nothing for members, nothing outside demo mode):

- `DEMO_MEMBER_NAME=Josh`: the sample member's name, so Home says "Good morning, Josh". Unset, the app keeps "Jordan Hayes".
- `DEMO_ADMIN_ACCOUNT=on`: a separate demo administrator, opened from the Test guide via `/demo/enter-admin` (demo
  servers only; 404 anywhere else). Admin tools still require the authenticator code (migration 085, `requireAdmin`),
  unchanged.
- `PREVIEW_AI_SIMULATED_ONLY=1`: every AI reply simulated, even if a `PREVIEW_ANTHROPIC_API_KEY` Codespaces secret
  exists. Checked twice: the start-up never adds a live tester, and the app's own check refuses.

## 2. Checks run for the demo

| Check | Where | Result |
|---|---|---|
| Full unit suite (10,068 tests, 524 files) | This session (Linux) | Pass, after adding the new settings to `docs/operations/SECRET_NAME_INVENTORY.md` (two tests caught the omission) |
| Typecheck and lint of every changed file | This session | Pass |
| New unit tests `tests/unit/owner-demo.test.ts` (8): name rules, codespace settings, simulated-only AI in the app and the start-up, `/demo/enter-admin` refuses outside demo mode, on production, and for non-admin or non-demo accounts | This session | Pass |
| **Codespace container** (`preview-codespace-check.yml`, run 49020412629, commit `1a1ded51`): the container built from this branch's `devcontainer.json` (Josh, admin, simulated-only), which installs, seeds, builds and starts the preview by itself; then the tour of every screen and the main journeys at phone size (Chromium and WebKit) and laptop size; pictures of every main area, phone and laptop, Free and Pro | GitHub Actions | See section 2a |
| **Preview check** (`preview-check.yml`, run 49020848822, commit `75f25861`) with the same three settings: start-up, build check, simulated-only AI, the owner-demo browser test, tour in Chromium and WebKit at iPhone size, accessibility (WCAG A/AA, phone and laptop), recovery drill, the demo's own suite (Create account through onboarding to Home, Free/Pro, Reset demo) | GitHub Actions | See section 2a |
| Owner-demo browser test `e2e/owner-demo.spec.ts`: the address opens Home with "Good …, Josh"; the sample member is turned away from `/admin`; Test guide → administrator → authenticator enrolment with a real TOTP code → all 12 admin dashboards open; back to Josh's Home | Preview check | Pass |

### 2a. Results of the GitHub runs

Filled in from the runs (links in section 1 of `OWNER_DEMO.md` and below):

**Preview check, run 49020848822 (commit `75f25861`): every step passed.** Start-up and build check; simulated-only AI;
the owner-demo test (Josh, demo administrator, authenticator, 12 admin dashboards); tour of every screen and the main
journeys in Chromium and WebKit at iPhone size; WCAG A/AA accessibility at phone and laptop size; recovery drill (app and
database stopped, both came back by themselves); the demo's own suite in Chromium and WebKit (welcome, Explore with sample
data, Start as a new member, Create account through onboarding, Free/Pro, Reset demo).
<https://github.com/Joshfit77/Testing-testing-testing/actions/runs/49020848822>

**Codespace container, run 49020412629 (commit `1a1ded51`):** passed: the container built from this branch's
`devcontainer.json` installed, seeded, built and started the preview by itself; the tour of every screen at phone size
(Chromium, WebKit) and laptop size; pictures of every main area (phone and laptop, Free and Pro: artifact
`preview-pictures` of the run); a killed and restarted codespace came back with its data. Step 3 (an out-of-date
codespace updates itself) failed only because a newer commit (`75f25861`) was pushed to the branch during the run: the
codespace updated itself to that newer commit instead of the run's own, which the step's exact-commit check counts as a
failure. **Rerun 49023081953 (commit `eb292f22`, nothing pushed during it): every step
passed**, including the out-of-date codespace updating itself (code, database, build; the owner's logged entry and an
edited file kept), the app and the coach working on the database it kept, and the 1 December copy case.
<https://github.com/Joshfit77/Testing-testing-testing/actions/runs/49023081953>
<https://github.com/Joshfit77/Testing-testing-testing/actions/runs/49020412629>

An earlier preview-check run (49020381379, commit `1a1ded51`) stopped at the new "simulated-only" step: outside a
codespace the start-up gave its "not running in a codespace" reason before the new rule. The outcome (simulated replies)
was the same; `75f25861` puts the rule first, and run 49020848822 passed.

Not possible in this session, said plainly: the local database could not start here (its image downloads are blocked by
this session's network policy), and this machine has no Xcode or iOS Simulator. Both were covered on GitHub's machines
instead, as listed above. No physical iPhone was used by anyone for this report.

## 3. Feature classification

Key: **Verified** = real app code, exercised by the automated tours or tests above on this build; **Simulated** = works
in the demo but the answer is scripted (labelled on screen); **Device** = needs the native iPhone app on a physical phone;
**External** = needs an outside service or account configured by the owner; **Not built** = not in the app;
**Defect** = known problem.

| Area | Status in the demo | Notes |
|---|---|---|
| Opening (gate), welcome, Create account, onboarding (five questions, plan) | Verified | Demo suite: Create account → onboarding → Home. Real sign-up in the demo database; no email is sent |
| Home dashboard ("Good morning, Josh"), customize Home, verse of the day | Verified | |
| Workout logging, rest timer (−15 s, skip), exercise substitutions, finish summary, history, calendar | Verified | Tour + demo suite |
| Exercise library and 2D exercise demonstrations (157 exercises; Setup / Execution / Mistakes) | Verified | Some exercises show pose frames or a labelled placeholder instead of motion (`docs/EXERCISE_DEMOS_2D.md`) |
| Anatomical muscle body map (Progress › Body map) | Verified | |
| Programs and Build my program (custom program builder), templates | Verified | |
| Personal records, progressive overload suggestions, progress, measurements, badges and achievements | Verified | |
| Rankings / leaderboards | Not built | Badges and achievements exist; no ranking or leaderboard screen exists in the code |
| Nutrition dashboard, food diary, calories, macros, water, steps, meal planner, recipes, grocery list | Verified | Food search uses the built-in food database |
| Ingredient analysis ("Check a label": additives, sugars, sodium, allergens, evidence notes) | Verified | Rule tables in the app; the experimental Nutrition Score number stays hidden (unreviewed) |
| Barcode scanning | Screen verified; **External** for lookups (Open Food Facts, internet); **Device** for the camera scanner | Typing a real barcode works in a browser |
| Meal photo, label photo | Simulated | Labelled |
| Running: run log, history, statistics, sample routes on a map | Verified (sample routes, labelled) | |
| Live GPS recording, background GPS | **Device** | Safari can use foreground location with permission; locked-screen recording needs the native app |
| Sleep and recovery dashboards | Verified on sample nights | "Apple Watch (sample data)" nights are pretend imports |
| Apple Health / HealthKit | **Device** | |
| AI Coach (Fitness) | **Simulated** | Every reply says "Simulated demo reply". The coach's tools, consent checks, budget reservation and approvals run for real on the sample data |
| Narrow Gate Biblical AI | **Simulated** answers | Scripture search (BSB), safety rules (including the crisis rules), Free/Pro limits and screens are real; the wording of each answer is a fixed sample, labelled |
| Bible reader (complete BSB, words of Jesus in red), highlights, notes, bookmarks, memory verses | Verified | |
| Reading journeys / personalised plans, guided studies | Verified | Unreviewed study commentary stays hidden, as in production |
| Original-language study (Hebrew, Aramaic, Greek words, Strong's numbers, lexicon) | Verified screens | STEPBible data, no AI. Reached from Biblical AI; Biblical AI is unreleased and switched on only in the demo database |
| Prayer journal, spiritual journaling, 40-day challenge, daily disciplines | Verified | |
| Friends, accountability partners, coach feedback | Verified in the demo only | Built, not released: on in the demo database only |
| Notifications and reminders | Settings verified; delivery **Device** | |
| Free and Pro membership, paywall, $24.99/month and $149.99/year | Verified (switch) | Purchases are switched off; nothing can be charged |
| App Store / Stripe purchases | **External** + **Device** | Sandbox purchases need the native app, App Store Connect products and RevenueCat |
| Admin dashboards (AI budget, AI costs, AI live testers, Biblical AI, categories, content, exercises, feature flags, programs, reports, subscriptions) | Verified via the separate demo administrator, after the authenticator code | Demo data only |
| Profile and settings, account deletion | Verified | |
| Reset demo | Verified | Demo bar; the sample member only |
| iPhone layout: safe areas, Dynamic Island, keyboard over forms, Home Screen (standalone) mode | **Device** | Tours ran at iPhone sizes in WebKit, but emulation reports zero safe-area insets and has no real keyboard (`IPHONE_DEVICE_TESTING.md`, tests 33–34 and the owner-demo section) |
| Known defects | See section 4 | |

## 4. Known defects and limitations

- The demo is the web app in Safari (or added to the Home Screen), not the native shell: no HealthKit, background GPS,
  native barcode camera, local notifications, haptics or App Store purchases.
- It runs only while the codespace runs; it sleeps after about 30 minutes without use and is woken at
  github.com/codespaces. First start 10–15 minutes.
- A Home Screen app keeps its own sign-ins: GitHub may ask you to sign in once inside it. Not yet tried on a physical
  iPhone.
- The exercise demonstrations: some exercises use pose frames or a labelled placeholder (documented, not a defect).
- No open defect was found by the final runs (preview check 49020848822, codespace container 49023081953).

## 5. Native iOS and TestFlight

| | Status |
|---|---|
| Native project | Capacitor 8, `ios/App`, bundle id `com.narrowgatefitness.app`, version 1.0.0 (1), iOS 16 minimum. Unchanged by the demo |
| Compiles for the Simulator (offline edition) | Verified on `f97a5f52` (GitHub macOS runner) |
| Release archive for iPhone, unsigned, checked against App Store Connect's requirements | Verified on `f97a5f52` |
| Full online app in the iOS Simulator (launch, Enter Narrow Gate, relaunch, return from background; XCUITest) | Verified on `f97a5f52` |
| Native Swift unit tests (run journal) | Verified on `f97a5f52` |
| Run it in a Simulator yourself | Needs a Mac with Xcode: download the `NarrowGateFitness-iOS-Simulator` artifact of the iOS workflow (offline edition) and drag it onto a booted Simulator, or follow `docs/TESTFLIGHT_FIRST_BUILD_GUIDE.md` |
| TestFlight | **Not ready to upload; blocked on owner items**: paid Apple Developer membership, App Store Connect app record, signing (API key as GitHub secrets), a production HTTPS deployment for `CAP_SERVER_URL` (needs your approval), store products at $24.99/$149.99, privacy labels, reviewer account, then the device tests in `IPHONE_DEVICE_TESTING.md`. The signed build job (`ios.yml`, job `testflight`) exists and uploads only when asked. Nothing was enrolled, purchased, signed or uploaded |
