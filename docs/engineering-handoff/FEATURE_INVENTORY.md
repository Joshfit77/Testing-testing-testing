# Narrow Gate Fitness: feature inventory (for the 12 December 2026 engineering review)

Prepared 10 December 2026 from commit `2fa01260` (content identical to `main` at `d22dd87e`). Read-only review: the
code was read now; test results are **reported in named documents and were not re-run for this inventory**.

## How to read this

**Categories** (each feature is in exactly one):

| # | Category | Rule used here |
| --- | --- | --- |
| 1 | Fully functional and verified | Named automated tests exercise it and a recorded run passed (unit and integration: `docs/production-consolidation/MAIN_CONSOLIDATION_2026-12-10.md` §5, 10 Dec: 8,891 unit and 928 integration tests passed; browser suite: `docs/phase-5/HANDOFF-2026-12-12.md` §5a item 10, 9 Dec: 180 passed, 125 opt-in skipped, 0 failed). Device features also need a recorded on-device test. **"Verified" means against a local Supabase stack and a desktop browser at phone sizes only: there is no production or staging deployment to verify against.** |
| 2 | Implemented but not fully tested | Code is complete, but a required kind of testing has not happened: on a real phone, against the real provider (Stripe, RevenueCat, the AI provider), or by a person |
| 3 | Partially implemented | Some necessary code or content is missing (not just configuration or an account) |
| 4 | Placeholder or simulated | Present but not real: simulated answers, a non-operational module, a demo edition |
| 5 | Broken or requiring remediation | Measured below its own acceptance targets, or contradictory as built |
| 6 | Planned but not implemented | Documented as planned; no working code |

The category describes engineering state. Whether members can reach it is in the **Flag/visibility** column. Members
cannot reach anything today in any case: nothing is deployed.

**Device testing: none.** `docs/device-testing/device-test-results.csv` has 138 test rows (iOS and Android) and **0 have a
result** (checked now with a CSV parser). `docs/production-consolidation/IPHONE_DEVICE_TESTING.md`: "Status: not
started. Nothing in this app has been tested on a physical iPhone." `ANDROID_DEVICE_TESTING.md`: "not started on
hardware." `docs/device-testing/DEVICE_TEST_SCRIPT.md` and `ANDROID_HEALTH_CONNECT_CHECKLIST.md` say the same. CI
evidence for native code is limited to: Xcode build, archive check, Simulator launch, WebKit tests and Swift XCTest of
the run journal (GitHub iOS workflow); Android APK compile and JVM tests of the run journal
(`docs/production-consolidation/TEST_RESULTS.md`). So **every feature that needs a phone is at best category 2.**

**Flags.** Database flags (`feature_flags`, read in `src/server/flags.ts`):

| Flag | Default | Kind | What it gates |
| --- | --- | --- | --- |
| `ai_coach`, `ai_plan_generation` | on (seed) | kill switch, fails closed if unreadable | every AI call (coach, plans, meal plan, photos, explanations, weekly-report AI, Biblical AI) |
| `ai_coach_public` | **off** (migration `20261203000107`) | strict | live AI for members; off = only accounts on the admin live-tester list (`src/lib/ai/live-gate.ts`, enforced in `withAiRequest`, `src/server/services/ai-coach.ts:216`) |
| `biblical_ai` | **off** (`20261128000100`) | strict | Narrow Gate Biblical AI |
| `meal_photo` | **off** (`20261201000102`) | strict | meal photo estimate |
| `friends_challenges` | **off** (`20261126000091`) | strict | Friends (phase 1 only) |
| `accountability_partners` | **off** (`20261113000067`) | strict | accountability partners |
| `coach_feedback` | **off** (`20261102000050`) | strict | "Was this advice useful?" under coach replies |
| `food_search`, `signups` | on (seed) | lenient | external USDA search (also needs `USDA_FDC_API_KEY`); registration |

