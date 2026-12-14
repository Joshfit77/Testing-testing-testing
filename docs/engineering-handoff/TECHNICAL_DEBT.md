# Technical debt, maintainability and code-quality assessment

Prepared 10 December 2026 for the 12 December review. Repository read at commit `2fa01260` (branch
`claude/sharp-cray-8y0uuv`, same content as `main` `d22dd87e`). Read-only: nothing was built, installed, run against a
service or changed.

**How each statement was established**

| Label | Meaning |
| --- | --- |
| **Read now** | Counted or read in the source today with `git ls-files`, `wc -l`, `grep` or a short read-only script |
| **Doc** | Reported in an existing repository document, named; not re-verified |
| **Unverified** | Could not be checked here; the reason is given |

Type check and ESLint were not re-run; both were reported clean today by the caller (tsc passes; ESLint 0 errors,
0 warnings). No unit, integration or browser test was run for this report.

**Effort scale** (one professional engineer who knows Next.js and Postgres, including review and tests):
S under 1 day, M 1 to 3 days, L 1 to 2 weeks, XL over 2 weeks. **Launch blocker** means a blocker for opening the app
to paying members, not for continued private preview.

---

## 1. Size metrics (read now)

### 1.1 Lines by top-level area

Code files are `.ts .tsx .js .mjs .mts .sql .swift .java .html .css .sh .py` tracked by git. `src/data` is shown
separately because it is generated or hand-entered content, not logic.

| Area | Tracked files | Code files | Lines of code | Notes |
| --- | --- | --- | --- | --- |
| `src/app` | 171 | 165 | 21,111 | 124 files under `(app)`, 18 route handlers under `api/` |
| `src/components` | 227 | 225 | 36,610 | |
| `src/server` | 162 | 162 | 28,404 | services 13,300 (72 files), actions 8,536 (56 files), bible 3,032, coach 1,778 |
| `src/lib` | 303 | 302 | 68,493 | domain 21,365 (110 files), exercise-motion 17,129 (32), biblical-ai 8,142 (19), coach 5,911 (20), safety 1,929 (8) |
| `src/data` | 56 | (data) | 22,032 lines, 2.26 MB | see 1.3 |
| `scripts` | 177 | 167 | 34,085 | evaluation harness alone (`scripts/eval` 15,954 + `scripts/ai-eval` 5,259) is about 21,200 lines, more than `src/app` |
| `supabase/migrations` | 101 | 101 | 11,522 | 259 `create policy`, 51 `drop policy`, 155 `security definer` occurrences in 49 files |
| `ios` | 31 | 10 | 631 (about 497 real) | `ios/RunJournalCore/Sources/.../RunJournalStore.swift` is a symlink to `ios/App/App/RunJournalStore.swift` (134 lines counted twice) |
| `android` | 82 | 6 | 469 | 326 lines of real Java (run-journal plugin, store, one test); the rest is Capacitor template |
| `standalone` | 2 | 2 | 3,205 lines, **5.45 MB** | one self-contained offline edition (`standalone/index.html`) |
| `e2e` | 85 | 85 | 13,212 | Playwright specs |
| `tests` | 700 | (names only) | not counted | 470 files in `tests/unit`, 143 in `tests/integration` (names listed only, per the review rules) |

Application code (`src/` without `src/data`, `.ts .tsx .css`): **154,687 lines**.

### 1.2 The 25 largest source files in `src/` and `scripts/` (excluding `src/data` and JSON)

| # | Lines | File | What it is |
| --- | --- | --- | --- |
| 1 | 5,210 | `src/lib/biblical-ai/answer.ts` | Biblical AI answer schema, quotation matching, teacher attribution, crisis detection, answer validation and repair (51 exports, about 171 functions) |
| 2 | 2,584 | `src/lib/domain/custom-programs.ts` | Custom program builder rules (47 exports) |
| 3 | 1,717 | `src/lib/coach/safety-screen.ts` | Coach rules-based safety screen |
| 4 | 1,571 | `scripts/eval/phase5-economics.ts` | Cost model over live results |
| 5 | 1,570 | `src/components/workout/workout-logger.tsx` | Workout logging screen (client) |
| 6 | 1,485 | `src/lib/exercise-motion/props-athlete-gear.ts` | 2D animation props |
| 7 | 1,470 | `scripts/eval/phase5-budget.ts` | Evaluation budget calculator |
| 8 | 1,445 | `src/lib/exercise-motion/patterns/upper.ts` | 2D animation patterns |
| 9 | 1,380 | `src/app/globals.css` | Global styles |
| 10 | 1,266 | `scripts/ai-eval/fitness-eval.ts` | Coach evaluation runner |
| 11 | 1,240 | `src/server/services/ai-coach.ts` | Coach **and** the shared AI request layer `withAiRequest` used by every AI feature |
| 12 | 1,232 | `scripts/eval/phase5-stage.ts` | Live evaluation stage runner |
| 13 | 1,089 | `src/server/services/biblical-ai-retrieval.ts` | Biblical AI hybrid retrieval |
| 14 | 1,054 | `scripts/eval/phase5-test-plan.ts` | Evaluation plan |
| 15 | 1,051 | `src/lib/exercise-motion/patterns/agility.ts` | 2D animation patterns |
| 16 | 1,028 | `src/components/nutrition/nutrition-client.tsx` | Nutrition screen (client) |
| 17 | 976 | `src/components/onboarding/onboarding-questionnaire.tsx` | Onboarding |
| 18 | 959 | `src/app/(app)/nutrition/page.tsx` | Nutrition page (server) |
| 19 | 956 | `src/lib/exercise-motion/props.ts` | 2D animation props |
| 20 | 947 | `src/lib/domain/gps-track.ts` | GPS track filtering and distance |
| 21 | 942 | `src/lib/domain/workout-draft.ts` | Workout draft state |
| 22 | 932 | `src/components/train/program-builder.tsx` | Program builder UI |
| 23 | 929 | `src/server/services/biblical-ai.ts` | Biblical AI orchestration |
| 24 | 924 | `src/components/run/gps-recorder.tsx` | Live GPS recorder (client) |
| 25 | 917 | `scripts/eval/phase5-judge.ts` | Evaluation judge |

