# Testing and evaluation (10 December 2026)

This page covers what is tested, how, with what result, and what has never been tested. Each result names the run
that produced it. Nothing here is estimated, apart from where it says so.

## 1. Automated test suites

All of these ran on 10 December 2026 on the tree that is now `main` (`d22dd87e`, identical to `2fa01260`), in a fresh
checkout. The local Supabase stack ran in Docker, and the AI provider keys were removed from the environment.

| Suite | Command | Files | Result | What it covers |
|---|---|---|---|---|
| Type check | `npx tsc --noEmit` | — | pass | the whole TypeScript project |
| Lint | `npx eslint .` | — | 0 errors, 0 warnings | |
| Unit | `env -u ANTHROPIC_API_KEY -u AI_EVAL_ANTHROPIC_API_KEY npx vitest run --project unit` | 469 | **8,891 passed, 1 skipped** | domain logic, components (jsdom), prompt building, Scripture verification, graders, workflow guards |
| Integration | `TEST_DB_URL=postgresql://postgres:postgres@127.0.0.1:<db port>/postgres REQUIRE_TEST_STACK=1 npx vitest run --project integration` | 140 | **928 passed, 1 skipped** | server actions and services against a real local Postgres with RLS: isolation between members, billing writes, AI reservations and budgets, stored-record injection with a stand-in model |
| Production build | `npm run build` | — | pass | |
| Browser (mocked) | `bash scripts/e2e-mocked.sh` | 85 specs, 306 tests | **see §1a** | real browser at phone and desktop sizes against the production build, the local stack and local stand-ins for the AI provider and Open Food Facts |
| Secret scan | `gitleaks` over the merged range and the full history | — | clean | |

Without `TEST_DB_URL` the integration suite **skips its database tests quietly**. Always set `REQUIRE_TEST_STACK=1`.
The local database port is 54322 by default (`supabase/config.toml`); this container used 55322.

### 1a. Browser suite, 10 December

The first run failed every test on sign-up. The cause was the environment, not the app: the Docker daemon running the
local stack had stopped between runs. The stack was restarted and the suite run again in full.
**Result (full suite, 306 tests, 18.6 minutes): 180 passed, 125 skipped, 1 failed.**

| Outcome | Tests | Classification |
|---|---|---|
| Passed | 180 | — |
| Failed | 1: `e2e/gps-run.spec.ts:174` "a brief loss of signal shows a warning that clears when fixes come back" | **Flaky test (timing race in the test), not an app defect.** Fixed in the test; see below and KI-28. |
| Skipped | 125 | Opt-in or not-applicable conditions written into the specs; see the table below. None hides a failure. |

The previous recorded run (9 December, `docs/phase-5/HANDOFF-2026-12-12.md` §5a) had the same counts with 0 failed.

**The GPS failure.** Re-run on its own it failed intermittently: 1 of 3 times in an isolated re-run, 1 of 3 in a run of
the whole GPS file, 0 of 3 when run alone with nothing else. An instrumented copy of the test (not committed) recorded
the order of events in the page. The test simulated the signal loss by sending a "position unavailable" error 50 ms
after the recorder started watching. When the browser's first real position arrived first (about 30 ms on an idle
machine), the warning appeared and stayed: pass. When the machine was busy and the first position arrived after the
error (the captured failure: error at 67 ms, position at 110 ms), the recorder cleared the warning, as it is designed
to do when a good position arrives (`src/components/run/gps-recorder.tsx`, `setError(null)` in the `fix` handler).
The warning was then never on screen, and the assertion timed out. The recorder is correct in both orders. The test
now sends the error straight after the first real position instead of on a timer. Its assertions are unchanged: the
warning must appear, and must clear once positions resume.

**Could a real runner miss the warning? No; this was strictly a test synchronisation problem.** The recorder has two
separate signals, and neither depends on the test's timing:

1. *The location warning* ("Your location isn't available right now…") appears when the phone or browser reports a
   location error, and clears on the next good position. In a real loss no positions arrive, so it stays for the
   whole loss; the browser also repeats a timeout error every 30 s (`src/lib/native/location.ts`, `timeout: 30_000`).
   It is on screen only briefly when the loss itself was brief: one error, then a good position about a second later.
   That is the intended behaviour, not a defect.