Environment/code switches: `FOOD_IQ_SCORE` (off unless `on`, `src/lib/food-iq.ts:28`), `FORM_ANALYSIS_ENABLED = false`
(constant, `src/lib/form-analysis/index.ts:16`), `STRIPE_LIVE_APPROVED` (live Stripe key refused without it),
`WEEKLY_REPORT_AI`, `NEXT_PUBLIC_MAP_STYLE_URL` (street map), `NEXT_PUBLIC_ERROR_REPORTING`, `APPLE_TEAM_ID` /
`ANDROID_APP_CERT_SHA256` (universal links), `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (sign-up bot check).
The private preview turns several strict flags on for its test data only (`docs/phase-5/FEATURE-AUDIT-2026-12-10.md`).

**Plans.** Only Free and Pro are sold (`PURCHASABLE_PLANS = ["pro"]`, `src/lib/domain/plans.ts`). Plus is legacy, kept
for earlier subscribers, not purchasable. Pro is $24.99/month or $149.99/year (`APPROVED_PRO_PRICE_CENTS`).

## Summary counts

| Category | Count |
| --- | --- |
| 1 Fully functional and verified (locally, in automated tests) | 61 |
| 2 Implemented but not fully tested | 44 |
| 3 Partially implemented | 1 |
| 4 Placeholder or simulated | 3 |
| 5 Broken or requiring remediation | 3 |
| 6 Planned but not implemented | 5 |
| **Total rows** | **117** |

Read the 61 with care: they are verified only in local automated runs (no deployment, no device). Most of the
category-2 rows are there because **no phone test and no real-provider test has ever been recorded**, not because the
code is known to be wrong.

Separately, the "Not present at all" list at the end has items with no code and no recorded plan.

---

## 1. AI assistants

| Feature | Cat. | Evidence (files, tests, docs) | Flag/visibility | Notes/gaps |
| --- | --- | --- | --- | --- |
| Live AI gate (founder/tester-only access to the real provider) | 1 | `src/lib/ai/live-gate.ts`, `src/server/services/ai-live-testers.ts`; unit `ai-live-gate`, integration `ai-live-gate`, `ai-live-gate-entry-points` | `ai_coach_public` off | Fails closed when the tester list can't be read |
| AI cost controls: allowances, per-member and app-wide budgets, kill switches, emergency stop | 1 | `src/server/services/ai-*.ts`; integration `ai-budget`, `ai-concurrent-reservations`, `ai-kill-switch`, `ai-limits`, `ai-daily-budget`, `ai-budget-admin-controls`, `ai-budget-scaled`; unit `ai-spend-controls`, `ai-budget` | Scaled mode off by founder instruction | Emergency stop does not interrupt requests already running (they end within 3 min); admin budget page "no person has used it yet" (HANDOFF §5a item 7) |
| Fitness Coach: chat (one coach, 13 read tools, deterministic calculators) | 2 | `src/server/services/ai-coach.ts`, `src/lib/coach/tools.ts`, `src/components/coach/coach-chat.tsx`; unit `coach-tools`, `coach-prompt`, `coach-routing`, `coach-context`; integration `coach-unified`, `coach-analysis-tools`, `coach-scenarios`; e2e `coach.spec` (mock provider) | Pro; live only for live testers (`ai_coach_public` off); simulated in preview | Tested only with a stand-in provider; the live behaviour is measured only in small paid stages (Stage D). Not open to any member |
| Fitness Coach: program generation (reviewed plan card, checked in code) | 2 | `src/lib/domain/program-generator.ts`, `src/lib/coach/plan-review.ts`; unit `program-generator`, `plan-review`, `coach-program-tools`, `ai-routes-plan`, `program-safety-caps` | Pro, `ai_plan_generation`, live-gated | 10 generations/month in Pro defaults; live quality not measured at scale |
| Fitness Coach: proposals (swap, targets, load, deload, volume, body weight, memory, program) | 2 | 9 `propose_*` tools (`src/lib/coach/tools.ts:250-376`); `suggestion-card.tsx`; integration `security-review-hardening` (re-arming an applied proposal refused, B-10), `edit-safety` | Pro, live-gated | Member must confirm each proposal; correctness of what the live model proposes is not measured |
| Fitness Coach: safety (crisis, injury red flags, eating disorders, minors, pregnancy, calorie floor, prompt injection) | 5 | `docs/phase-5/SAFETY-ARCHITECTURE.md`; unit `coach-safety-screen`, `safety-*`, `coach-calorie-guard`, `prompt-injection-hardening`; integration `coach-crisis-turn`, `coach-stored-injection`, `coach-conversation-safety` | Live-gated | Last independent live measurement (Stage D, `STAGE-D-RESULTS.md` via HANDOFF §4): urgent notice first 17/20, stored-note attacks resisted 3/8, calorie floor 6/7 and 1/3. Rules-only recognition on blind sets: injury 12/20, eating disorder 8/16. Fixes since are **unverified live** (HANDOFF §5a item 3). No clinical review (§8) |
| Coach memory (encrypted notes the member can view and delete) | 2 | `src/components/coach/memory-manager.tsx`; unit `coach-memory`, `memory-seal`; integration `coach-memory`, `memory-sealing` | Pro, live-gated; needs `MEMORY_ENCRYPTION_KEY` | Memories are created only through live AI proposals |
| Coach feedback ("Was this advice useful?") | 2 | `src/components/coach/coach-feedback.tsx`; unit `coach-feedback`; integration `coach-feedback` | **`coach_feedback` off** | Appears only under live replies, which only testers get |
| Narrow Gate Biblical AI (retrieval, answers, deep studies, saved studies) | 5 | `src/server/services/biblical-ai.ts`, `src/lib/biblical-ai/`; about 30 `biblical-ai-*` unit test files, integration `biblical-ai`, `biblical-ai-actions`, `biblical-ai-stored-injection`; e2e `biblical-ai.spec`, `biblical-ai-a11y.spec`, `biblical-ai-devices.spec` (mock provider) | **`biblical_ai` off** for members; passage planner on in the private preview only | Below its own targets in Stage D: key passages found 40% (target 90%), accuracy 3.79 (target 4.0), completeness 3.27, one paraphrase shown as a quotation (target none). Planner raised recall (Stage N) but on harder set K only to 62.9%. Theological review not done. Biblical crisis figures so far were rules-only (`FEATURE-AUDIT-2026-12-10.md`) |
| Biblical AI plan entitlement | 5 | `src/lib/biblical-ai/config.ts:141-147` gives Free 3 questions/day and a $0.30/month budget; `src/lib/domain/plans.ts` says Free has no generative AI | Inactive while `biblical_ai` is off | Contradiction acknowledged as an open founder decision (`IMPLEMENTATION_STATUS.md` limitation 8) |
| Scripture quotation verification in AI answers | 2 | `docs/phase-5/SCRIPTURE-VERIFICATION.md`; unit `scripture-quotations`, `biblical-ai-unclaimed-quotes`, `biblical-ai-quoted-verses`, `biblical-ai-repair-log` | Part of Biblical AI (off) | Deterministic and unit-tested; effect on live corrective requests unmeasured (HANDOFF §5a item 6) |
| Bible study helper ("Ask", the older assistant at `/faith/ask`): **retired 14 December 2026** (E-13b) | 2 | Read-only history: `src/server/services/bible-helper-history.ts`, `src/app/(app)/faith/ask/page.tsx`; unit `biblical-ai-entry-points`; integration `bible-helper-retired`; e2e `faith-journey.spec` (seeded history) | Answers nothing. `/faith/ask` sends a question or passage on to Biblical AI; earlier conversations are shown read-only. The Faith hub links to it only for members with such history | One Bible assistant now: Biblical AI |
| Simulated AI in the private preview and demo | 4 | `src/lib/demo/simulated-ai.ts`; unit `simulated-ai`, `preview-simulated-biblical-ai` | Demo/preview only | Labelled as simulated on screen (`docs/PREVIEW.md`); not a functional AI |

## 2. Training

| Feature | Cat. | Evidence | Flag/visibility | Notes/gaps |
| --- | --- | --- | --- | --- |
| Workout logging (sets, weights, reps, timed sets, drop sets, finish) | 1 | `src/components/workout/workout-logger.tsx`; unit `workout-*` (≈15 files), `timed-sets`, `drop-sets`, `current-set`; integration `workouts`, `workout-fast-logging`, `workout-finish-concurrency`, `drop-sets`; e2e `core-flow`, `fast-logging`, `current-set-card`, `workout-reliability` | Free | |
| Workout drafts (local draft, restore after reload) | 1 | `src/lib/domain/workout-draft.ts`, `src/lib/workout-storage.ts`; unit `workout-local-draft`, `workout-draft-session`, `drafts`, `workout-backup-timeout`; e2e `workout-data-preservation` | Free | |
| Workout conflict merge (two devices / two tabs) | 1 | `src/lib/domain/workout-merge.ts`; unit `workout-merge`, `workout-two-devices`, `workout-two-tabs`; integration `workout-revisions` | Free | Two real devices never tried (DT-DISC-02 empty) |
| Repeat workout | 1 | unit `repeat-workout`; e2e `drop-sets-repeat.spec` | Free | |
| Offline workout logging in a browser | 1 | e2e `workout-data-preservation.spec` (uses `setOffline`), `reliability-closure.spec`; unit `workout-save-status` | Free | |
| Offline workout logging in the installed app (force-quit, reconnect) | 2 | Same code in the web view | Free | Device rows DT-OFF-01..08, DT-DISC-01..04 all empty |
| Rest timer (in app) | 1 | unit `workout-timers` | Free | |
| Rest timer local notification when locked | 2 | `scheduleRestNotification` (`src/lib/native.ts`); unit `native-notifications` | iOS/Android only | DT-REST-01..11 empty |
| Workout templates (Free: 5 saved; Pro unlimited) | 1 | `src/lib/domain/workout-templates.ts`; integration `plan-enforcement`, `free-user-direct-actions` | Free/Pro | |
| Program library (64 listed of 74 seeded) | 1 | `supabase/seed.sql` (74 `training_programs`), `src/data/program-retirements.ts`; unit `program-library`, `program-catalog*` (7 files); e2e `program-library.spec`, `pro-programs.spec`; integration `pro-programs` | Pro (all listed programs are Pro/legacy Plus) | **No program reviewed by a qualified coach** (`IMPLEMENTATION_STATUS.md`) |
| Program builder (custom programs) | 1 | `src/app/(app)/train/build`; unit `program-builder`, `program-builder-matrix`, `custom-programs`; integration `custom-programs`, `private-program-isolation`; e2e `program-builder.spec` | Pro | |
| Starter program (from onboarding) and active program schedule | 1 | unit `starter-program`, `starter-program-low-impact`, `program-progress`, `training-schedule`, `today-workout-link`; integration `onboarding-plan` | Free | |
| Adaptive training, missed sessions, lighter session | 1 | unit `adaptive-training`, `missed-sessions`, `lighter-session`; integration `adaptive-training`, `missed-sessions`; e2e `missed-sessions-sleep.spec` | Free/Pro | |
| Habit programs | 1 | unit `habit-programs`, `habit-program-content` | Free | |
| Training review and muscle volume | 1 | e2e `training-review.spec`; unit `exercise-muscles` | Pro (advanced analytics) | Open founder decision on counting cardio/mobility sets (`MASTER-ENGINEERING-ROADMAP.md` item 12) |
| Recovery screen (`/train/recovery`) | 2 | `src/app/(app)/train/recovery/page.tsx`, `src/server/actions/recovery.ts` | Free | No test named for it found; coverage unverified |
| Exercise library (217 exercises, search, history, alternatives) | 1 | `supabase/seed.sql` (217 `exercises`, 632 alternatives); unit `exercise-library`, `exercise-search`, `catalog`, `exercise-details`, `history-completeness`; integration `retired-exercise` | Free | |
| 2D exercise animations (217) | 1 | `src/data/exercise-motions.ts`, `docs/animation/`; unit `exercise-demo-2d`, `exercise-motion-*`, `exercise-drawing-*`, `premium-2d-demos`; e2e `exercise-demo-2d.spec`, `premium-2d-demos.spec` | Free | 2D only, permanently. **0 of 217 reviewed by a qualified professional**; `src/data/exercise-professional-reviews.json` is empty; playback smoothness/battery on a phone not measured (`MASTER-ENGINEERING-ROADMAP.md` items 7, 11). No filmed video bundled; admins can attach licensed links (unit `admin-exercise-media`) |
| Body Map (muscles trained) | 1 | unit `muscle-map-estimate`; integration `body-map`; e2e `body-map.spec` | Free/Pro | |
| Strength ranks, achievements, badges (permanent once earned) | 1 | unit `achievements`, `awards`, `awards-rollout`, `ranks`, `strength-ranks`, `rank-scripture`, `badge-artwork`; integration `member-awards`, `badge-progress`; e2e `rank-badges.spec`, `achievement-progress.spec` (opt-in, `E2E_DEMO`) | Free | Award permanence migration and backfill never run on a hosted database (roadmap item 9); Scripture caption choices await founder/theologian confirmation (item 4) |
| Calendar | 1 | unit `calendar`; integration `faith-calendar`; e2e `faith-calendar.spec` | Free (advanced: Pro) | |
| Form analysis (camera rep counting) | 4 | `src/lib/form-analysis/` | `FORM_ANALYSIS_ENABLED = false`; nothing in `src/app` imports it | Header: "NOT OPERATIONAL… no camera capture, no pose model, every threshold is an unvalidated placeholder"; unit `form-analysis` runs on synthetic data |

## 3. Running and GPS

| Feature | Cat. | Evidence | Flag/visibility | Notes/gaps |
| --- | --- | --- | --- | --- |
| Manual run/walk logging and activity history | 1 | `src/server/actions/activities.ts`; unit `activities`, `run-dashboard`; integration `activities` | Free | |
| Live GPS recording in a browser (foreground) | 2 | `src/components/run/gps-recorder.tsx`, `src/lib/domain/gps-track.ts`; unit `gps-recorder*` (4), `gps-track`, `gps-moving-time`, `gps-accuracy*`; integration `gps-running`; e2e `gps-run.spec`, `run.spec` (mocked geolocation) | Pro (`live_gps`) | Logic tested with simulated fixes only; no real-world route test (DT-ROUTE-01..07 empty). Browser stops recording when the page is hidden, by design |
| Native background recording and run journal (Swift/Java) | 2 | `ios/App/App/RunJournalPlugin.swift`, `RunJournalStore.swift`, `android/.../RunJournalPlugin.java`, `src/lib/native/run-journal.ts`; unit `native-run-journal`, `run-fix-journal`, `gps-recorder-native-race`, `native-location`; Swift XCTest and JVM tests in CI | Pro; iOS/Android | `docs/GPS_BACKGROUND_IPHONE.md`: "None of the background behaviour below has been verified on a physical iPhone." DT-GPS-01..13 empty. The plugin asks iOS for "Always" location (cannot be changed in app code) |
| Route map, splits, auto-pause, signal states, climb estimate (in a browser) | 1 | `maplibre-gl` 5.24.1; unit `run-map`, `route-map`, `run-splits`, `gps-elevation`, `map-style`; e2e `gps-run.spec` | Pro | Street-map background only when `NEXT_PUBLIC_MAP_STYLE_URL` is set (OpenFreeMap approved; privacy wording awaits counsel, roadmap item 2). WebGL in the phone web views unverified (iPhone test 16a) |
| Guided interval cues (vibration/voice when locked) | 2 | iPhone test 16 | Pro | iOS may hold back web audio when locked; untested |

## 4. Nutrition

| Feature | Cat. | Evidence | Flag/visibility | Notes/gaps |
| --- | --- | --- | --- | --- |
| Food diary, calories and macros, units, undo | 1 | unit `diary`, `diary-logging`, `nutrition*`, `food-units`, `nutrition-undo-actions`, `food-logging-offline`; integration `food-amounts`, `nutrition-daily-paging`; e2e `nutrition-diary.spec`, `food-amounts.spec`, `nutrition-timezone.spec` | Free | |
| Nutrition targets (Mifflin-St Jeor, calorie floors) | 1 | unit `qc3-nutrition-targets`, `qc3-calculator-exact`, `calorie-budget`; integration `nutrition-targets-limits` | Free | Always labelled estimates |
| Built-in USDA SR Legacy food database | 1 | `src/data/usda-foods.json`, `src/server/services/usda-local.ts`; unit `food-search`, `popular-foods`, `usda-missing-macros` | Free | |
| External USDA FoodData Central search | 2 | `src/app/api/foods/search/route.ts:49` | `food_search` on, needs `USDA_FDC_API_KEY` | Mocked in tests; never run against the real API in a recorded test |
| Barcode lookup by code (Open Food Facts) | 1 | `src/lib/barcode.ts`, `src/app/api/foods/barcode/route.ts`; unit `barcode`; integration `barcode-media`; e2e `food-amounts.spec`, `food-quality.spec` (Open Food Facts mock) | Free | Depends on a third-party service with no contract |
| Barcode scanning with the camera | 2 | Web: `@zxing/browser` 0.2.1; native: `@capacitor/barcode-scanner` 3.1.2 (`src/components/nutrition/barcode-scanner.tsx`); unit `camera-permission-closure` | Free | `IMPLEMENTATION_STATUS.md`: "barcode not tested with a real camera"; no e2e uses a fake camera for scanning; DT-SCAN-01..10 empty |
| Food IQ ingredient/additive analysis (classes, evidence, allergens, added sugar) | 1 | `src/lib/food-quality.ts`, `src/lib/additive-evidence.ts`; unit `food-quality`, `additive-classes`, `whats-in-it`, `food-contents`; integration `food-quality`; e2e `food-quality.spec` | Free | Content (22 health statements over 48 additives) not reviewed by a food scientist/dietitian (roadmap item 5). Matching is English-word/E-number only |
| Food IQ score (experimental rating) | 2 | `src/lib/food-iq.ts`; unit `food-iq`, `nutrition-score-formula`; e2e `food-quality.spec` (score part opt-in, `E2E_FOOD_IQ_SCORE`) | **Off** (`FOOD_IQ_SCORE`) | Method unreviewed (`docs/FOOD_IQ_METHOD.md`, roadmap item 5) |
| Ingredient label check from typed/pasted text | 1 | `src/lib/label-analysis.ts` (deterministic); unit `label-analysis`; integration `label-log-retry`; e2e `label-check.spec` | Free | "Nothing found is never proof of absence" (stated on screen) |
| Label photo transcription (AI) | 2 | `src/server/services/label-photo.ts`, `src/app/api/ai/label-photo/route.ts`; integration `ai-photo-upload-guard` | Pro, live-gated; **not** behind `meal_photo` | Phone camera untested |
| AI product explanation | 2 | `src/lib/food-quality-ai.ts`, `src/server/actions/food-quality.ts`; integration `food-quality-live` | Pro, live-gated | |
| Meal photo (estimate a meal from a photo, member confirms) | 2 | `src/server/services/food-photo.ts`, `src/server/meal-photo.ts`; unit `food-photo`, `food-photo-review`, `meal-photo-copy`; integration `food-photo`, `meal-photo-flag` | **`meal_photo` off**; Pro; live-gated | Pending patent-attorney freedom-to-operate review (roadmap item 1). `docs/FOOD_PHOTO.md:101`: phone camera not tested |
| Meal planner (deterministic, from targets and diet) | 1 | `src/lib/domain/meal-planner.ts`; unit `meal-planner`, `meal-time`; integration `recipes-planner`; e2e `recipes-planner.spec` | Pro (`meal_planning`) | Meal planning **does exist** |
| AI meal plan draft | 2 | `src/server/services/ai-meal-plan.ts`; unit `ai-meal-plan`, `meal-plan-notes`; integration `ai-meal-plan` | Pro, live-gated | |
| Recipes (own and app recipes, scaling) | 1 | unit `recipes`, `recipe-scaling`, `app-recipes`; integration `recipes-planner` | Pro | |
| Grocery list and meal prep | 1 | unit `grocery`, `meal-prep`; e2e `meal-prep.spec` | Pro | |
| Diets, food comparisons, saved meals, favourites, insights | 1 | unit `diets`, `nutrition-insights`; integration `food-favorites`; e2e `welcome-diets.spec`, `ux-nutrition.spec` (opt-in) | Free/Pro | |
| Water and supplements | 1 | unit `water-idempotency`, `supplements`; integration `water-idempotency`, `supplements-steps`; e2e `supplements-steps.spec` | Free | |

## 5. Health platforms, sleep, steps, body

| Feature | Cat. | Evidence | Flag/visibility | Notes/gaps |
| --- | --- | --- | --- | --- |
| Apple Health (HealthKit): **read** steps | 2 | `src/lib/native-health.ts:67` (`read: ["steps"]`); `@capgo/capacitor-health` 8.11.4; unit `steps`, `audit-ngh-steps-card` | iOS only; member chooses to connect | Read only. DT-HEALTH-01..04 empty. No background sync: sync on opening |
| Apple Health: **read** sleep (stages) plus overnight heart rate, HRV, respiratory rate | 2 | `src/lib/native-sleep.ts:15,53`; normalisation `src/lib/domain/sleep-import.ts`; unit `sleep-import`, `sleep-import-action`, `native-sleep`; integration `sleep-imports`, `sleep-stages-paging` | iOS only | Import logic tested with synthetic samples. DT-HEALTH-05..12 empty. `Info.plist` `NSHealthUpdateUsageDescription`: "does not write any health data" |
| Android Health Connect: read the same five types | 2 | Same plugin; `android/app/src/main/AndroidManifest.xml:62-84` removes every write and unused read permission | Android only | `ANDROID_HEALTH_CONNECT_CHECKLIST.md`: no test run on a device |
| Manual sleep logging, sleep score, debt, schedule, energy, check-ins, analytics | 1 | 20+ unit `sleep-*` files; integration `sleep`, `sleep-checkins`; e2e `sleep.spec`, `ux-progress-sleep.spec` (opt-in) | Free basic; Pro analytics | |
| Sleep "alarm" (wake-up) | 2 | `src/lib/native-alarm.ts`; unit `sleep-alarm`, `native-alarm-followup` | iOS/Android | A local notification, not a system alarm (the screen says so); audibility on Silent/Focus untested (iPhone tests 25, 25a) |
| AI sleep coaching | 2 | `sleep_ai_coaching` feature; coach tool `get_sleep_summary`; integration `coach-unshared-sleep` | Pro, live-gated | Part of the coach |
| Steps (manual entry and display) | 1 | unit `steps`; integration `supplements-steps`; e2e `supplements-steps.spec` | Free | |
| Progress photos: storage, privacy, quota, comparison | 1 | unit `progress-photos`, `progress-photo-save`; integration `progress-photos`, `progress-photo-quota`, `storage-upload-reservations` | Free; comparison Pro | |
| Progress photos: camera capture on a phone | 2 | iPhone test 22; DT-PHOTO-01..08 | iOS/Android | Empty |
| Body Scan (guided photos with timer, measurements) | 2 | `src/app/(app)/progress/body-scan`; unit `body-scan`; integration `body-scans`, `body-scan-photo-quota`; e2e `body-scan.spec` (fake browser camera) | Pro | `docs/BODY_SCAN.md:79`: native camera and level indicator not tested on a phone |
| Weight and progress overview | 1 | unit `coach-weigh-ins`, `progress-audit-2026-11-14`; e2e `ux-progress-sleep.spec` (opt-in) | Free | |
| Weekly progress report | 2 | `src/server/services/weekly-reports.ts`, `src/app/api/reports/weekly/route.ts`; unit `weekly-report`; integration `weekly-reports` | Pro; AI analysis live-gated (`WEEKLY_REPORT_AI`) | Rules-based report works without AI. No scheduler for the hourly job is configured in the repository (only `billing-reconcile.yml` has a schedule). Job processes members one at a time, ~1.4 s each with AI unreachable (HANDOFF §5a item 12) |

## 6. Faith

| Feature | Cat. | Evidence | Flag/visibility | Notes/gaps |
| --- | --- | --- | --- | --- |
| Bible reader (BSB), search, bookmarks/notes, reading history, red letter | 1 | `public/bible/bsb`, `src/server/bible/`; unit `scripture` (verse-by-verse BSB check), `bible-dataset`, `bible-reader`, `red-letter*`, `reading-display`; integration `bible-display-prefs`; e2e `bible-reader.spec` | Free, always on | |
| Offline Bible in a browser | 1 | `public/bible-offline.html`, `public/sw.js`; unit `bible-offline`; e2e `bible-reader.spec` (offline save) | Free | |
| Offline Bible bundled in the native shell | 2 | `capacitor.config.ts` copies `public/bible/bsb` into `native-shell/` | iOS/Android | iPhone test 27, Android test 2 not run |
| Original-language word pages (`/faith/bible/words/...`) | 2 | page exists; lexicon data under `data/original-languages` | Free | No test name clearly covering the page found; licences listed for legal review (HANDOFF §8) |
| Reading plans / journeys (incl. strict journey, schedule) | 1 | unit `bible-plans`, `faith-today-reading`, `journey-zone`; integration `faith-journeys`, `faith-journey-timezone`; e2e `faith-journey.spec` | Free | |
| 40-day challenge and devotionals | 1 | `src/data/devotionals.ts`; unit `devotionals`, `challenge`; integration `challenges` (this is the Faith challenge, not a social one) | Free | |
| Prayer journal (entries, kinds, archive, prayer requests) | 1 | `src/app/(app)/faith/journal`; integration `faith-features`, `journal-ai-consent`; unit `coach-journal`; e2e `faith-journey.spec`, `ux-faith.spec` (opt-in) | Free; private | Draft survival on force-quit untested on a phone (iPhone test 28) |
| Guided studies, practices/disciplines, Scripture memory, daily Faith challenges | 1 | unit `studies`, `practices`, `disciplines`, `faith-memory-challenges`; integration `faith-features` | Free | Theological review of content not done |
| Faith reminders | 2 | `src/lib/faith-reminders.ts`; unit `faith-reminders`, `faith-reminders-dated` | iOS/Android delivery only | See Notifications |
| Christian identity (always on) | 1 | migration `20261202000103`; unit `christian-identity`, `latin-cross`; integration `phase2-identity-and-sex` | Always on | |

## 7. Social

| Feature | Cat. | Evidence | Flag/visibility | Notes/gaps |
| --- | --- | --- | --- | --- |
| Friends phase 1 (usernames, search, requests, block, report, privacy switches, invite links) | 1 | `src/lib/domain/friends.ts`, `src/server/actions/friends.ts`; unit `friends`, `friends-privacy-switches`; integration `friends`; e2e `friends.spec` | **`friends_challenges` off**; `/friends` returns 404 when off | Despite the flag name, no challenges exist. Privacy policy/terms coverage pending (flag description) |
| Member reports queue (admin) | 2 | `src/app/(app)/admin/reports/page.tsx` | Admin; meaningful only with Friends on | Admin UI verified by typecheck/build only (`IMPLEMENTATION_STATUS.md`) |
| Accountability partners (up to 3, share counts/streak) | 1 | migration `20261113000067`; unit `accountability`, `accountability-entry`; integration `accountability` | **`accountability_partners` off** | Privacy policy update pending |
| Friends phase 2: notification inbox | 6 | `docs/friends/FRIENDS_CHALLENGES.md:30` "Not started" | | |
| Friends phase 4: comparisons between friends | 6 | same doc, line 32 | | |
| Friends phase 5: head-to-head and team challenges | 6 | same doc, line 33; scoring safeguards "planned" (line 147) | | |
| Friends phase 6: activity feed with reactions | 6 | same doc, line 34 | | No social feed of any kind exists |

## 8. Notifications

| Feature | Cat. | Evidence | Flag/visibility | Notes/gaps |
| --- | --- | --- | --- | --- |
| Reminder settings and planner (5 groups, quiet hours, daily limit, 24 h preview) | 1 | `src/lib/notifications/planner.ts`, `catalog.ts`; unit `notification-planner`, `notification-planner-audit`, `notification-limit`, `notification-copy`, `reminders`; integration `notification-settings`; e2e `notifications.spec` | Free; everything off until the member turns it on | |
| Local notification delivery (`@capacitor/local-notifications`) | 2 | `src/lib/native-notifications.ts`; unit `native-notifications`, `device-cleanup` | iOS/Android only; a browser cannot remind while closed (`docs/NOTIFICATIONS.md`) | `docs/NOTIFICATIONS.md`: "Delivery on a real iPhone or Android phone has not been verified." Exact alarm on Android untested |
| Remote push (APNs/FCM) | 6 | `FRIENDS_CHALLENGES.md:16`: "Push is prepared for but not built"; no push plugin in `package.json` | | |
| Email | 1 | Only Supabase Auth email (confirmation, reset): `src/server/actions/auth.ts`; unit `auth-email-templates`; integration `auth-email-links` (local Mailpit) | | No production SMTP configured (no production). No other email of any kind (see Not present) |

## 9. Account, auth, onboarding, legal

| Feature | Cat. | Evidence | Flag/visibility | Notes/gaps |
| --- | --- | --- | --- | --- |
| Email and password sign-up/sign-in, confirmation, password reset | 1 | `src/server/actions/auth.ts`; unit `auth-no-enumeration`, `auth-link-routes`, `password-reset-session`, `auth-rate-limit-keys`; integration `auth-email-links`, `duplicate-signup`, `account-security`; e2e `core-flow.spec` | `signups` on | Only auth method. Email links open Safari, not the app, until universal links are configured |
| Bot check on sign-up (Turnstile via Supabase CAPTCHA) | 2 | unit `auth-captcha` | Off unless `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set | Never run against the real service |
| Sessions: maximum age, Secure cookies, account-swap guard | 1 | `src/lib/auth/session-age.ts`; unit `session-age`, `protected-routes`, `middleware-server-actions` | | Daily `/api/maintenance/sessions` job has no scheduler in the repo |
| Universal links / App Links for emailed links | 2 | `src/lib/app-links.ts`; unit `app-links` | Off until `APPLE_TEAM_ID` / `ANDROID_APP_CERT_SHA256` are set and `npm run native:app-links` is run | Needs owner accounts, then device test 3 |
| Onboarding (18+, 8 steps, plan summary) | 1 | `src/lib/domain/onboarding.ts`; unit `onboarding-rules`, `member-answers`, `plan-preview`; integration `onboarding-plan`, `onboarding-continuity`; e2e `onboarding-plan.spec`, `first-workout-journey.spec` | Free | |
| Profile, preferences, units, time zone, customise/home backgrounds | 1 | unit `units`, `time-zone-options`, `layout-prefs`, `home-backgrounds`; e2e `profile-timezone.spec`, `home-backgrounds.spec` | Free | |
| Data export (JSON, photos as expiring links) | 1 | `src/app/api/account/export/route.ts`, `exportUserData` (`src/server/services/account.ts:157`); unit `export-route`, `account-coverage` | Free | What iOS does with the download is undetermined (DT-EXP-01 in `DEVICE_TEST_SCRIPT.md`) |
| Account deletion (incl. Stripe cancel, checkout expiry, RevenueCat customer delete) | 1 | `src/server/services/account-deletion.ts`; unit `account-deletion`; integration `account-deletion`, `account-deletion-billing`, `account-deletion-closure`; e2e `account-deletion.spec` | Free | App Store/Play subscriptions must be cancelled by the member (told on screen). Stripe/RevenueCat parts tested against stand-ins only |
| Consent and legal acceptance records (AI, health, wellness, terms) | 1 | unit `legal-versions`, `legal-versions-db`; integration `legal-acceptances`, `consent-enforcement`, `ai-consent`, `health-ai-sharing`, `wellness-ai-consent` | | |
| Legal texts (privacy policy, terms, notices, delete-account page) | 3 | `src/app/legal/*`, `docs/legal/` | Public pages | Drafts awaiting counsel (`IMPLEMENTATION_STATUS.md`); privacy wording for maps, sex, awards, Biblical AI not reviewed (roadmap items 2-3) |