Just below the cut: `src/server/demo-seed.ts` 914, `src/server/coach/tools.ts` 910, `scripts/eval/phase5-emergency-measure.ts` 854,
`src/lib/safety/medical-emergency.ts` 871, `src/components/badges/badge-art.tsx` 837.

### 1.3 Large data files (listed separately)

| Size | File | Note |
| --- | --- | --- |
| 5.45 MB | `standalone/index.html` | offline edition with inline data and logic |
| 1.01 MB | `src/data/usda-foods.json` | imported by `src/server/services/usda-local.ts` (server only) |
| 447 KB | `src/lib/biblical-ai/routing-model.json` | a trained routing model kept in `src/lib`, not `src/data` |
| 195 KB / 3,366 lines | `src/data/programs.ts` | program catalogue |
| 159 KB / 3,396 lines | `src/data/exercises.ts` | exercise catalogue (dynamically imported by `src/components/train/exercise-demo.tsx`) |
| 60 KB | `src/data/devotionals.ts` | imported by a client component (`src/components/faith/faith-challenge.tsx`) |
| about 13 MB | `data/` (81 files) | original-language lexicons, concordance, cross-references (gzip) |
| about 9.6 MB | `public/` | includes about 2.6 MB of video for one exercise (`public/exercise-demos/dumbbell-curl/`) |
| about 6.7 MB | `scripts/badge-art/` | three badge posters of 2.1 to 2.4 MB each |

---

## 2. Oversized files and god modules

| Item | Why it matters | Blocker? | Effort |
| --- | --- | --- | --- |
| **`src/lib/biblical-ai/answer.ts` (5,210 lines)** mixes the answer schema, quotation matching against the BSB, prose repair, teacher attribution, crisis and danger regexes and safety texts (`SAFETY_TEXT`, `CRISIS_PATTERN`, `isCrisisMessage` around lines 1639 to 1850), and dozens of hand-written natural-language regexes (`CUE_DENIED_BEFORE`, `NEGATION_AFTER`, `MEMBER_FRAMING`…, lines 1850 to 4856). Even the legacy Bible helper imports its crisis detection from here (`bible-ai.ts` (removed) line 30). | Correctness of Scripture verification and crisis detection depends on one file nobody can review in a sitting; a change to quotation repair can silently change crisis handling. Split into schema, quotation verification, prose repair and safety modules before professional review. | No (refactor), but its **review** is part of the theological/safety review that is a blocker for Biblical AI | L |
| **`src/server/services/ai-coach.ts` (1,240 lines)** holds the coach turn **and** `withAiRequest`, the request layer every AI feature uses (flags, consent, budgets, reservations, limits, metering). Weekly reports, Biblical AI and the legacy Bible helper import `AiError, withAiRequest` from "ai-coach" (`src/server/services/weekly-reports.ts` line 26, `bible-ai.ts` line 29). | Spend control is the app's main financial control; it should live in its own module with its own tests so a coach change cannot touch it. | No | M |
| **`src/lib/coach/safety-screen.ts` (1,717)** and **`src/lib/safety/medical-emergency.ts` (871)**: rules-based safety screens. | Large regex surfaces; Doc `HANDOFF-2026-12-12.md` section 5a reports rules-only recall of 12/20 (injury red flags) and 8/16 (eating-disorder signs) on blind sets. | Review: Yes (clinical review is listed as required) | M to split; review time is separate |
| **`src/lib/domain/custom-programs.ts` (2,584)** | 47 exports in one file; program-builder validation, generation and audit together. | No | M |
| **Client screens over 900 lines**: `workout-logger.tsx` 1,570, `nutrition-client.tsx` 1,028, `onboarding-questionnaire.tsx` 976, `program-builder.tsx` 932, `gps-recorder.tsx` 924; server page `nutrition/page.tsx` 959. | Hard to test (no test file name matches most of them, section 6) and to change safely; the GPS recorder is also a data-loss risk area. | No | L in total |
| **`src/lib/exercise-motion` (17,129 lines, 32 files)**: a procedural 2D athlete animation engine; 22 of its 32 files have no test whose name matches. | A quarter of `src/lib` is animation geometry. Low risk to members, high maintenance cost. | No | none needed now; freeze |