2. *The "GPS signal lost" notice* appears after 15 s with no position, whether or not an error was reported
   (`src/lib/domain/gps-track.ts`, `SIGNAL_LOST_MS = 15_000`). This covers phones, iOS especially, that simply stop
   sending positions. It stays until positions return. Covered by `tests/unit/gps-recorder-premium.test.tsx`.

The failure happened only when the test's simulated error reached the page *before* the browser's first position, an
order the test never meant to model ("lost the signal before having one"). In that order the next position rightly
cleared the warning within milliseconds.

**Exact change (`e2e/gps-run.spec.ts`, test at line 174; 10 lines added, 3 removed; no app code changed).** Before: the
injected `watchPosition` sent a "position unavailable" error (code 2) on a 50 ms timer, racing the first real position.
After: it passes every real position through, and sends the same error once, straight after the first real position.
The order is now always the one the test describes: signal, then loss, then signal again. The assertions are word for
word the same: the warning must become visible; after positions resume, recording must be shown and the warning must be
gone (`toHaveCount(0)`). No timeout was lengthened, no retry added, nothing skipped.

**Verification, 10 December.**

| Check | Result |
|---|---|
| Whole GPS file, 5 times each (`--repeat-each=5`) | 45 of 45 passed, including this test 5 of 5 |
| This test 20 times with three extra CPU-burning processes (load about 10 on 4 cores, the condition that caused the race) | 20 of 20 passed |
| Deliberate fault 1: recorder never clears the warning (`setError(null)` removed), app rebuilt | Test **failed** at `toHaveCount(0)` (line 202): it still catches a warning that never clears |
| Deliberate fault 2: recorder ignores location errors, app rebuilt | Test **failed** at `toBeVisible` (line 199): it still catches a warning that never appears |
| Source restored, app rebuilt, test re-run | Passed; `git diff src/` empty |
| GPS recorder unit tests (`gps-recorder-audit`, `gps-recorder-premium`) | 29 of 29 passed |
| Lint and type check on the changed test | Clean |

**What still needs a real phone (none of this can be shown in a desktop browser).** Each has a written row in
`docs/device-testing/DEVICE_TEST_SCRIPT.md`; none has been run (0 of 138 rows have a result; KI-02, readiness items
R-4 and R-10):

- A real tunnel or underpass of at least 30 s: when the warning and the "GPS signal lost" notice appear and go, and
  that no distance is added for the gap (DT-ROUTE-06). A street of tall buildings (DT-ROUTE-04).
- Recording with the screen locked, in the background, and during a phone call (DT-GPS-03 to DT-GPS-06), and with
  "Allow Once" or location refused (DT-GPS-07, DT-GPS-08). iOS reports these through Core Location and the native
  background plugin, not the browser path tested here.
- "Approximate location" with Precise Location off (DT-GPS-09).
- Low Power Mode and an hour locked: battery and survival (DT-GPS-10, DT-GPS-11).
- Force-quit in the middle of a run, and recovery from the native run journal (DT-QUIT-07).
- Not yet in the script: whether a runner actually notices the warning with the phone in a pocket or armband. The
  warning is on screen only; there is no sound or vibration for it. Worth adding a row and a product decision.

**Why 125 tests were skipped.** Every skip is a condition written into the spec, with its reason; none hides a
failure. Counted from the skip conditions in `e2e/*.spec.ts` and the per-file test counts (`npx playwright test --list`);
the total matches the run exactly.