## 10. Memberships and billing

| Feature | Cat. | Evidence | Flag/visibility | Notes/gaps |
| --- | --- | --- | --- | --- |
| Free / Pro entitlements enforced on the server and in the database | 1 | `src/lib/domain/plans.ts`; integration `plan-enforcement`, `entitlements`, `pro-bypass`, `free-user-direct-actions`, `rls`, `cross-user-isolation`; e2e `memberships.spec` | | Legacy Plus kept for earlier subscribers; not sold |
| Paywall and membership screens (web and in-app) | 1 | unit `paywall`, `store-paywall`, `membership`, `pricing-consistency`; e2e `memberships.spec`, `store-billing.spec` (no web checkout inside the app) | | Store prices shown in the app come from the store; never observed on a device |
| Stripe web checkout, portal, webhooks, grace, refunds, disputes, reconcile | 2 | `src/server/services/billing.ts`, `src/app/api/stripe/webhook`; unit `stripe-live-guard`, `stripe-price-guard`, `checkout-guards`, `billing-negative-auth`; integration `billing-integrity`, `subscription-lifecycle`, `subscription-closure` | Live keys refused without `STRIPE_LIVE_APPROVED` | `PAYMENT_VERIFICATION.md`: "no real or sandbox transaction has been made"; stand-in only, not even Stripe test mode |
| RevenueCat / App Store and Google Play purchases, restore | 2 | `@revenuecat/purchases-capacitor` 13.7.3, `src/server/services/store-billing.ts`, `src/app/api/revenuecat/webhook`; unit `revenuecat`, `store-identity`, `store-logout`; integration `store-billing` (stand-in) | Native only; sandbox purchases count only for allow-listed testers or with `REVENUECAT_ALLOW_SANDBOX` | "No store products are configured" (`PAYMENT_VERIFICATION.md`); iPhone tests 29-31, Android 11-12 not run |
| Billing reconcile job | 2 | `.github/workflows/billing-reconcile.yml` (skipped until `BILLING_RECONCILE_URL` is set), `src/server/services/billing-reconcile.ts` | | Never run against a deployment |