---

## 3. Duplicate implementations (read now unless marked)

| # | Duplicate | Locations | Why it matters | Blocker? | Effort |
| --- | --- | --- | --- | --- | --- |
| D-1 | **Resolved 14 December 2026 (E-13b): the legacy helper was retired**; Biblical AI is the only Bible AI path, and `/faith/ask` shows earlier helper history read-only. As recorded before: **Two Bible AI paths.** The legacy "Ask about the Bible" helper (own system prompt `BIBLE_AI_SYSTEM`, own limits `BIBLE_AI_LIMITS`, own tables `bible_ai_messages` and `bible_ai_usage`, a server action) and the Biblical AI (hybrid retrieval, verification, model safety check, API route). | Legacy: `bible-ai.ts` (removed) (219), `actions/bible-ai.ts` (removed), `lib/bible/ai.ts` (removed) (170), `src/app/(app)/faith/ask/page.tsx`, `bible-ask.tsx` (removed). Current: `src/server/services/biblical-ai*.ts` (3,191 lines in 7 files), `src/lib/biblical-ai/`, `src/app/api/biblical-ai/ask/route.ts`, `src/app/(app)/faith/biblical-ai/`. | The legacy path is **still linked**: `src/app/(app)/faith/page.tsx` line 109 shows `/faith/ask` whenever Biblical AI access is off, and `src/app/(app)/search/page.tsx` line 58 always lists it. It is gated on the `ai_coach` flag, plan and consent and goes through `withAiRequest`, but it does **not** call `runSafetyModelCheck` (only the coach and Biblical AI do: `ai-coach.ts` line 932, `biblical-ai.ts` line 836, `biblical-ai-before-answer.ts` line 100) and does not use the newer quotation verification. None of the Phase 5 evaluations measured it (unverified whether any did; no Phase 5 doc read names it). Decide: delete it, or hold it to the same safety layers. | **Yes** (a less-guarded AI path reachable by Pro members once AI is on) | S to remove (plus a migration to drop tables later); M to bring up to standard |
| D-2 | **Several rate/usage limiters.** (a) shared database limiter `rate_limit_hit` with an in-memory fallback, `src/server/rate-limit.ts`; (b) AI per-minute and in-flight limits inside `reserve_ai_usage` and `ai-coach.ts` (`AI_RATE_LIMIT_PER_MINUTE`, line 244); (c) the legacy Bible helper's own per-minute/daily/monthly limits, `lib/bible/ai.ts` (removed) lines 157 to 160, counted in `bible_ai_usage`; (d) email-link limiter `src/server/auth-link-limit.ts` (a thin wrapper of (a), fine). | | (c) is gone with D-1 (14 December 2026). Before: (c) duplicates (b) with different numbers; (a)'s fallback counts per instance, which on serverless means effectively no limit if the database call fails (documented in the file header). | No | S (remove (c) with D-1) |
| D-3 | **Plan and price definitions.** Source of truth `APPROVED_PRO_PRICE_CENTS` in `src/lib/domain/plans.ts` line 112 ($24.99 / $149.99; legacy Plus $11.99 at line 155). Also hard-coded: `standalone/index.html` ("$24.99 / month or $149.99 / year", 2 occurrences), plan highlights strings in `plans.ts`, billing checks in `src/server/services/billing.ts`, and price constants in `scripts/eval/phase5-stage.ts` and `scripts/finance/forecast.py` (Doc `ECONOMICS-UPDATE-2026-12-09.md` section 4.1). The real prices live in App Store Connect, Google Play and Stripe (`plans.ts` lines 100 to 111). | | A price change has to be made in at least four places plus three stores; the offline edition is not wired to the source of truth. The guard that refuses web checkout when the Stripe price differs (`billing.ts`, "approvedCents") mitigates the web case only. | No | S |
| D-4 | **`standalone/index.html` re-implements the app.** A 5.45 MB single HTML file "every screen works on the device with data stored locally" (`capacitor.config.ts` lines 18 to 25), built into the test APK and the compile-only iOS check (`.github/workflows/android-apk.yml`, `ios.yml`). Last content change 27 November (`git log`). | `standalone/index.html` vs the whole of `src/` | Every feature, copy text, price and safety rule exists twice and the copy is already two weeks behind. It also carries its own palette and logic (`localStorage`). Decide whether the offline edition has a future; if not, remove it and the `CAP_MODE=standalone` paths. | No (never used for TestFlight, per `capacitor.config.ts`) | S to remove; XL to keep in step |
| D-5 | **Two fixed crisis texts with different wording and helplines.** Coach: `src/lib/coach/safety-screen.ts` line 115 (911 / 988, "elsewhere…"). Biblical AI: `SAFETY_TEXT`, `src/lib/biblical-ai/answer.ts` line 1639 (UK/Ireland 116 123, Australia 13 11 14, US 988). The model prompts restate them again (`src/lib/coach/knowledge.ts` lines 38 and 319, `src/lib/biblical-ai/prompt.ts` line 32). | | The crisis-services review (HANDOFF section 8) has to check four places, and they can drift (the self-harm vocabulary already drifted once and was unified into `src/lib/safety/self-harm.ts`, per its header). Move fixed crisis texts to one module. | Yes for the review; the refactor itself is No | S |
| D-6 | **Repeated coach prompt text.** `COMPACT_COACHING_RULES` (`src/lib/coach/knowledge.ts` line 309, "for the offline/demo edition") restates role, safety and nutrition rules from the same file; it has no reference anywhere in `src/`, `scripts/` or `e2e/` (it may be referenced by a unit test; tests were not grepped). | | Dead duplicate of safety prompt text. | No | S |
| D-7 | **Two exercise-demonstration systems.** The procedural 2D engine (`src/lib/exercise-motion`, 17,129 lines) and a pre-rendered "2.5D" video pipeline (`src/lib/exercise-demos.ts`, `src/data/exercise-demos.json`, `scripts/exercise-demos/`, `public/exercise-demos/`). The manifest has one clip (`dumbbell-curl`, status `review`) and `shownDemoAsset` returns only `approved` clips (`exercise-demos.ts` lines 116 to 121), so no video is ever shown. HANDOFF: "The app is 2D only, permanently." | | Retired pipeline still in tree with about 2.6 MB of video. | No | S |
| D-8 | **Stand-ins for the AI provider in three places**: demo simulated answers (`src/lib/demo/simulated-ai.ts`, `simulated-biblical-ai.ts`), the evaluation mock API (`scripts/ai-eval/mock-api.ts`), and request-rule checks (`src/lib/ai/request-limits.ts`, written after the live API refused requests the stand-in accepted, per its header). | | Expected for testing, but each stand-in can diverge from the live API; the Stage B outage (25 strict tools) happened exactly that way (Doc `PROGRESS.md`, 5 December). | No | n/a; keep `request-limits.ts` authoritative |

