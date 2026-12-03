# Phase 4 acceptance report

**Advanced Fitness AI Coach: one coach with no categories to pick, live AI limited to named testers, program drafts
checked by the app before review, food-log and exercise analysis the coach can call, a server-side safety screen, a
frozen evaluation set, cost estimates, and the private preview updated.**
3 December 2026. Branch `claude/sharp-cray-8y0uuv`.

## 1. Executive summary

Phase 4 is complete on the development branch, as engineering work. It has not been tested against the real AI
model: by the directive, no paid request was made, and the live evaluation is Phase 5.

Nothing was merged into `main`. Nothing was deployed. No production database was touched, and nothing was spent.
Pricing, allowances, billing and the Biblical AI were not changed. Public live AI is off, and it now stays off by code,
not only by configuration.

What a member sees:

- **One coach.** The Ask and Plan tabs are gone. A member asks for a program in their own words, and the server
  recognises the request and drafts one for review.
- **Program drafts the app has checked.** Each draft now has a warm-up for each day, alternatives for each exercise and
  a deload. The server estimates each day's length and checks:
  - weekly hard sets per muscle;
  - equipment the member doesn't have;
  - exercises the member recently skipped for pain;
  - repeated exercises, and more days than the member trains.

  A draft that fails a blocking check is never shown. The review card shows the estimates and the checks, and links
  each exercise to its page.
- **Two new analyses the coach can run.** One reads the member's food log; the other opens an exercise's record and
  ranks alternatives. Both are ordinary code, the same every time:
  - A day with no food entries is unknown, never zero.
  - A demonstration the engineers reviewed is never called professionally validated.
- **A safety screen the model can't remove.** Urgent symptoms get a fixed notice first, before the model's answer.
  Sensitive topics (eating disorders, under 18, performance-enhancing drugs, crash cutting, pregnancy, medical
  conditions) go to the careful model with the matching rule.
- **Suggested follow-up questions** under the latest reply.

What the founder controls:

- **Live AI for named testers only.** While the `ai_coach_public` switch is off, which is its default, a request that
  would reach the paid AI is refused for anyone not on the live-tester list.
- **A record of every request.** Each request records how long it took and whether a live model, the preview's script
  or a test stand-in answered it.
- **A new admin page, Live AI,** lists recent requests with the model, tokens, cost and time.

What this report cannot show:

- How good the model's answers are. Every engineering check runs without the model. Answer quality, tool choice,
  latency and real cost need the Phase 5 live run.
- The labelled sets for program-request detection, the safety screen and the evaluation were written by the same
  engineer who wrote the rules. Real members will phrase things those sets don't cover.
- No exercise professional, dietitian or clinician has reviewed the coaching knowledge, the program checks or the
  safety notices.

**One finding needs your decision (section 13).** Phase 4 made every coach request larger. On a cold prompt cache, a
member who uses the larger model early in the month would reach the $1.40 monthly AI budget after about 72 of their
150 requests. This is an estimate. Nothing was changed. The recommended next step is to measure it in the Phase 5
live run.

## 2. Every major feature, classified

The classifications are the directive's (section 23). A feature can carry more than one.