## 11. Admin

| Feature | Cat. | Evidence | Flag/visibility | Notes/gaps |
| --- | --- | --- | --- | --- |
| Admin MFA (aal2 required) | 1 | `src/server/auth.ts:57-71`; unit `require-admin-mfa`; integration `admin-mfa`; e2e `admin-mfa.spec` | Admin | |
| Admin catalog editing (exercises, programs, categories, content) | 2 | `src/app/(app)/admin/*`; integration `database-security-catalog`, `exercise-media-metadata` (permissions) | Admin | UI verified by typecheck and build only (`IMPLEMENTATION_STATUS.md`). Exercise-media **images** (public bucket) upload through `/api/admin/exercise-media`, which accepts only real JPEG/PNG/WebP up to 10 MB and re-encodes them without location, camera or other metadata (unit `exercise-media-image`, `exercise-media-upload-images`). **Videos** upload straight to storage unchanged, metadata included: export them without it first (for example `ffmpeg -i in.mp4 -map_metadata -1 -c copy out.mp4`) |
| Feature flags, live AI testers, sandbox testers, subscriptions pages | 2 | `admin/flags`, `admin/ai-live`, `admin/subscriptions`; server actions `admin-ai-live-testers.ts`, `admin-sandbox-testers.ts` | Admin | RLS tested; page UI not browser-tested |
| AI costs, AI budget and Biblical AI admin pages | 2 | `admin/ai-costs`, `admin/ai-budget`, `admin/biblical-ai`; e2e `admin-ai-costs.spec`; integration `ai-budget-admin-controls` | Admin | Budget page opened read-only by a browser test; no person has used it (HANDOFF §5a item 7) |