Not a duplicate: `ios/RunJournalCore/.../RunJournalStore.swift` is a symlink to the app's file so it can be unit tested
with `swift test` (read now: `git ls-files -s` mode 120000).

---

## 4. Dead or likely-dead code

Method (read now): every `export` in `src/` (outside `src/app` and `src/data`) was checked for its name appearing in
any other file under `src/`, `scripts/` or `e2e/`. 1,243 exports in 356 files are used only in their own file (mostly
exported types and helpers used locally, which is harmless). **112 exports are not used anywhere, not even in their own
file.** Unit tests were not searched (review rules), so some of these may be test-only helpers.

| Item | Evidence | Blocker? | Effort |
| --- | --- | --- | --- |
| Legacy Bible helper (D-1) | retired 14 December 2026; see D-1 | No (done) | done |
| **Form analysis** `src/lib/form-analysis/` (10 files, 1,281 lines) | Header: "NOT OPERATIONAL… Nothing under src/app imports this module"; `FORM_ANALYSIS_ENABLED = false` (`index.ts` line 16). Grep finds no import outside the folder. | No | S to remove or move to a branch |
| 2.5D video pipeline (D-7) | no approved asset | No | S |
| Offline edition (D-4) | separate product | No | S to remove |
| **Legacy Plus plan** | `plans.ts` lines 17, 55, 152 to 170, `legacy_plan_terms` handling around line 363. HANDOFF says nothing has been deployed and live payments are off, so no production Plus subscriber can exist. Unverified whether sandbox or TestFlight testers hold Plus. | No | M (touches billing, entitlements and tests) |
| `COMPACT_COACHING_RULES` (D-6) | unreferenced | No | S |
| `PageSkeleton` (`src/components/common/page-skeleton.tsx`) | unreferenced, but deliberately kept for the move to Next 16 (Doc `docs/history/IMPLEMENTATION_STATUS-2026-10-21.md` item 2) | No | none |
| Examples of unreferenced exports | `src/lib/reminders.ts` `loadReminderSettings`, `saveReminderSettings`, `buildReminderSchedule`, `describeSchedule` (older reminder storage, superseded by `src/lib/notifications/`); `src/server/actions/adaptive-training.ts` `clearExerciseTargetAction`; `src/server/services/workouts.ts` `getServerDraft`; `src/lib/domain/ai-economics.ts` `scaledGlobalBudget`, `channelEconomics`, `crossedThresholds`; `src/lib/domain/disciplines.ts` `getDiscipline`, `groupByDiscipline`; `src/lib/types/db.ts` five row types | No | S (one pass with a dead-code tool such as knip, after tests are included) |
| Android template tests | `android/app/src/test/java/com/getcapacitor/myapp/ExampleUnitTest.java`, `androidTest/.../ExampleInstrumentedTest.java` | No | S |
| Unmerged experiment kept in docs | `docs/phase-5/retrieval-round-3-not-merged.patch` (HANDOFF section 5: not merged, kept as a patch) | No | none (documented) |