| Tests | Why they did not run | Condition | How to run them |
|---|---|---|---|
| 63 | They exercise the sample-member demo and need a demo server: `achievement-progress` (15), `demo` (23), `ux-faith` (3), `ux-home-onboarding-coach-you` (5), `ux-nutrition` (6), `ux-progress-sleep` (5), `ux-train-run` (6) | `E2E_DEMO` unset | `npm run demo`, then `E2E_DEMO=1` |
| 1 | `demo-reset`: the server under test is not a demo server | runtime check | as above |
| 39 | `device-matrix`: every screen at every iPhone and Android size, an audit tool | `E2E_DEVICE_MATRIX` unset | `E2E_DEVICE_MATRIX=1` (or `ios` / `android`) |
| 17 | The private-preview suites: `preview-tour` (12), `preview-a11y` (4, the wider axe sweep), `preview-screens` (1) | `E2E_PREVIEW` (and `E2E_A11Y`, `E2E_SCREENS`) unset | against the Codespaces preview with those variables |
| 2 | Audit and measurement tools that are not pass/fail checks: `button-sweep` (1), `perf-measure` (1) | `E2E_BUTTON_SWEEP`, `E2E_PERF` unset | set the variable |
| 2 | `home-backgrounds`: the two tests of the daily background photographs, which are not shipped yet | `HOME_BACKGROUND_PHOTOS_READY = false` in `src/lib/home-backgrounds.ts` | when the photographs are added |
| 1 | `coach`: "says honestly when the coach isn't configured". It is the opposite of the mocked run, which does configure a (stand-in) AI provider | `E2E_ANTHROPIC_MOCK_PORT` set | run the suite without the AI stand-in |
| **125** | | | |

No test was skipped for needing a live AI key: the AI tests run against the local stand-in. The opt-in suites were not
run on 10 December, and none of them runs in CI (KI-15), so they are **not evidence** for the current code.

### 1b. Every failure on 10 December, classified

| Failure | Classification | Evidence | Status |
|---|---|---|---|
| First browser run: every test failed at sign-up | **Infrastructure (local)**: the Docker daemon running the local database had stopped | sign-up timeouts and "fetch failed"; passed after the daemon was restarted | resolved; see DEVELOPER_SETUP |
| GPS signal-loss browser test | **Flaky test**: a timing race in how the test simulated the loss | §1a, KI-28 | test fixed, assertions unchanged |
| Unit tests `preview-simulated-biblical-ai` and `biblical-ai-repair-log`, CI on PR #22 (commits `60bae0f1`, then `7cdd4e95`) | **Flaky tests (time limit)**: each timed out once on a slow GitHub runner, at 5.18 s and 5.09 s against the 5 s default. GitHub runners vary: the unit suite takes about 275 s on some and about 425 s on others. The first Bible search in a test process builds the search index (3.1 s measured locally; later searches take 16–185 ms), and the first test in each of these files paid for it. On `main`, with the same app code, both files passed. The PR changed no app code. | KI-30 | in each file the index is now built once in a labelled setup step with its own limit; the tests keep the 5 s default and every assertion, and the first test in each now takes about 0.4–0.5 s |
| iOS Simulator launch on `main` | **Infrastructure (GitHub)**: no macOS runner was supplied, twice | §2, KI-29 | open: run the iOS workflow again by hand |
| BSB Scripture text workflow on `main` | **External data change**: the publisher's file no longer matches the pinned checksum, so the integrity check refused it | §2, KI-14 | open: review the new file, then update the checksum |
| Genuine application defects | **None found by these runs.** | — | the product defects listed in KNOWN_ISSUES section A come from code reading, not from failing tests |

No test was skipped, disabled or weakened to reach these results.

## 2. GitHub checks

| Workflow | Runs on | On `main` after the merge (`d22dd87e`) |
|---|---|---|
| CI (`ci.yml`): type check, lint, unit, integration with a Supabase stack, build, dependency and security scans | push to `main` and `release/**`, pull requests | **success** (run 48574730007) |
| Android APK (`android-apk.yml`): debug APK, JVM tests of the run journal | push to `main` (paths) | **success** (run 48574729905) |
| iOS (`ios.yml`): Xcode build, Simulator launch, 2 WebKit specs, Swift tests of the run journal. No signing. | push to `main` and `release/**` | **failure: infrastructure** (run 48574730147). 4 jobs passed: Swift run-journal tests, WebKit opening and navigation, offline compile check, device archive check. The Simulator launch job never got a macOS runner ("not acquired by Runner of type hosted", GitHub macOS capacity notice), on the first attempt and on the one re-run. It last passed on 29 November; it has not run on this code (KI-29). |
| Food database (`food-db.yml`) | push to `main` (its paths) | **success** (run 48574730230) |
| BSB Scripture text (`bsb-text.yml`) | push to `main` (its paths) | **failure: external data change** (run 48574729949). The publisher's USFM file no longer matches the pinned SHA-256, so the integrity check refused it. Nothing was published (KI-14). |
| Dependabot (`github_actions`, `npm_and_yarn`) | the default branch | success; expect update pull requests |
| Pull request 14 before the merge | `checks`, `security-scan`, `integration` | all success on `2fa01260` |