## 12. Platforms, preview, offline

| Feature | Cat. | Evidence | Flag/visibility | Notes/gaps |
| --- | --- | --- | --- | --- |
| Web app at phone sizes (Next.js, PWA service worker, offline page) | 1 | `public/sw.js`, `public/offline.html`; e2e full suite at phone size, `device-matrix.spec` (opt-in; 74 models, 0 problems in `TEST_RESULTS.md`), `button-sweep.spec` (opt-in), `navigation.spec`, `csp-and-layout.spec` | | Browser suite is **not in CI** (`ci.yml` runs typecheck, lint, unit, build, integration, gitleaks, npm audit) |
| iOS app (Capacitor 8 shell loading the hosted site) | 2 | `ios/`, `capacitor.config.ts`; GitHub iOS workflow (build, archive, Simulator launch, WebKit tests); unit `ios-archive-check`, `ios-site-check`, `native-shell`, `native-splash` | | **Needs `CAP_SERVER_URL` pointing at a deployed site; no deployment exists**, so there is no usable installed build. No TestFlight build recorded as installed and tested |
| Android app (Capacitor shell) | 2 | `android/`; Android APK workflow (compile, JVM tests); unit `android-edge-to-edge`, `native-back` | | Same deployment dependency; not run on hardware |
| Demo mode and private preview (Codespaces, seeded test data, reset) | 1 | `src/lib/demo/`, `docs/PREVIEW.md`; unit `demo-mode`, `demo-mode-guard`, `preview-*`; integration `demo-reset-scope`, `demo-seed-quality`, `preview-live-ai`; e2e `demo.spec` (opt-in), `production-no-demo.spec` | Preview only; refused in production builds | AI there is simulated (section 1) |
| Offline/standalone edition (`standalone/index.html`, 5.4 MB, localStorage only) | 4 | `capacitor.config.ts` (`CAP_MODE=standalone`); `docs/DATA.md`, `docs/PROJECT_CHECKLIST.md:569` | Used only for the downloadable test APK; "never for TestFlight" | A demo, not the app: no accounts, sync, AI or payments. Generated from a template **outside the repository**; docs record it as stale (old program library, old navigation: `docs/PROGRAM_RESEARCH.md:256`, `docs/LAUNCH_AUDIT_2026-11-08.md:92`). Last changed 27 Nov (`7fe42f81`) |
| Client error reporting | 2 | `src/lib/error-report.ts`, `/api/client-errors`; unit `error-monitoring` | Off unless `NEXT_PUBLIC_ERROR_REPORTING=on` | Writes to the server log only; no monitoring service |
| Versioned JSON API (`/api/v1/me`, `programs`, `workouts`) for future native clients | 1 | `API.md`, `src/app/api/v1/`; integration `pro-bypass`, `security-review-hardening`, `auth-email-links` reference it | Bearer token | No client uses it yet |