---

## 5. Unnecessary complexity and inconsistent architecture (read now)

| Item | Evidence | Blocker? | Effort |
| --- | --- | --- | --- |
| **Three data-access styles.** Pages query Supabase directly (159 `.from("…")` calls in 71 files under `src/app`), server actions query directly (407 calls in `src/server/actions`), and services query (378 calls in `src/server/services`). Example (before 14 December 2026): the `/faith/ask` page read `bible_ai_messages` itself; it now goes through `src/server/services/bible-helper-history.ts`. | Authorisation then depends on RLS everywhere and on each author choosing the right client (user vs service role). Pick one rule (pages and actions call services) and enforce it with a lint rule. | No | L to converge; S to add the rule for new code |
| **Server actions and route handlers mixed for the same kind of work.** 56 action files (all `"use server"`) and 18 route handlers. The coach chat is a route (`/api/ai/chat`), Biblical AI asks are a route (`/api/biblical-ai/ask`) but its conversation management is in actions (`src/server/actions/biblical-ai.ts`) (the legacy Bible helper, retired 14 December 2026, asked through an action). | Reasonable reasons exist (streaming needs routes; Bearer API for native), but they are not written down. Document the rule. | No | S |
| **Inconsistent result and error types.** 97 actions return `ActionState` (`src/lib/action-state.ts`), 54 return a `Result`; 17 action files each declare their own local `type Result` with different shapes (e.g. `{ ok: true; message: string }` in `label.ts`, `{ ok: true; data: T }` in `workouts.ts` and `templates.ts`, `({ ok: true } & T)` in `accountability.ts`, `{ ok: true; id?: string }` in `biblical-ai.ts`). Components redeclare them too (`coach/memory-manager.tsx`, `train/training-review.tsx`). | Error handling and messages vary by file; a shared result type would make it testable. | No | M |
| **Evaluation machinery larger than the app's route layer.** About 21,200 lines in `scripts/eval` and `scripts/ai-eval`, a ledger with floors and stage caps (`scripts/eval/phase5-ledger.ts`, `LEDGER_FLOOR` line 120), sealed fixtures, a paid workflow (`.github/workflows/phase5-live-eval.yml`). | Valuable and careful, but a maintenance burden of its own; very few people will be able to change it safely. Consider freezing it after Stage F and keeping only what regression testing needs. | No | n/a |
| **Many redefinitions of the same database function.** `reserve_ai_usage` is defined in 6 migrations (`…000025`, `…000032`, `…000066`, `…000068`, `…000081`, `…000108`). | A reviewer must find the last definition to know the live behaviour. Before the first production migration, consider squashing to a baseline. | Depends on milestone (before the first production migration) | M |
| **Demo, preview and test hooks inside production code.** `isDemoMode()` is called 33 times in `src/`; `src/server/demo-seed.ts` (914 lines), `src/lib/demo/` (8 files), `src/server/test-overrides.ts` (loopback-only stand-ins, ignored in production per its header). | Each branch is a place where production can behave unlike what was tested. The loopback rule is a sound guard. | No | M to isolate behind one boundary |
| **Feature flags and environment switches.** 71 distinct environment variable names read in `src/`; feature flags `ai_coach`, `ai_plan_generation`, `food_search`, `signups`; a separate live-AI gate (`src/lib/ai/live-gate.ts`). | The `ai_coach` flag also switches Biblical AI (through `bibleAiBlocked`), so "AI on" means more than its name. | No | S to document |

---

## 6. Missing test coverage

Method (read now, names only): each file in `src/` (not `src/data`) was matched against the names of the 470 unit, 143
integration and 85 browser test files. A file counts as "no matching test" when no test file name contains its file name
(for `page.tsx` and `route.ts`, its folder name). This is a rough heuristic: a module can be tested through a differently
named test, and a matching name does not prove coverage. No coverage tool was run.

### 6.1 Notable files with no test whose name matches

