# Browser tests in CI (E-11a)

The Playwright browser suite now runs on GitHub Actions as the `browser` job of `.github/workflows/ci.yml`, next to
`checks`, `integration` and `security-scan`. It runs on every pull request, on pushes to `main` and `release/**`, and
by hand (Actions > CI > Run workflow). The workflow's triggers did not change.

## What the job does

1. Checks out the commit (no token kept) and installs dependencies with `npm ci`.
2. Starts a throwaway local Supabase (`npx supabase start`, which applies every migration), the same way the
   `integration` job and the iOS workflow's WebKit job do.
3. Writes `.env.local` pointing the app at that local stack. The local stack's keys are masked in the log; they are
   the Supabase CLI's local development keys, not secrets. It also generates a random, masked
   `MEMORY_ENCRYPTION_KEY` for the run (`openssl rand -base64 32`): a production build refuses to store coaching
   memories without one, so without it the coaching-memory test fails by design. The key lives only on the runner.
4. Builds the production app (`npm run build`, with `NODE_OPTIONS=--max-old-space-size=4096` for the type check).
5. Installs Chromium only (`npx playwright install --with-deps chromium`).
6. Runs `bash scripts/e2e-mocked.sh`: `next start` on the production build, with the AI provider and Open Food Facts
   pointed at local stand-ins, then `playwright test --project mobile --trace off` (Pixel 7 size).
   - Main run: everything except `e2e/faith-journey.spec.ts` (`--grep-invert 'faith-journey\.spec\.ts'`).
   - Then `e2e/faith-journey.spec.ts` alone with `--workers 1`. Its study-helper test serves the AI stand-in port
     itself and skips when another file holds that port, so in a parallel run it could quietly skip. Run alone, it
     always runs. This step also runs after a failure in the main run (so one run reports both), but not after a
     cancel.
7. Only if a step failed: uploads `playwright-report/` (an HTML report for each of the two runs, with failure
   screenshots) as the artifact `browser-test-report`, kept 14 days (the repository's limit for artifacts). Traces are
   off, so no trace files are made or uploaded.

The job has a 75-minute limit. A full local run of the mocked suite took about 15 to 17 minutes on earlier rounds, the
build a few minutes, and Supabase start a few minutes more.

## Secrets and cost

- The job reads **no secrets** and has no `environment:`. No request leaves the runner for the AI provider or the food
  database: both are served by local stand-ins inside the test run, with a dummy key set by `scripts/e2e-mocked.sh`.
  `tests/unit/ci-workflow.test.ts` fails if a secret, an environment, or the AI provider's name appears in `ci.yml`.
- The repository is public, so GitHub-hosted Linux minutes are free. If the repository becomes private, this job is
  the largest user of Linux minutes in CI (roughly 25 to 35 minutes a run); see the private-repository notes before
  making it private.
- No AI feature is switched on for members by this job. The specs that need an AI feature flag switch it on only in the
  throwaway local database, for as long as they run, as they already did locally.

## Tests that skip in CI (by design)

Opt-in suites skip unless their variable is set, the same as locally: the demo suites (`E2E_DEMO=1`), the button sweep
(`E2E_BUTTON_SWEEP=1`), the private-preview suites (`E2E_PREVIEW=1`), the device matrix, WebKit (`E2E_WEBKIT=1`, run by
the iOS workflow instead), the desktop layout (`E2E_DESKTOP=1`) and the performance measurement (`E2E_PERF=1`). One coach
test ("says honestly when the coach isn't configured") skips whenever the AI stand-in is in use; that is expected.

## Reading a failure

1. Open the failed run, then the `browser` job. The `list` reporter prints each failed test with its error.
2. Download `browser-test-report` from the run's summary page, unzip it, and open `main/index.html` or
   `faith-journey/index.html` in a browser.
3. Reproduce locally: `npm run build`, then `bash scripts/e2e-mocked.sh e2e/<file>.spec.ts` (local Supabase running).

## Running the same thing locally

```bash
npm run build
bash scripts/e2e-mocked.sh --grep-invert 'faith-journey\.spec\.ts'
bash scripts/e2e-mocked.sh e2e/faith-journey.spec.ts --workers 1
```

Set `E2E_PORT` if port 3015 is taken. Delete `test-results/` and `playwright-report/` afterwards if disk space is short.

## What was checked locally (11 December 2026)

Recorded honestly; the job itself has not yet run on GitHub at the time of writing.

- `npm run build` passed once (production build used for the runs below).
- The CI main-run command line, limited to a slice of files (`navigation`, `bible-reader`, `memberships`, `coach`,
  `a11y-screens`, plus `faith-journey` to confirm the exclusion works): 23 passed, 1 skipped (the coach test above),
  `faith-journey` correctly left out; HTML report written.
- The faith-journey step's command line: 3 passed on one worker, including the study-helper test.
- The full suite was not run locally in this round, to avoid toggling shared feature flags in a database other work
  was using at the same time.