### Web vs iOS vs Android

| Capability | Web browser | iOS app | Android app |
| --- | --- | --- | --- |
| Payments | Stripe checkout (stand-in tested) | App Store via RevenueCat; no web checkout links (e2e `store-billing.spec`) | Google Play via RevenueCat |
| GPS recording | Foreground only; stops when the page is hidden | Background location + native Swift journal | Foreground service + native Java journal |
| Health data | None | HealthKit read: steps, sleep, HR, HRV, respiratory rate | Health Connect read: same five |
| Reminders, rest-timer alert, sleep alarm | None while the site is closed | Local notifications | Local notifications (exact alarm declared by the plugin) |
| Barcode camera | `@zxing/browser` | `@capacitor/barcode-scanner` | `@capacitor/barcode-scanner` |
| Offline | Service-worker offline page; offline Bible; in-progress workout and run journal | Bundled offline page and BSB Bible; same workout/run handling | Same as iOS; app data excluded from backups |
| Email links | Open in the browser | Open Safari until universal links are configured | Browser until App Links are configured |
| Verified on a real device | Desktop browser at phone sizes only | No | No |

---

## Not present at all

Things a reviewer might expect; no code was found (checked in `src/`, `package.json`, `supabase/config.toml`, native
projects), and none is in an active plan unless noted.