| Area | Files (lines) | Blocker? |
| --- | --- | --- |
| **Payment webhooks** | `src/app/api/stripe/webhook/route.ts` (53), `src/app/api/revenuecat/webhook/route.ts` (38), `src/server/services/webhook-events.ts` (65), `src/server/services/billing-reconcile.ts` (376), `src/lib/billing/store-purchases.ts` (76). Related tests exist by other names (`billing-integrity`, `store-billing`, `revenuecat`, `stripe-price-guard`, `stripe-live-guard`, `billing-negative-auth`), so coverage may be indirect: unverified. | Depends: verify before live payments |
| **AI safety and injection helpers** | `src/lib/ai/untrusted.ts` (299, the "member text is data" wrapper), `src/lib/safety/danger.ts` (169), `protected-words.ts` (115), `vocabulary.ts` (91) | Depends: likely covered through `*-stored-injection` and safety-screen tests; confirm |
| **Biblical AI support modules** | `src/lib/biblical-ai/topic-index.ts` (617), `retrieval-text.ts` (278), `routing-lexicon.ts` (146), `src/server/bible/verse-index.ts` (494), `original-languages.ts` (253), `candidate-expansion.ts` (268), `biblical-ai-passage-planner.ts` (134), `biblical-ai-plan-loop.ts` (113) | No |
| **Coach data summaries** | `src/server/coach/snapshot.ts` (363), `src/lib/coach/lift-analysis.ts` (468), `program-recommendations.ts` (238), `running-summary.ts` (144), `recovery-summary.ts` (131) | No |
| **AI budget admin** | `src/lib/domain/ai-budget-settings.ts` (282), `ai-cost-report.ts` (118), `src/server/actions/admin-ai-budget.ts` (67). `ai-budget-admin-controls.test.ts` exists in unit and integration, so probably covered | No |
| **Server actions** | `gps-activities.ts` (213), `plan-schedule.ts`, `recovery.ts`, `nutrition-days.ts`, `ui-prefs.ts`, `rest-alerts.ts`, three admin tester actions | No |
| **Components** | 179 of 227 component files have no matching test name, including all 9 `biblical-ai` components (1,561 lines), 26 of 30 `nutrition` (5,640), 17 of 18 `sleep`, 14 of 15 `faith`, 12 of 13 `shell` | No |
| **Native code** | iOS and Android run-journal stores have unit tests (`RunJournalStoreTests.swift`, `RunJournalStoreTest.java`); the plugins themselves (`RunJournalPlugin.swift` 140, `RunJournalPlugin.java` 203) have none, and need a device | Depends on mobile launch |

### 6.2 What CI runs (read now, `.github/workflows/ci.yml`)

`npm run typecheck`, `npm run lint`, `npm run test:unit`, `npm run build`, then an integration job (local Supabase,
`npm run test:integration`), gitleaks and `npm audit --omit=dev --audit-level=high`. **The Playwright suite (`e2e/`,
85 files) is not in CI.** Only two specs run in WebKit inside `ios.yml` (`e2e/opening-gate.spec.ts`,
`e2e/navigation.spec.ts`, on path triggers), and `demo-preview.yml` runs the `E2E_DEMO` specs against a deployed demo
on tag pushes. HANDOFF section 5a item 10: the full browser suite passed on 9 December (180 passed, 125 opt-in skipped)
but had not fully passed between 5 and 9 December, which is what happens when it is not gated.
**Blocker: Yes** (before members). **Effort: M** (job with local Supabase and mocked AI exists as
`scripts/e2e-mocked.sh`; runtime and flakiness unknown).

---

## 7. Performance bottlenecks