**What CI does not run:** the browser suite apart from 2 WebKit specs (KI-15), and anything on a real device.

## 3. Never tested

These must not be assumed to work:

- **A hosted deployment**: none exists (KI-01).
- **A real phone**: 0 of 138 device test rows have a result (KI-02). GPS in the background, the native run journal,
  HealthKit and Health Connect, camera scanning, notifications and purchases have run only in emulation or not at all.
- **Real payment providers**: no Stripe test-mode charge and no store sandbox purchase has been recorded (KI-11).
- **Load with writes**: the local load test read data only.
- **Accessibility on devices**: the automated axe checks of the Biblical AI screens (`e2e/biblical-ai-a11y.spec.ts`)
  passed in the 10 December browser run; the wider axe sweep of the preview (`e2e/preview-a11y.spec.ts`, 4 tests) is
  opt-in and did not run. VoiceOver and TalkBack have not been tried.
- **Professional review** of any content or of security (KI-12).

## 4. AI evaluation

The full method, every measured result and the targets are in [AI_SYSTEMS.md](./AI_SYSTEMS.md). This section explains
how the evidence is organised and where the evaluation stands.

### 4.1 Evidence types (never mixed)

| Type | What it means | How much weight it can bear |
|---|---|---|
| Development set | Written to guide the work and tuned against | Shows that a fix does what it was meant to; says little about new questions |
| Blind / independent set | Written by someone else and frozen before the work; scored by deterministic code at no cost | Good for retrieval and rules; cannot judge the wording of an answer |
| Rehearsal | The whole pipeline run with a stand-in model that never costs money | Proves the machinery (seeding, graders, caps, reports), not quality |
| Live model evaluation | Real model, paid, judged by code and by an AI judge | The only evidence of real answer quality; still not professional review |

### 4.2 Where the evaluation stands

| Stage | What it was | Status |
|---|---|---|
| B (5 December) | First paid pilot. The coach part failed: the provider refused 69 of 69 requests because of a tool-count limit, which was fixed afterwards. | Done; about $13.03; one $0.50 ledger row still open (KI-19) |
| P, R, E, V, N (7–10 December) | Pilot, emergency retest, essential development checks, re-checks of the failures, planner | Done (development or targeted sets) |
| D (9 December) | Independent validation on sealed sets | Done: **neither assistant met its targets** (KI-03) |
| F (prepared 10 December) | Final evaluation: 10 sealed sets, 321 items, written by separate authors, frozen by hash | **Not run.** Needs a workflow change in its own commit and the founder's approval. Expected $17.90, at most $19.80. |

**Spend under the 7 December authorization:** $20.83 committed of $41. That leaves $20.17 of the authorization, and
$19.87 of the credit while the open $0.50 row is held (`docs/phase-5/results/spend.json`, read with
`scripts/eval/phase5-budget.ts`).

### 4.3 Integrity of the sealed sets

- The sealed sets are gzip files. Tests check their SHA-256 hashes (`tests/fixtures/stage-f/MANIFEST.json`), which
  proves they have not changed since they were frozen. They are **not encrypted**.
- The repository is public, so anyone can read them. The Stage F sets have been public since about 14:25 UTC on
  10 December; 27 older sealed files since 4 December.
- None of the handoff documents quotes a sealed question, answer or per-item result.
- [REPOSITORY_PRIVACY.md](./REPOSITORY_PRIVACY.md) §4 assesses whether the sets must be replaced. The conclusion:
  - Replacement is not required, provided that Stage F runs before any change of model or provider, the repository is
    made private, and the exposure is disclosed with the results.
  - Future sets should be kept out of the public repository, or encrypted and decrypted only inside the workflow.
- No one outside the authors has reviewed the sealed sets' labels. An independent label review was planned but not
  carried out.

### 4.4 What even a passing Stage F cannot show

- With 40 items and no failures, the 95% upper bound on the failure rate is still about 7%; with 60 items, about 5%.
- An AI judge is not a clinician or a theologian.
- A pass would justify a limited, monitored opening, not a claim that the assistants are safe.
