# Developer setup: run the app and every test locally

Everything below runs on your own machine against a **local, throwaway** Supabase stack in Docker, with test-only
or dummy credentials. Nothing here needs a production key, reaches a paid AI service, or touches real payments.

## 1. Prerequisites

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | 22.x (`package.json` `engines`, `.nvmrc` = 22) | `nvm install 22 && nvm use` |
| Docker | Desktop or `dockerd`, running | Local Supabase runs in Docker |
| PostgreSQL client (`psql`) | any recent | Optional; enables the database checks and the integration suite's AI-budget reset |
| Xcode + CocoaPods | for iOS only | Mac only |
| Android Studio / JDK 21 | for Android only | |

## 2. One-time setup

```bash
git clone https://github.com/Joshfit77/Testing-testing-testing.git
cd Testing-testing-testing
npm run setup     # scripts/dev-setup.sh: Node check, npm ci, local Supabase, all migrations + seed,
                  # database checks, and a git-ignored .env.local pointing at the local stack
```

`.env.local` is written from `npx supabase status` and holds **only local-stack values** (the Supabase CLI's public
demo keys). Every other variable is optional for local work. The names are in `.env.example`. Leave
`ANTHROPIC_API_KEY`, `STRIPE_*` and `REVENUECAT_*` unset unless you deliberately want to test against a provider's
**test/sandbox** account.

Local ports (from `supabase/config.toml`): API `54321`, Postgres `54322`, Studio `54323`, mail catcher `54324`.

## 3. Run the app

```bash
npm run dev                  # http://localhost:3000 (sign up with any email; mail lands in http://localhost:54324)
npm run demo                 # demo mode with a seeded sample member (scripts/demo/run-demo.sh)
```

With no AI key the assistants fail closed: no answers, no spend. The private preview (GitHub Codespaces) shows
clearly labelled **simulated** AI answers. See `docs/PREVIEW.md`.

## 4. Tests

| Command | What | Needs | Last result (10 Dec 2026, commit `2fa01260`) |
| --- | --- | --- | --- |
| `npm run typecheck` | `tsc --noEmit` | — | Pass |
| `npm run lint` | `eslint .` | — | 0 errors, 0 warnings |
| `npm run test:unit` | Vitest unit, jsdom | — | 469 files; 8,891 passed, 1 skipped |
| `npm run test:integration` | Vitest against the real local database | Local Supabase | 140 files; 928 passed, 1 skipped |
| `npm run build` | Production build plus hydration-patch check | — | Pass |
| `npm run test:e2e:mocked` | Playwright (phone size) against `next start` with local AI and food mocks | Build + local Supabase | See `TESTING_AND_EVALUATION.md` |
| `npm run verify` | typecheck, lint, unit, integration, build (`-- --browser` adds the mocked browser suite) | Local Supabase | — |
| `npm run db:verify` | Read-only database checks (RLS, quotas, policy helpers, billing tables) | `psql` | — |

- One file: `npx vitest run --project unit tests/unit/<file>.test.ts` (or `--project integration`).
- Make a missing database stack fail instead of skip: `REQUIRE_TEST_STACK=1 npm run test:integration`.
- If your local Postgres is not on 54322, set `TEST_DB_URL=postgresql://postgres:postgres@127.0.0.1:<port>/postgres`.
  Otherwise the database-level integration tests skip quietly. That happened in one run during this audit; the
  figures above are from the corrected run.
- Before reading a red browser or integration run as an app failure, check that the stack is up (`docker ps` shows the
  `supabase_*` containers healthy). On 10 December the Docker daemon stopped between runs and every browser test
  failed at sign-up for that reason alone.
- Browser tests must go through `npm run test:e2e:mocked`. Plain `npx playwright test` fails the AI tests for the
  wrong reason (no mock).
- Keep real keys out of the shell when running tests:
  `env -u ANTHROPIC_API_KEY -u AI_EVAL_ANTHROPIC_API_KEY npm run test:unit`. The integration setup also forces
  dummy keys and a refusing AI address (`tests/integration/setup.ts`).

## 5. Native apps

```bash
npm run build && npx cap sync          # copy web assets and plugins
npm run cap:ios                        # open Xcode (Mac)
npm run cap:android                    # open Android Studio
```

The iOS checks (compile, Simulator launch, WebKit tests) run in GitHub Actions (`.github/workflows/ios.yml`) on
pushes to `main` and `release/**`. Signed TestFlight builds are **manual only**, from a protected environment. See
`docs/TESTFLIGHT_STEPS.md` and `docs/IPHONE_TESTFLIGHT_CHECKLIST.md`.

## 6. Things not to run without the founder's approval

- Anything under `scripts/eval/` or `scripts/ai-eval/` with a real key; the Phase 5 live evaluation workflow.
- Any `--final`, `--set heldout` or `--misses` option of an evaluation script.
- Opening or decompressing `*.sealed.json.gz`, `held-out`, `validation` or `blind` sets. They are reserved for
  independent evaluation; see `TESTING_AND_EVALUATION.md`.
- Production database migrations, live Stripe keys (`STRIPE_LIVE_APPROVED`), or turning on `ai_coach_public` /
  `biblical_ai` for members.

## 7. Where to look first

`CLAUDE.md` (project rules and map), `docs/engineering-handoff/ARCHITECTURE.md`, `src/app` (routes),
`src/server/actions` and `src/server/services` (server logic), `supabase/migrations` (schema; 101 files, numbered up to 112).