| Item | Source | Blocker? | Effort |
| --- | --- | --- | --- |
| **Weekly report job never reaches members past the 500th.** `runWeeklyReportJob(now, maxMembers = 500)` (`src/server/services/weekly-reports.ts` lines 235 to 268) always starts from the first entitlement row ordered by `user_id`, and `checked` is incremented **before** the "report already exists" check. So once more than 500 Pro members exist, every hourly run re-checks the same first 500 and stops; later members never get a report. It also processes members one at a time, each with its own existence query (an N+1) and, when due, an AI call. The route allows 300 s (`src/app/api/reports/weekly/route.ts` `maxDuration = 300`); HANDOFF section 5a item 12 measured about 1.4 s per member with the AI unreachable, so about 200 members fit in one run even before real AI latency. | Read now; HANDOFF 5a item 12 | **Yes** once Pro membership can pass a few hundred (not for a small beta) | M (cursor or queue, bounded concurrency, set-based existence check) |
| **No scheduler is configured in the repository for two scheduled routes.** Session expiry moved into the database (pg_cron, migration 118, 12 December). `/api/reports/weekly` and `/api/maintenance/ai-retention` still need a caller with `CRON_SECRET`; there is no `vercel.json` and only `billing-reconcile.yml` has a GitHub `cron` (for `/api/billing/reconcile`). `docs/production-consolidation/FOUNDER_ACTION_ITEMS.md` item 8 lists cron for `/api/maintenance/*` as a founder task but does not mention `/api/reports/weekly`. | Read now and Doc | Yes (AI-data retention and weekly reports would silently never run) | S |
| **Single Node process throughput** about 36 requests a second locally, flat with concurrency; `/faith` and `/nutrition` slowest (p95 3.7 s at 50 concurrent workers). Database far from saturated. Writes measured locally on 11 December (about 600 a second; p99 finish 84 ms at 10 workers and 452 ms at 50; no errors; `npm run perf:write-load`). AI not load-tested; no staging run yet. | Doc `docs/production-consolidation/PERFORMANCE_REPORT.md` (26 November, local machine) | Depends (staging load test is listed as "before launch") | M |
| **Biblical AI latency**: deep studies 21 to 30 s (Stage E), corrective second request in 31 of 35 deep studies; cold start 1.9 to 2.4 s index build (deliberately not pre-built at server start while the assistant is off for members: it would add that time to every start for no member benefit; when it is switched on, warm the index in `register()` in `src/instrumentation.ts`, gated on the same release flag); no streaming of Biblical answers (quotations are verified after completion). | Doc `PERFORMANCE-PLAN.md`, `ECONOMICS-UPDATE-2026-12-09.md` 1.1, HANDOFF section 9 item 3 | No (accepted) | L for per-paragraph verification + streaming |
| **Coach**: 19 to 21 sequential database waits before the first model request (code count), partly parallelised since (median 90 ms to 66 ms locally); time to first text 9 to 23 s in the pilot (n = 3). | Doc `PERFORMANCE-PLAN.md` | No | done/remaining ranks 3, 6, 8 need live measurement |
| **Other N+1 loops** (read now): per-meal count then delete in `src/server/actions/nutrition.ts` lines 212 to 214; per-row updates in `src/server/services/adaptive-training.ts` lines 307, 332, 374. Small n per member, so low impact. | Read now | No | S |
| **Bundle size.** Measured with `npm run perf:bundle` (each route's entry chunks from `.next/app-build-manifest.json`, gzip level 6, shared chunks counted once per route) on the build of 12 December: 131 routes, median 141 KB. Onboarding was the heaviest at 340 KB because two small helpers pulled the whole program generator into the browser; the program-type settings now live in `src/lib/domain/custom-program-types.ts` and the starter-program helpers in `src/lib/domain/starter-program-basics.ts`, and onboarding is 226 KB. Heaviest now: `/profile/preferences` 312 KB and `/train/build` 260 KB, which build the program preview in the browser (the generator itself, about 120 KB); the nutrition screens 248 to 256 KB; `/coach` 272 KB. This is not Next's own "First Load JS" figure; compare the report with itself over time. | Measured | No | M to move the program preview to the server |
| AI budget lock: 600 to 690 reservations a second locally, about 100 times the need at 10,000 members. | Doc `PERFORMANCE_REPORT.md` O-17 | No | none |

---

## 8. Fragile integrations

| Item | Evidence | Blocker? | Effort |
| --- | --- | --- | --- |
| **Patching React inside `node_modules`.** `scripts/react-hydration-replay-fix.mjs` rewrites Next's bundled React DOM builds on `postinstall`, `predev`, `prebuild` and verifies after `postbuild` (`package.json` scripts), to fix hydration error #418 in Next 15.5. It fails loudly if the code it expects changes. | Read now; Doc `docs/HYDRATION_418.md` | No, but every dependency update must keep it green | S to remove once on Next 16 |
| **Next 15.5 streaming limitation.** No `loading.tsx` and no server `<Suspense>` anywhere, because on 15.5 an in-place refresh of a streamed screen is never applied; enforced by `tests/unit/no-streamed-sections.test.ts`. | Doc `docs/history/IMPLEMENTATION_STATUS-2026-10-21.md` item 2; `docs/premium-ux/DESIGN-SYSTEM.md` | No | Next 16 upgrade: about 0.5 day of changes + 1 day verification, +1 to 3 days for 54 new lint errors (Doc `docs/NEXT16_UPGRADE_EVALUATION.md`, 4 November); also an iOS 16.0 to 16.3 syntax risk named there. **M overall** |
| **Native plugins.** Custom run-journal plugins on both platforms (`ios/App/App/RunJournalPlugin.swift`, `android/.../RunJournalPlugin.java`), background geolocation (`@capacitor-community/background-geolocation` 1.2.26), health (`@capgo/capacitor-health` 8.11.4), RevenueCat 13.7.3, barcode scanner. Several pinned to exact versions. | Read now (`package.json`, file list) | Depends on mobile launch: device testing is outstanding (Doc `docs/production-consolidation/IPHONE_DEVICE_TESTING.md`, `ANDROID_DEVICE_TESTING.md`) | L (device matrix) |
| **Native shell loads the deployed site.** `capacitor.config.ts` requires `CAP_SERVER_URL` and refuses placeholders; it copies the offline Bible into the shell on every sync. A server outage means the app shows `native-shell/error.html`. | Read now | Depends (App Store review of a web-wrapper app is a known risk; not assessed here) | n/a |
| **Preview and devcontainer scripts.** `scripts/preview/` (attach, start, watchdog, front-door, forwarding test) and `.devcontainer/devcontainer.json`, 891 lines in all; Codespaces-specific port forwarding. | Read now; Doc `docs/PREVIEW.md` | No (preview only) | none; do not reuse for production |
| **Supabase via PostgREST only**; service-role client used by jobs and admin. | Doc `PERFORMANCE_REPORT.md` observation 4 | No | n/a |

---

## 9. Where AI-generated code most needs professional review

Ordered by consequence of an error.

| Area | What to look at | Why | Blocker? | Effort (review) |
| --- | --- | --- | --- | --- |
| **AI safety layers** | `src/lib/coach/safety-screen.ts`, `src/lib/safety/*` (1,929 lines), crisis parts of `src/lib/biblical-ai/answer.ts`, `src/lib/coach/crisis-turn.ts`, `calorie-guard.ts`, `src/server/services/safety-model-check.ts`, `src/lib/ai/untrusted.ts`; the legacy Bible path (D-1) | Regex-heavy natural-language rules written and tuned by the same process that wrote the tests; blind recall below target (HANDOFF 5a items 3 to 5). Clinical and crisis reviews are listed as required. | Yes | L (engineering) plus clinical time |
| **Billing and entitlements** | `src/server/services/billing.ts`, `store-billing.ts`, `billing-reconcile.ts`, webhooks, `src/lib/domain/plans.ts` (`bestEntitlement`, legacy Plus), migrations `…000046_billing_integrity.sql`, `…000095/96_billing_reconcile*.sql`, `src/lib/billing/revenuecat.ts` | Money and access; live payments never exercised (HANDOFF: "live payments are off"); sandbox verification steps in `PAYMENT_VERIFICATION.md` | Yes | M |
| **RLS and `security definer` functions** | 101 migrations, 259 policies, 155 `security definer` occurrences; `reserve_ai_usage` redefined 6 times; AI budget functions in `…000081`, `…000108` to `…000112` | One wrong policy or a definer function without a fixed `search_path` exposes member data or bypasses budgets. Tests exist (`rls.test.ts`, `rls-coverage.test.ts`, `rls-policy-initplans.test.ts`) but were written alongside the code. Independent penetration test listed in HANDOFF section 8. | Yes | M to L |
| **AI spend controls** | `withAiRequest` in `ai-coach.ts`, `src/server/services/ai-budget.ts`, `src/lib/domain/ai-economics.ts`, `/admin/ai-budget` | The financial backstop; the default $100 app-wide budget stops AI for everyone at about 52 members at the full allowance (Doc `ECONOMICS-UPDATE-2026-12-09.md` section 7). | Yes (configuration decision before launch) | S review, decision by founder |
| **Native GPS journal** | `RunJournalPlugin.swift/.java`, `src/lib/run/fix-journal.ts`, `src/lib/native/run-journal.ts`, `src/components/run/gps-recorder.tsx`, `src/lib/domain/gps-track.ts` | Background location and data recovery after the OS kills the app; only provable on devices. Also App Store background-location justification. | Depends on mobile launch | M |
| **Scripture verification and repair** | `src/lib/biblical-ai/answer.ts` lines 1850 to 4856 | Hand-written regexes decide whether text is shown as Scripture; a theological reviewer cannot audit regexes, so an engineer must translate them into rules first. | Yes for Biblical AI | L |
| **Evaluation harness** | `scripts/eval/phase5-*.ts`, ledger and stage caps, `phase5-live-eval.yml`, sealed fixtures | Its numbers are the evidence for launch decisions; its complexity (about 21,200 lines) makes errors in grading or parity plausible. A parity test exists (`biblical-ai-eval-parity.test.ts`). | Depends (if evaluation results are used to approve launch) | M |
| **Account deletion and data export** | `src/server/services/account-deletion.ts`, `src/app/api/account/export/route.ts` | Legal obligations (privacy); deletion loops over storage and rate-limit keys. | Yes (legal) | S to M |

---

## 10. Summary table

| # | Item | Section | Blocker? | Effort |
| --- | --- | --- | --- | --- |
| 1 | ~~Legacy Bible helper still reachable without the model safety check~~ done 14 December 2026: retired | 3 D-1 | done | done |
| 2 | Weekly report job stops at the first 500 members; one at a time | 7 | Yes at a few hundred Pro members | M |
| 3 | No scheduler configured for weekly reports and maintenance routes | 7 | Yes | S |
| 4 | Playwright suite not in CI (job added 11 December 2026, not yet run on GitHub) | 6.2 | Yes | M |
| 5 | Professional review of safety, billing, RLS, Scripture verification | 9 | Yes | L to XL in total |
| 6 | Crisis texts in four places | 3 D-5 | Review: Yes | S |
| 7 | `answer.ts` 5,210-line god module | 2 | No (but slows item 5) | L |
| 8 | `withAiRequest` lives in the coach module | 2 | No | M |
| 9 | Migration history: redefined functions; squash before first production migration | 5 | Depends | M |
| 10 | Offline edition duplicates the app | 3 D-4 | No | S to remove |
| 11 | Retired code: form analysis, 2.5D video, legacy Plus, compact prompt, unused exports | 4 | No | S each (Plus: M) |
| 12 | Three data-access styles; many local `Result` types | 5 | No | L / M |
| 13 | Next 16 upgrade removes the React patch and the no-streaming rule | 8 | No | M |
| 14 | Staging load test including writes | 7 | Depends | M |
| 15 | Native device testing of GPS journal and plugins | 8, 9 | Depends on mobile launch | L |

Assumptions behind the efforts: one engineer; tests updated in the same change; no product redesign; review time of
clinicians, theologians, lawyers and penetration testers not included.