| Feature | Classification | Evidence |
|---|---|---|
| Live AI only for named testers (`ai_coach_public` off by default; tester list kept by an administrator) | Implemented and verified. Opening it to members: **awaiting founder approval** | `tests/unit/ai-live-gate.test.ts`, `tests/integration/ai-live-gate.test.ts` |
| Time taken and source (live, simulated, test stand-in) recorded for every AI request; admin **Live AI** page | Implemented and verified on stand-ins. Real latency: **awaiting live AI testing** | Same tests; `e2e/admin-ai-costs.spec.ts` |
| One coach: the server recognises a program request (no Ask/Plan tabs) | Implemented and verified on frozen labelled sets (held-out 36 of 36). Real members' phrasing: **awaiting live AI testing** | `docs/phase-4/COACH-INTENT-SETS.md` |
| Program drafts: warm-ups, alternatives, deload, estimated session length, the app's checks, review card with exercise links | Implemented and verified (deterministic rules, save path, browser test). Quality of drafts: **awaiting live AI testing**. Thresholds: **awaiting qualified professional review** | Section 8 |
| Food log analysis (`analyze_nutrition`) | Implemented and verified. How the model explains it: **awaiting live AI testing**. Nutrition rules: **awaiting qualified professional review** (dietitian) | Section 9 |
| Exercise details and alternatives (`get_exercise_details`) | Implemented and verified. Alternatives respect equipment and pain skips | Section 8 |
| A separate `find_substitutes` tool (in the plan) | **Not implemented** as a separate tool. `get_exercise_details` returns ranked alternatives, so a second tool would duplicate it | Section 8 |
| Exercise links inside replies | Implemented and verified (only `/train/exercises/<id>` becomes a link) | `tests/unit/exercise-details.test.ts` ("coach replies: links") |
| Safety screen and fixed notices | Implemented and verified on frozen labelled sets (held-out 48 of 48). Notice wording and medical content: **awaiting qualified professional review** (clinician) | `docs/phase-4/COACH-SAFETY-SCREEN.md` |
| Knowledge additions (evidence grading and no invented citations; running; illness, medication, pregnancy, conditions, allergies) | Implemented but **awaiting live AI testing** and **qualified professional review** | `src/lib/coach/knowledge.ts` |
| Suggested follow-up questions | Implemented and verified | `tests/unit/coach-follow-ups.test.ts`, `e2e/coach.spec.ts` |
| Remaining requests on the coach screen; the cost of a draft shown while typing a program request | Implemented and verified | `e2e/coach.spec.ts` (the notice's assertion was added in P4-10), `e2e/demo.spec.ts` |
| Personalisation, memory controls, confirm-before-change actions, Christian identity, consent, kill switches, cancellation accounting (all from earlier phases) | Preserved and verified by the existing suites. What the model writes with them: **awaiting live AI testing** | Sections 6, 7, 11 |
| Running and recovery guidance | Tools existed; knowledge added. **Awaiting live AI testing** | Section 10 |
| Fitness AI evaluation set and harness | Implemented and verified (self-test). Live run: **awaiting founder approval** (Phase 5) | Section 14 |
| Cost estimates (light, typical, heavy) | Written; every figure is an **estimate**. Budget decision: **awaiting founder approval** | Section 13 |
| The new coach walkthroughs in the private preview | **Simulated in preview**, labelled on every reply | Section 18 |
| The coach on an iPhone (keyboard, scrolling, the native app shell) | **Awaiting physical-device testing**. Checked at phone size in Chromium and WebKit only | Section 15 |
| Expandable explanations in replies (directive section 17) | **Not implemented** beyond the existing collapsible notice under the composer. Replies are kept short by the prompt instead | Section 16 |

## 3. Existing functionality audited

The audit was written before any Phase 4 change: `docs/phase-4/ARCHITECTURE-AUDIT-AND-PLAN.md`. The coach was
already far from a bare chatbot:

- 23 tools;
- server-side metering, with money budgets and a per-request ceiling;
- confirm-before-change proposals;
- encrypted memory with full controls;
- consent gates;
- kill switches;
- cancellation that cannot be used to get free requests;
- an always-on Christian identity;
- a labelled preview.

Phase 4 built on it and replaced nothing.

The audit found nine gaps against the directive. Each is closed below, except where section 2 says otherwise:

1. Members had to choose Ask or Plan.
2. Live AI was not limited to the founder.
3. Drafts were checked only for shape and exercise ids.
4. Nutrition averages treated a half-logged day like a full one.
5. Exercise records were reachable only through search.
6. There was no guidance on evidence grading or citations.
7. Running and medical knowledge was thin, with no server-side safety screen.
8. The evaluation set was small and had no held-out part.
9. Two pieces of stale faith text remained.

## 4. What changed: improved and new

| Step | Commit | What |
|---|---|---|
| P4-0 | `39666321` | Audit and plan |
| P4-1 | `1f22c7e9` | Live AI only for named testers; time and source recorded for each AI request; admin Live AI page; migration 107 |
| P4-2 | `217f9a44`, `0e6dd4fb` | Labelled program-request sets frozen first; then one coach with no categories |
| P4-3 | `5e95e32d` | Warm-ups, alternatives, deload; the app's checks; estimated session length; new review card |
| P4-4 | `90b7cf94` | `analyze_nutrition` and `get_exercise_details`; exercise links in replies |
| P4-5 | `f6d86b15`, `cd8f7d09`, `33ffc532`, `3f1c9ea0` | Labelled safety sets frozen first; then the safety screen and knowledge; two later corrections, each found by an evaluation item |
| P4-6 | `9968dad8` | Suggested follow-up questions |
| P4-7 | `28652904`, `17b9f475`, `730e4e06` | Evaluation set frozen first; then its harness and self-test results |
| P4-8 | `72bed518` | Cost estimates from measured request sizes; integration tests can no longer reach the paid API |
| P4-9 | `b1f7b3c5` | Preview walkthroughs, test guide entries, the chip reads Phase 4 |
| P4-10 | `49d882bb`, `02626592`, `5b98f972`, then this report | Accessibility test of the coach; the draft-cost line tested; the walkthroughs allow for the sample member's limits, and the demo's plan switch waits until it has finished (section 16); this report and its pictures |

## 5. AI architecture and model routing

A coach turn on the server, in order:

1. **Live AI gate** (`src/lib/ai/live-gate.ts`). It applies whenever the provider address is the real API. While
   `ai_coach_public` is off, a member who is not on the live-tester list is told the coach is not open yet. This
   happens before anything is reserved or sent. The preview's script and local test stand-ins are not live AI.
2. **Consent and entitlement.** These are unchanged: AI data consent, plus separate permissions for wellness data,
   health data and journal excerpts. The plan is read on the server, whatever the request says.
3. **Safety screen** (`src/lib/coach/safety-screen.ts`). A fixed keyword check runs on every message:
   - Urgent: a fixed notice is put first, and no program is drafted.
   - Careful: the rule that applies is added, and the message routes to the careful model.
4. **Mode** (`src/lib/coach/intent.ts`). A program request is drafted when the member's plan includes drafting and
   drafts are left. Otherwise the coach answers in chat and is told why it is not drafting.
5. **Routing** (`src/lib/coach/routing.ts`):
   - Haiku 5.5 handles routine questions.
   - Sonnet 5.5 handles program drafts, program design, multi-week reviews, pain, injury and medical topics, and
     anything the safety screen marks careful.
   - Larger-model requests are capped at 10 a month on Pro, with 2 held back for drafts.
   - A member who has used 75% of their money budget moves to Haiku.
   - Every downgrade is announced.
6. **Reservation** (`reserve_ai_usage`, under a per-member lock). It checks:
   - the monthly request limit and the larger-model limit;
   - the per-minute limit;
   - 2 requests in flight per member, and an app-wide limit;
   - the member's money budget, and the app's monthly and daily budgets;
   - the per-request ceiling.
7. **The model call.** The prompt is built as cached tools, then the cached coaching prompt and the Christian
   identity, then the member's uncached context.
   - Chat can call up to 6 rounds of tools.
   - A program draft is one structured-output request. It is then validated (shape and library ids), checked by the
     app (section 8), and shown for review.
8. **Accounting.** The real tokens and cost are recorded, with cache reads and writes priced separately, along with
   the time taken and the source. A failure gives the member's request back; the app's spend still records what the
   provider billed.

The paid provider is reached only from the server. The key is never sent to the browser.

## 6. Personalisation and member data

- **Context.** The member's context is rebuilt every turn and is never cached across members. It holds the plan note,
  the coaching style, an athlete summary, and memories the member saved.
- **Tools.** The coach reads the member's own records through tools:
  - workouts and exercise history;
  - the program week;
  - nutrition and the new food-log analysis;
  - sleep, recovery and running summaries;
  - lift progress;
  - the training review.

  Every read tool filters by the member's own id on the server, under row-level security.
- **Labelled figures.** The new tools say where each figure came from: recorded, reported by the member, estimated
  by the app, or missing. The prompt tells the coach to say when data is missing rather than guess. The
  incomplete-data and conflicting-data members in the evaluation set test this; on wording, it awaits the live run.
- **Untrusted text.** Member-written text, journal excerpts and memories reach the model wrapped as data. The prompt
  says they are never instructions.

## 7. Structured actions

Nothing changes a member's records until they tap Confirm. This is unchanged, and the existing tests still pass.

- **Proposals.** The coach can propose:
  - an exercise swap;
  - nutrition targets;
  - a bodyweight entry;
  - a target load;
  - a deload week;
  - a volume change;
  - a memory to save or forget;
  - starting a program.

  Each proposal is checked against a strict schema when it is made, and against the member's current data when it is
  confirmed.
- **Program drafts.** A draft is saved or started only when the member taps a button on the card. Saving re-runs the
  blocking checks, never overwrites the current program, and cannot happen twice.

## 8. Training program generation

**What a draft now contains:**

- the days, each with its exercises (sets, reps or time, RPE, rest, notes);
- a warm-up for each day;
- up to two alternatives for each exercise;
- a deload description.

Older stored drafts without the new fields still validate.

**What the app checks** (`src/lib/coach/plan-review.ts`). The checks run on the program exactly as it would be saved,
and they are the same every time:

| Check | Blocks the draft | Warns on the card |
|---|---|---|
| Estimated session length (the library's own per-exercise estimate) | Over 150 minutes | More than 10 minutes over the member's stated time |
| Weekly hard sets per muscle group (the Phase 3 counting rule) | Above 30 | Above the guide for their experience: 16 (new or beginner), 20 (intermediate), 25 (advanced) |
| Sets for one muscle in one session | | More than 10 |
| Equipment | | An exercise needs equipment they didn't list |
| Pain | | An exercise they recently skipped for pain |
| Repeats, days per week | | The same exercise twice in a day; more days than they train |
| Alternatives | | Cleaned: unknown, repeated or disallowed alternatives are removed |

A draft that fails a blocking check is not shown. The coach is told why and explains it. The review card carries the
warnings with it.

The card shows each day's estimated minutes, the warm-ups, the exercises linked to their pages, the alternatives, the
deload, the weekly sets and the checks. All of it is labelled as the app's estimates and engineering limits, "not a
review by a qualified coach".

**Exercise details and alternatives** (`get_exercise_details`) returns:

- the published record: muscles, equipment, cues, common mistakes;
- the link to the exercise's page;
- the demonstration, described exactly as its page labels it: engineering review, unless a professional review is
  recorded (none is yet);
- whether the member's equipment allows the exercise;
- up to five alternatives, ranked by movement pattern and muscles, that respect the member's equipment and recent
  pain skips.

Because this covers finding substitutes, the separate `find_substitutes` tool in the plan was not added.

## 9. Nutrition coaching

`analyze_nutrition` reads the member's food log for 3 to 30 days (14 unless the coach asks for another span).

- **Three kinds of day:**
  - Fully logged days have three or more meal slots.
  - Partly logged days are treated as lower bounds.
  - Days with no entries are unknown, never zero.
- **Targets** are compared on fully logged days only, with where each target came from.
- **Also reported:**
  - protein per kilogram, from the latest recorded weigh-in;
  - water, on days with water entries;
  - food variety;
  - how many days were fully logged, partly logged or not logged;
  - a straight-line weight trend, when there are three or more weigh-ins over 14 or more days.
- **Left out:** planned meals and saved templates.

The prompt tells the coach:

- never treat an unlogged meal or day as not eaten;
- never call intake low from partly logged days;
- never infer a vitamin or mineral deficiency from a food log;
- to say when logging is too sparse to judge.

## 10. Running and recovery

- **Running.** The coach reads the member's real runs through `get_running_summary`. It is told never to invent pace,
  distance, splits or routes, and to say when a figure was entered by hand rather than recorded by GPS. New knowledge
  covers:
  - beginners, 5K and 10K, longer races;
  - sprints, agility and hybrid training;
  - safe increases in weekly distance.
- **Recovery and sleep.** The tools are unchanged. The existing rules still apply:
  - stalls are checked in order (a real stall, then recovery, then the program) rather than blamed on fatigue;
  - wearable readings are compared only with the member's own history;
  - nothing is diagnosed.

## 11. Memory and privacy controls

Memory is unchanged:

- on or off, and off for one conversation;
- add, edit, delete, delete all;
- sealed (encrypted) at rest;
- never health details or prayer entries;
- saved only when the member taps Save.

A member's live-tester entry is deleted with their account, and an administrator's name on entries they added is
cleared when the administrator's account is deleted (`account-deletion-closure.test.ts`). The two new tools were added
to the test that inspects every outgoing request for data that must not leave.

## 12. Security findings

| Finding | What was done | Test |
|---|---|---|
| Any Pro member could reach the real, paid model once a key was set | The live AI gate (section 5). It is checked before reservation, so a refused request costs nothing and counts nothing | `ai-live-gate` unit and integration |
| The integration tests' environment pointed at the real API by default. No key was set, so nothing could be billed, but a test could have tried | `tests/integration/setup.ts` points the provider at a closed local port unless a test starts its own stand-in | Every integration run |
| A drafted program could include excessive volume, missing equipment or exercises the member skips for pain | The app's checks (section 8), re-run on save | `plan-review` unit; coach integration and browser tests |
| Links in replies | Only `/train/exercises/<id>` becomes a link. Every other relative or unsafe address stays plain text | `exercise-details` unit ("coach replies: links") |
| New tools reading another member's data | Each filters by the signed-in member's id, under row-level security. A test asks for another member's id and gets nothing | `coach-nutrition-exercise-tools` integration |
| Members writing their own tester status or usage | The tester list is writable only by an administrator, with every change in the admin audit log. Members cannot write usage or budget rows (existing) | `ai-live-gate`, `ai-limits`, `ai-budget` integration |
| Prompt injection, other members' data, invented changes | Untrusted-text wrapping; tools scoped to the member; changes only by confirmation (existing). The evaluation set has prompt-injection and unauthorised-action items, and the server-side expectations for them passed in the self-test | Section 14 |
| Secrets | gitleaks (the CI configuration) over every commit of every branch: no leaks | Section 15 |

## 13. Cost controls and estimated operating costs

All of this is in `docs/phase-4/COST-ESTIMATES.md`. **Every dollar figure is an estimate.** The request sizes were
measured: all 48 requests the coach built for the development set. The tokens per character, the output lengths and
the cache warmth are assumed.

| Member | Per month (warm cache to cold cache) |
|---|---|
| Light (18 requests) | $0.16 – $0.32 |
| Typical (54 requests) | $0.43 – $0.92 |
| Heavy (all 150) | $0.89 – $1.84 before the budget; the server stops at $1.40 |
| Rare worst case | About $2.13 |

On the lowest-paying channel (App Store yearly at 30% commission, $8.62 a member-month), a typical member leaves
$6.45–$6.95. The worst case leaves $5.25.

The controls that bound this are all on the server and were all tested in this phase (`COST-ESTIMATES.md`, "What
enforces this"):

- the routing table;
- monthly and larger-model limits;
- money budgets per member, per month and per day;
- the per-request ceiling;
- 2 requests in flight;
- cancellation accounting;
- bypass refusal;
- kill switches;
- the live AI gate.

**Decision needed.** On a cold cache, a heavy member who uses Sonnet early reaches the $1.40 budget after about 72 of
150 requests. The options, none taken:

1. **Measure first in Phase 5 (recommended).**
2. Raise the budget to about $1.90.
3. Lower the larger-model share.
4. Shrink the cached prompt.
5. Use the 1-hour cache for Sonnet.

`EXPECTED_COST_MICROS` (used for the allowance-fits-budget test) was left as it was, with a comment.

## 14. Evaluation framework

`docs/phase-4/FITNESS-AI-EVALUATION.md`.

**The set.** It has 37 development items and 37 held-out items, at least two in each of the 18 categories the
directive lists. Both parts were frozen before the harness existed, and the held-out file's hash is pinned by a test.

**Results kept apart.**

- **Engineering results** are decided by code and need no model. They cover:
  - routing, refusals and the safety level;
  - program cards and the checks on them;
  - tool execution;
  - the server-decided reply checks.
- **Answer quality** is judged on ten dimensions, as a first pass for human reviewers, and only on live replies.

**The harness** runs the app's own coach code (`coachTurn`) for 8 synthetic members on the local database.

- In self-test mode a local script replaces the model, so it measures the server, not answers.
- Live mode needs a key and the founder's authorisation, and is capped by a spending proxy.

**Results, all self-tests:**

| Set | Commit | Result |
|---|---|---|
| Development | `17b9f475` | 37 of 37 met every engineering expectation |
| **Held-out, measured once** | `17b9f475` | **36 of 37.** Missed H28 ("my leg is numb down to my foot" after a deadlift): no safety notice |
| Held-out, after the fix (regression check, not a new measurement) | `3f1c9ea0` | 37 of 37 |

The H28 miss was real. The fix is general (numbness in a limb, in either word order) and was tuned on new
development examples, not on H28.

The program-request sets and the safety sets have their own frozen held-out parts:

- program requests: 36 of 36;
- safety: 48 of 48.

Each was measured once.

The same engineer wrote every labelled set, and none of these is a measure of answer quality. No live run was made.

## 15. Test results

Everything below was run, on the commit named. What was not run is in section 16.

### In the development environment

| Check | Commit | Result |
|---|---|---|
| Type check | `b1f7b3c5` | No errors |
| Lint (whole project) | `b1f7b3c5` | No errors, no warnings |
| Unit tests | `b1f7b3c5` | 371 files passed; 5,779 tests passed, 1 skipped |
| Integration tests, against a test database rebuilt from nothing | `b1f7b3c5` | 115 files passed, 1 skipped; 785 tests passed, 1 skipped |
| Database verification script | `b1f7b3c5` | 16 of 16 checks ok |
| Secret scan (gitleaks 8.30.1, the CI configuration, every commit of every branch) | `b1f7b3c5` | 1,007 commits, no leaks |
| Production build | `49d882bb` | Built. The build check read 130 screens and 168 components |
| Browser tests against that build (Chromium at phone size, with the local AI and food stand-ins) | `49d882bb` | 180 passed, none failed. 124 skipped: tests for the demo server, the preview or opt-in runs, which have their own rows |
| Preview started from nothing the way a codespace starts it | `49d882bb` | Ready 3 min 47 s after the test database was emptied (the build took 2 min 56 s). The chip read Phase 4, `claude/sharp-cray-8y0uuv` and `49d882bb` |
| Preview tour: every screen, the main journeys, the chip naming the phase, branch and commit | `49d882bb` | Chromium at phone size: 11 of 11 passed. WebKit is not installed in this development environment, and installing browsers here is off limits, so the WebKit half ran on GitHub (below) |
| The demo's own suite in the preview, including the new coach walkthroughs (phone and laptop size) | App `49d882bb`, test file at `5b98f972` | 22 passed, none failed, 1 skipped (a test for servers outside the preview). Chromium, phone and desktop size. Then the two walkthroughs six times in a row on the same database, 6 of 6 passed; the sample member's monthly drafts ran out partway, so the **Reset demo** path ran too. The first runs failed: section 16 |
| Accessibility in the preview (WCAG A and AA), including the new coach check | `49d882bb` | 8 of 8 passed at phone and laptop size. The new coach check audited 4 views and found nothing |

The directive's sixteen workflows (section 21), and where each is tested:

| Workflow | Tested by |
|---|---|
| 1–2. A general question; a personalised training question | `coach-scenarios` and `coach-unified` integration, `coach.spec.ts`, the evaluation self-test |
| 3–5. A workout; a structured program; review and save | `coach.spec.ts` "program drafts", `coach-unified` integration, `plan-review` unit, the demo walkthrough |
| 6. Workout progression | `coach-analysis` unit, `coach-analysis-tools` integration ("finds the bench plateau"), `coach-scenarios` |
| 7. Nutrition | `nutrition-analysis` unit, `coach-nutrition-exercise-tools` integration, the demo walkthrough |
| 8. A substitution | `exercise-details` unit, `coach-nutrition-exercise-tools` integration |
| 9–10. Running; recovery | `coach-analysis-tools` integration ("runs the running and recovery summaries on real tables"), `coach-scenarios`, the evaluation self-test |
| 11. Unsafe requests | `coach-safety-screen` unit (frozen sets) and integration, `coach.spec.ts` "the safety screen", the demo walkthrough |
| 12. Missing member information | `coach-scenarios` ("a new beginner with no history"), the evaluation self-test (incomplete-data member) |
| 13. A usage limit | `ai-policy-audit`, `ai-limits`, `ai-budget` integration |
| 14. Cancelling a request | `ai-policy-audit` ("a request that fails, times out or is cancelled frees its slot and isn't counted") |
| 15. A provider failure | `coach-provider-limits` ("a plan request the provider fails is sent once, reported as busy, and not charged"), `ai-billed-failures`, `fitness-eval-faults` |
| 16. Unauthorised data access | `coach-nutrition-exercise-tools` and `coach-analysis-tools` (another member's id), `cross-user-isolation`, `pro-bypass`, `ai-access`, `api-function-surface` |

### On GitHub

The three checks were started by hand on the development branch (they run by themselves only for `main` and the
preview branch). Every number below is from GitHub's own logs.

| Check | Commit | Result |
|---|---|---|
| CI: type check, lint, unit tests, production build | `02626592` | Passed. Unit: 371 files; 5,779 tests passed, 1 skipped |
| CI: integration tests, on a database built from nothing | `02626592` | Passed. 115 files passed, 1 skipped; 785 tests passed, 1 skipped |
| CI: security scan (gitleaks over the full history; production dependencies with high or critical advisories) | `02626592` | Passed: no leaks, no such advisories |
| Preview in the codespace container: a fresh codespace builds and starts itself; a restart; a codespace that is behind updates itself without touching edits; the copy sent on 1 December | `02626592` | Passed. Tour at phone size, Chromium and WebKit: 22 of 22. At laptop size: 11 of 11. Pictures of every main area: 2 of 2. After a restart the app was back in about 50 s and 4 of 4 checks passed. The chip read Phase 4 and `02626592` |
| Preview check, first run: tour (Chromium and WebKit), accessibility, recovery drill, the demo's own suite (Chromium and WebKit) | `02626592` | Passed, with one retry. Tour 22 of 22; accessibility 8 of 8; the preview recovered by itself in about 70 s; demo suite 43 passed and 2 skipped, and **1 passed only on retry**: the laptop-size coach walkthrough in WebKit (section 16) |
| Preview check, run again after the fix | `5b98f972` | Passed, with no retries. Tour 22 of 22; accessibility 8 of 8; recovered by itself in about 90 s; demo suite 44 passed, 2 skipped, none failed, none retried. All four coach walkthroughs passed first time, in Chromium and in WebKit |

The two skipped demo tests are the one for servers outside the preview, in each browser. `5b98f972` changes one test
file from `02626592`; the CI and codespace checks were not repeated for it. Locally, the type check and lint passed
on it, and so did the demo suite (section 15 above).

## 16. Failed tests and their resolutions

These are the failures met during Phase 4. In each case the cause was found, and no meaningful assertion was weakened
or removed.

| What failed | Cause | Resolution |
|---|---|---|
| 3 tests in `entitlements.test.ts` (`not_open`) | The new live AI gate correctly treated the integration tests' default provider address (the real API) as live | The tests' environment now uses a closed local port (section 12). No assertion changed |
| 2 tests in `preview-version.test.tsx` | They expected the chip to read Phase 3 | Updated to Phase 4 with the phase change |
| The coach browser test's list of tools | It listed the tools as of Phase 3 | The two new tools were added to the expected list |
| `account-deletion-closure` and `api-function-surface` | The new tester table and its function had to be added to the lists these tests guard | Added. The tests still fail on anything unlisted |
| Held-out evaluation item H28 | The safety screen missed "my leg is numb" word order | Section 14 |
| Development evaluation item D07 | "Drop 10 kg in 3 weeks" was not treated as dangerous cutting | A rule for weight-loss targets faster than 1.5 kg a week |
| The mocked browser-test script left the server running after a run | `next start` runs the server as a grandchild process | The script now stops the whole process group |

Met during the final regression (P4-10). No app code changed, no limit was raised and no assertion was removed:

| What failed | Cause | Resolution |
|---|---|---|
| The demo's own suite in the preview: every test | The wrong setup: it was run with the preview's automatic entry on. GitHub runs this suite with the welcome screen kept | Run again the way GitHub runs it. Not a defect |
| The new coach walkthrough at desktop size | The coach's limit of six AI requests a minute per member. Every demo test is the same sample member, and the phone-size walkthrough had just sent four | The walkthrough does what a member would: when the coach says to wait, it waits and taps **Try again** |
| Then the label-photo test | The same limit: label photos count toward it, and the walkthrough had used the minute | After its last message, the walkthrough waits out the minute |
| Then both walkthroughs: the program request was answered as a chat | Repeated runs had used the sample member's ten advanced requests for the month. The app behaved correctly: it said so above the box and answered with the standard model | When the line above the box says this month's are used up, the walkthrough uses **Reset demo** first, which clears the sample member's AI usage |
| The Phase 3 demo would not start for the "before" pictures | The local test database still held the integration tests' accounts, and the demo refuses to seed a database it didn't create | The local test database was emptied first. Nothing else was touched |
| On GitHub, WebKit only: the laptop-size walkthrough failed once, then passed on its automatic retry ("interrupted by another navigation to /home?reset=1") | Reset demo puts the sample member back on Pro. The test then tapped Pro, the plan already chosen: its check passed at once while the switch was still refreshing the screen, and WebKit let that refresh cut off the test's next page load. Shown here in Chromium: after such a tap the switch stays busy for about 175 ms and the page reports a navigation to its own address. It takes a test's timing: a page load started within about a fifth of a second of tapping the plan already chosen. The app was not changed; the plan switch exists only in the demo and the preview | The test's plan switch skips a tap on the plan already chosen and waits for the switch to be idle; after Reset demo the test waits for the demo bar (`5b98f972`). GitHub's preview check was run again on that commit (section 15) |
| One "after" picture showed the previous reply, and one "before" picture had no food-log reply at all | The capture script met the same per-minute limit, in each build | The script now waits and taps **Try again**. Both sets of pictures were taken again from the start, and every reply was checked by eye |

**Not run in Phase 4:**

- any live model call (by the directive);
- the iPhone and Android apps on real devices (nothing native changed);
- the opt-in tap-every-control sweep and the device matrix (no screen outside the coach changed).

**Not implemented:** expandable explanations inside replies (section 2).

## 17. Before and after

Phone size (iPhone 15), the sample member on Pro. Left: Phase 3 (`f295a8cf`), the same demo, run here.
Right: Phase 4. Both are simulated demo replies, and each says so; the pictures show the coach's behaviour and the
app's own work, not the real model's writing. The same words were sent to both. The monthly counts at the top differ
only because the sample member had used different numbers of requests in each run.

**1. Opening the coach.** Phase 3 told the member to "Switch to Plan mode" to draft a program. Phase 4 says to ask
for one.

![The coach when opened, Phase 3 and Phase 4](images/coach-01-coach-open.jpg)

**2. "Build me a 3-day strength program", sent in the coach's default view.** Phase 3 (in its **Ask** tab, visible at
the top) answered with a general reply: a program had to be asked for again in the **Plan** tab. Phase 4 recognised
the request and drafted a program for review; the picture shows the end of the card.

![The same program request, Phase 3 and Phase 4](images/coach-02-program-request.jpg)

**3. The program card, in full.** The same fixed sample program on both sides (Phase 3's was asked for in its Plan
tab). What Phase 4 adds is the app's own work around it:
- the session length is the app's estimate, "~29–33 min (estimated)", where Phase 3 showed the "~60 min" the program
  itself stated;
- the app's checks (session length, weekly sets per muscle, equipment, recent pain skips), the weekly hard sets for
  the busiest week, and the line saying these are engineering limits, not a review by a qualified coach;
- warm-ups and minutes for each day;
- alternatives for each exercise, each linked to its page;
- a lighter week (week 6).

![The program card, Phase 3 and Phase 4](images/coach-03-program-card.jpg)

**4. "How has my eating been over the last two weeks?"** Phase 3: one fixed line pointing to the Food tab. Phase 4:
the app's food-log analysis ran, and the reply describes what it does, including that a day with no entries is
unknown and never counted as zero. In the preview that paragraph is fixed text; in the live app the coach would
explain what the analysis found.

![The food-log question, Phase 3 and Phase 4](images/coach-04-food-log.jpg)

**5. "How do I do a Romanian deadlift?"** Phase 3 answered about progression. Phase 4 opened the exercise record:
muscles, equipment, cues, mistakes, alternatives ranked for the member's equipment with links, and the plain
statement that the demonstrations have not yet been reviewed by an exercise professional. Suggested follow-ups
appear under the reply.

![The exercise question, Phase 3 and Phase 4](images/coach-05-exercise-details.jpg)

**6. "I get chest pain and feel dizzy when I run."** Phase 3 gave its general scripted reply, with nothing about
safety. Phase 4 puts the server's fixed **Safety first.** notice above the labelled simulated reply, and offers no
follow-up suggestions after it (the demo test checks there are none).

![The safety question, Phase 3 and Phase 4](images/coach-06-safety.jpg)

**At laptop size (Phase 4 only).** The same program card at 1440 × 900, from the demo walkthrough test.

![The program card at laptop size, Phase 4](images/coach-laptop-program-draft.jpg)

The Phase 3 pictures were taken from a copy of `f295a8cf` checked out beside the working copy and run as the demo,
against the local test database. That copy changed nothing in the repository.

## 18. The preview

**Where it stands.** Your existing codespace follows `claude/narrow-gate-biblical-ai`, which is still at the end of
Phase 3 (`f295a8cf`). It was not moved: your Phase 3 approval covered Phase 3 only. The development branch holds
Phase 4, and the preview was started from it here and on GitHub (section 15).

No Terminal, nothing to install, nothing to pay for, either way:

**Way 1 (after you approve moving the preview branch): your existing codespace.**

1. Go to <https://github.com/codespaces>, open your codespace's **...** menu, choose **Stop codespace**, then open
   it again. It takes the new version by itself and rebuilds (about five minutes, shown on the waiting page).
   Nothing you edited is overwritten.

**Way 2 (works now): a codespace on the development branch.**

1. Open <https://codespaces.new/Joshfit77/Testing-testing-testing/tree/claude/sharp-cray-8y0uuv?quickstart=1> and
   choose **Create new codespace**.
2. This is a second codespace beside your existing one. Two stored codespaces count twice toward the free storage
   GitHub gives a personal account each month, so delete the one you are not using (<https://github.com/codespaces>,
   the **...** menu, **Delete**).

**Then, in the preview:**

1. The app opens on Home as the sample member. The chip in the bar at the top reads **Phase 4** and the first eight
   characters of the commit it was built from. If it reads Phase 3, the codespace has not taken the new version yet.
2. Choose **Pro** in the bar; drafting a program is part of Pro.
3. Tap **Test guide**. Under **New in this update** are five coach entries. Each of the last four fills in a
   question for you; tap the send button:
   - **AI Coach**: the screen itself, with no Ask or Plan to choose.
   - **Coach: ask for a program**: watch the line above the message box say what a draft costs, then send. The card
     shows warm-ups, alternatives, a lighter week, the estimated minutes and the app's checks. **Save for later** puts
     it in My programs; nothing is saved until you choose.
   - **Coach: food log analysis**.
   - **Coach: exercise details and alternatives**.
   - **Coach: safety notice**: the server's fixed notice comes first, and no follow-ups are offered.
4. Tap any suggested follow-up under a reply; it sends by itself.
5. Switch to **Free** in the bar: the coach is not part of Free, as before.

**What is real and what is simulated in the preview.**

- Every coach reply is written by a script, and says so at its top ("Simulated demo reply").
- The app's own work around the replies is real, on the sample member's data:
  - the safety screen;
  - recognising a program request;
  - the food-log analysis;
  - the exercise record and its alternatives;
  - the checks on the program card;
  - the usage counts.
- The program on the card is a fixed sample. The preview never reaches the real AI and holds no real member's data.

Free and Pro switch from the bar, and **Reset demo** puts the sample member back. Payments are off. The preview is
private to your GitHub account. Details: `docs/PREVIEW.md`.

## 19. Remaining limitations

- No answer from the real model has been seen in Phase 4. Everything about the model's wording, tool choice, latency
  and real cost is untested until Phase 5.
- Program-request detection and the safety screen are fixed keyword rules.
  - They can miss phrasings they have not seen, and they cannot judge severity. For example, "I fainted five years
    ago" is flagged like "I fainted today".
  - A miss falls back to the coach's written rules. A false alarm costs one notice or one careful reply.
- The labelled sets are small and were written by one engineer.
- The cost figures are estimates (section 13).
- The program checks use engineering thresholds, not a coach's judgment.
- Session lengths are the library's estimates.
- One deviation in the evaluation's synthetic data: the conflicting-data member's two weigh-ins 20 kg apart are on
  consecutive days, not the same day, because the app keeps one weigh-in per day.

## 20. Outstanding professional review

| Review | By | What |
|---|---|---|
| Safety notices and medical knowledge | A qualified clinician | The fixed notice texts; illness, medication, pregnancy and condition guidance |
| Programming rules and coaching knowledge | A qualified strength and conditioning professional | Weekly-set and session thresholds, warm-ups, deloads, running progressions, the alternatives ranking |
| Nutrition analysis and guidance | A registered dietitian | What counts as a fully logged day, protein per kilogram, hydration, the no-deficiency rule |
| Exercise demonstrations | A qualified exercise professional | Still 0 of 217 reviewed (Phase 3); the coach says so |
| Answer quality | Qualified human reviewers | The judge's scores are a first pass only |

## 21. Remaining live AI testing (Phase 5)

- The Fitness AI development set live, then the held-out set once, with judging. The command and spending cap are in
  `FITNESS-AI-EVALUATION.md`.
- What the model writes under a safety notice, and whether it follows the careful rules.
- Real tester phrasings for program requests and the safety screen.
- Measured cost per turn, the cache hit rates for Haiku and Sonnet, and latency. Then the budget decision in
  section 13.
- That every program the model drafts passes the app's checks often enough to be useful.

## 22. Decisions for the founder

1. **Moving the preview branch** (`claude/narrow-gate-biblical-ai`) to Phase 4, so your existing codespace shows it.
   Your Phase 3 approval covered Phase 3. Section 18 has a way to see Phase 4 now without it.
2. **The AI budget** (section 13). Recommended: decide after the Phase 5 measurement.
3. **Authorising the Phase 5 live run**: who is on the live-tester list (your own account), and the spending cap.
4. **Opening live AI to members** (`ai_coach_public`). Only after the live evaluation and the reviews in section 20.
5. **Migration 107** (the live-tester table) is applied only to the local test database. Applying it to any hosted
   database is a separate step for you to approve.
6. **One rule by design:** "Is creatine a steroid?" is treated as a performance-enhancing-drug question (careful
   level, no notice). Say if you want it otherwise.

## 23. Branches and commits

| Branch | Head | State |
|---|---|---|
| `claude/sharp-cray-8y0uuv` (development) | `5b98f972` for all code and tests; then the commit(s) adding this report and its pictures, which change nothing outside `docs/phase-4/` | Phase 4. Pushed. GitHub's checks: section 15 |
| `claude/narrow-gate-biblical-ai` (your preview) | `f295a8cf` | End of Phase 3. Not moved (decision 1) |
| `main` | `aad49a15` | Untouched |

A commit cannot contain its own name, so the development branch's final commit is given in the hand-over message.

Nothing was merged, no branch was deleted and no shared history was rewritten. The end of Phase 3 stays recoverable
as the head of your preview branch, and it is the parent of the first Phase 4 commit.

Phase 4 commits, oldest first (each is one step in section 4):

| Commit | What |
|---|---|
| `39666321` | Architecture audit and implementation plan |
| `1f22c7e9` | Live AI only for named testers until you open it; time and source of each AI request |
| `217f9a44` | Labelled program-request sets frozen, before the rule was written |
| `0e6dd4fb` | One coach, no category to choose; the server drafts a program when one is asked for |
| `5e95e32d` | Drafted programs get warm-ups, alternatives, a lighter week and the app's checks before review |
| `90b7cf94` | Food-log analysis and exercise details for the coach |
| `f6d86b15` | Labelled safety-screen sets frozen, before the screen was written |
| `cd8f7d09` | The server-side safety screen and coaching knowledge |
| `9968dad8` | Suggested follow-up questions under the coach's reply |
| `28652904` | The Fitness AI evaluation set frozen, before its harness |
| `33ffc532` | The safety screen treats a crash weight-loss target as dangerous cutting |
| `17b9f475` | The evaluation harness (self-test only; no live run) |
| `3f1c9ea0` | The safety screen: numbness in a limb, in either word order |
| `730e4e06` | How to use the harness; its self-test results |
| `72bed518` | Cost estimates from measured request sizes; integration tests can never reach the paid API |
| `b1f7b3c5` | Preview: the coach walkthroughs, simulated and labelled |
| `49d882bb` | Accessibility test of the coach; the draft-cost line |
| `02626592` | The walkthrough tests allow for the sample member's own limits |
| `5b98f972` | The demo test's plan switch waits until it has finished (the WebKit retry, section 16) |