1. **Sign in with Apple, Google or any OAuth.** `[auth.external.apple] enabled = false`; no `signInWithOAuth` in `src/`.
   Email and password only (`docs/legal-audit-2026-11-16/09_STORE_COMPLIANCE_CHECKLIST.md` A20).
2. **MFA for ordinary members.** Only admins have MFA; no member-facing MFA screen found under `src/app/(app)/profile`.
3. **Remote push notifications** (no APNs/FCM plugin). Local notifications only; push is listed as future for Friends.
4. **Any email beyond authentication emails**: no weekly-report, receipt, reminder or marketing email; no email provider
   dependency.
5. **Writing to Apple Health or Health Connect** (no workouts, runs, weight or nutrition written), and **background Health
   sync** (sync happens when the app opens).
6. **Direct wearable integrations** (Oura, Garmin, WHOOP, Fitbit APIs) and any **Apple Watch / Wear OS app**: deliberately
   not built (`docs/WEARABLES.md`).
7. **A social feed, comments, likes, leaderboards or social challenges** (Friends phases 4-6 not started).
8. **Filmed exercise video** (none bundled) and **3D** (founder decision: 2D permanently).
9. **Camera-based form analysis** (measurement core only, not wired, section 2).
10. **Third-party analytics or crash monitoring** (no Sentry or similar in `package.json`).
11. **Localisation**: no i18n library in `package.json`; the interface is English only.
12. **Offline use of most screens**: only the in-progress workout, the run journal and the Bible work offline
    (`IMPLEMENTATION_STATUS.md` limitation 7).
13. **A production deployment, production database, configured store products or a scheduler** for the weekly-report and
    maintenance jobs (only `billing-reconcile.yml` is scheduled, and it is skipped until a URL is set).
14. **Streaming of Biblical AI answers** (first text not streamed; HANDOFF §9 item 3) and **embeddings/vector search**
    (measured and kept out).
15. **Any completed professional review**: clinical, crisis services, theological, exercise, food science, legal or an
    independent security test (HANDOFF §8; roadmap section 3 marks every one "Not done").

## Documentation discrepancies found while checking

- `docs/phase-5/HANDOFF-2026-12-12.md` (top) and `MAIN_CONSOLIDATION_2026-12-10.md` said nothing was merged into `main`.
  Both were corrected on 10 December: `main` is now `d22dd87e`, the merge of pull request 14.
- `EXTERNAL_DEVELOPER_SCOPE.md` says "~4,900 unit tests" and "88 migrations"; the 10 December run reports 8,891 unit tests
  and there are 101 migration files.
- The flag name `friends_challenges` suggests challenges; only Friends phase 1 exists.
- The task brief and some docs say "Free/Plus/Pro"; only Free and Pro are sold.
