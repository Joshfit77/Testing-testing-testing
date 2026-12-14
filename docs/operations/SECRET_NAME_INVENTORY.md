# Secret and setting name inventory (names only)

Written 2026-12-11 for E-05a. This lists every environment variable the app reads, plus every secret and variable the
GitHub workflows read. It gives **names only, never values**. Values belong in the hosting provider's settings, in
GitHub (Settings → Secrets and variables, or Settings → Environments), in the Supabase dashboard, or in the owner's
password manager. They never go in this repository, a chat, an issue or a log.

How the list was built: a scan of `src/` (`process.env.X`, `env.X`, `env["X"]` and the small parsing helpers, the same
rules as `tests/unit/env-example.test.ts`), `next.config.ts`, `.env.example`, `supabase/config.toml`, the operator
scripts in `scripts/ops/`, `capacitor.config.ts`, `playwright.config.ts`, `scripts/native/`, and `secrets.X` /
`vars.X` in `.github/workflows/`. `tests/unit/deploy-workflow.test.ts` fails if a workflow secret or variable, a name
in `.env.example`, or a name read by `capacitor.config.ts`, `playwright.config.ts` or `scripts/native/` is missing
here. Development-only inputs of other one-off scripts (for example screenshot sizes or ports) are not listed. The
test cannot see names that only a person adds to a dashboard.

**Production does not exist yet.** The "Production" column says what production will need. It does not say what is
set today. Staging holds test accounts only (`RELEASE_ROLLBACK_AND_INCIDENTS.md` section 1).

## Key

- **Kind.** *Public* means the value reaches every browser or phone (every `NEXT_PUBLIC_` name, and the identifiers
  in the app-links files). It is not a secret, but it must still be correct. *Secret* means only the server or the
  workflow may hold it. If it leaks, rotate it. *Setting* means it is not confidential, but changing it changes
  behaviour, so treat a change like a code change.
- **Local / Staging / Production.** *req* = required for the feature to work; *opt* = optional; *unset* = leave it
  unset (the default is right); *never* = must not be set there (the app refuses it or it would be unsafe).
- **Issued by.** Where the value comes from. "Owner-generated" means a long random value the owner creates, for
  example `openssl rand -base64 32`, and stores in the password manager.

## 1. Website and server (host environment variables)

The host is assumed to be Vercel, as in `RELEASE_ROLLBACK_AND_INCIDENTS.md` and `docs/TESTFLIGHT_FIRST_BUILD_GUIDE.md`
Part C. The host is not formally decided (E-05a). On any host these are the deployment's environment variables, set
separately for staging and production.

### 1.1 Core: site, database, sign-in

| Name | Read by | Local | Staging | Production | Kind | Issued by | Rotation |
|---|---|---|---|---|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | `src/lib/env.ts`, `src/middleware.ts`, `next.config.ts` | req | req | req | Public | The site's own address | Changes only with the domain; also update the Supabase auth redirect list |
| `NEXT_PUBLIC_SUPABASE_URL` | `src/lib/env.ts`, `next.config.ts` | req | req | req | Public | Supabase → Project Settings → API | Fixed per project |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `src/lib/env.ts` | req | req | req | Public | Supabase → API keys | Public by design (RLS protects data). Replace it if Supabase rotates the project's keys, then redeploy |
| `SUPABASE_SERVICE_ROLE_KEY` | `src/server/env.ts`, `src/server/rate-limit.ts` | req | req | req | **Secret** (bypasses RLS) | Supabase → API keys | Rotate in Supabase on any suspicion, set it on the host, redeploy. Never in the app, a workflow log or a chat |
| `SESSION_MAX_AGE_DAYS` | `src/server/auth.ts`, `src/server/api-auth.ts`, `src/lib/supabase/middleware.ts`, `src/app/api/maintenance` | unset | unset | unset (30) | Setting | — | — |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | `src/lib/env.ts` | unset | req before outside testers | req | Public | Cloudflare Turnstile (its *secret* key goes in Supabase, never here) | Rotate both halves together in Cloudflare and Supabase |
| `AUTH_RATE_LIMIT_SCALE` | `src/server/test-overrides.ts` | opt (tests) | unset | **never** (ignored on production) | Setting | — | — |
| `SUPABASE_INTERNAL_URL` | `src/lib/supabase/internal.ts` | preview only | **never** | **never** | Setting | Set by the private preview itself | — |

### 1.2 AI (both assistants stay off for members)

The member-facing AI flags live in the database (`feature_flags`), not here. `scripts/verify-database.sql` and
`/api/health/ready` check that they are off. Leaving `ANTHROPIC_API_KEY` blank turns every AI path off cleanly.

| Name | Read by | Local | Staging | Production | Kind | Issued by | Rotation |
|---|---|---|---|---|---|---|---|
| `ANTHROPIC_API_KEY` | `src/server/env.ts` | opt | blank for the first TestFlight build | blank until the owner approves AI for members | **Secret** (costs money) | AI provider console, owner's organization | Revoke in the provider console and replace on the host, then redeploy. Keep a spending limit set at the provider |
| `MEMORY_ENCRYPTION_KEY` | `src/server/crypto/memory-crypto.ts` | opt | req if AI is on | req | **Secret** | Owner-generated, 32 random bytes as base64 | **No in-place re-key exists.** `scripts/ops/encrypt-memories.ts` can only seal with one key or `--decrypt`. A rotation needs a planned procedure (decrypt with the old key, re-seal with the new one) designed by a professional before launch. Losing it makes stored coaching memories unreadable |
| `COACH_MODEL_FAST`, `COACH_MODEL_SMART`, `BIBLE_AI_MODEL` | `src/lib/coach/routing.ts`, `src/server/services/bible-ai.ts` | unset | unset | unset | Setting | — | — |
| `AI_RATE_LIMIT_PER_MINUTE` | `src/server/services/ai-coach.ts` | opt | unset | unset | Setting | — | — |
| `AI_MEMBER_MONTHLY_BUDGET_USD`, `AI_GLOBAL_MONTHLY_BUDGET_USD`, `AI_GLOBAL_DAILY_BUDGET_USD`, `AI_GLOBAL_DAILY_MULTIPLIER`, `AI_MAX_CONCURRENT` | `src/server/services/ai-budget.ts` | opt | opt | req (sized before paying members) | Setting (spending limits) | Owner decision | Review monthly (`docs/operations/ALERT_RULES.md`) |
| `FOUNDER_AI_TEST_MAX_USD` | `src/lib/ai/founder-test.ts` | unset (off) | unset (off) | unset (off) unless the founder approves founder live testing | Setting (spending limit) | Owner decision | `docs/phase-5/FOUNDER-LIVE-TESTING.md` |
| `AI_GLOBAL_BUDGET_MODE`, `AI_GLOBAL_HARD_CAP_USD`, `AI_GLOBAL_BUDGET_HEADROOM`, `AI_GLOBAL_BUDGET_MAX_UTILISATION`, `AI_GLOBAL_BUDGET_MAX_GRANTED_CAP`, `AI_GLOBAL_BUDGET_MAX_FREE_CAP`, `AI_MAX_CONCURRENT_CAP`, `AI_CONCURRENT_PER_1000` | `src/server/services/ai-budget.ts`, `src/lib/domain/ai-budget-settings.ts` | unset | unset | opt (scaled mode only, owner decision) | Setting | Owner decision | — |
| `AI_BUDGET_ALERT_WEBHOOK_URL` | `src/server/services/ai-budget.ts` | unset | opt | opt | **Secret** (a webhook address lets anyone post) | The chat tool's incoming-webhook page | Regenerate the webhook in the chat tool, replace on the host |
| `AI_CACHE_LARGER_MODEL_TTL`, `AI_CACHE_PROGRAM_CATALOG` | `src/lib/ai/prompt-cache.ts` | unset | unset | unset | Setting | — | — |
| `BIBLICAL_AI_FREE_DAILY`, `BIBLICAL_AI_FREE_MONTHLY`, `BIBLICAL_AI_FREE_PER_MINUTE`, `BIBLICAL_AI_PRO_DAILY`, `BIBLICAL_AI_PRO_MONTHLY`, `BIBLICAL_AI_PRO_PER_MINUTE` | `src/server/services/biblical-ai.ts` (built from tier and period), `src/app/(app)/admin/biblical-ai` | unset | unset | unset | Setting | — | — |
| `BIBLICAL_AI_PASSAGE_PLANNER`, `BIBLICAL_AI_PLANNER_TIMEOUT_MS` | `src/server/services/biblical-ai-passage-planner.ts`, `src/server/services/biblical-ai.ts` | opt | unset | unset | Setting | — | — |
| `AI_SAFETY_MODEL_CHECK` | `src/lib/safety/model-check.ts` | unset | unset | unset (on) | Setting (safety: never "off" in production) | — | — |
| `FOUNDER_USER_IDS` | `src/server/actions/biblical-ai.ts` | opt | opt | opt | Setting (account ids, not credentials) | Supabase → Authentication → the founder's user id | — |
| `WEEKLY_REPORT_AI` | `src/server/services/weekly-reports.ts` | unset | unset | unset | Setting | — | — |
| `AI_CHAT_RETENTION_DAYS` | `src/server/services/ai-retention.ts` | unset | unset | owner decision (match the Privacy Policy) | Setting | Owner and counsel | — |
| `ANTHROPIC_BASE_URL`, `AI_LIVE_GATE` | `src/server/test-overrides.ts`, `src/server/services/ai-live-testers.ts`, `src/app/page.tsx` | tests only | **never** | **never** | Setting (tests) | — | — |

### 1.3 Payments

Payments are off on staging (`docs/security/PAYMENTS_BEFORE_LAUNCH.md`). Live charges need the owner's written
approval and `STRIPE_LIVE_APPROVED`. Prices are fixed in code (`APPROVED_PRO_PRICE_CENTS`).

| Name | Read by | Local | Staging | Production | Kind | Issued by | Rotation |
|---|---|---|---|---|---|---|---|
| `STRIPE_SECRET_KEY` | `src/server/env.ts` | opt (test key) | test key only, or blank | live key only with approval (a production deployment ignores a test key and test-mode webhook events, so leave it blank until approval) | **Secret** | Stripe → Developers → API keys (a restricted key is preferable) | Roll in Stripe, replace on the host, redeploy |
| `STRIPE_LIVE_APPROVED` | `src/server/env.ts`, `src/lib/demo/mode.ts`, `src/server/test-overrides.ts` | unset | **unset** | `true` only with the owner's approval | Setting (a gate) | Owner decision | — |
| `STRIPE_WEBHOOK_SECRET` | `src/server/env.ts` | opt | req if Stripe test mode is on | req | **Secret** | Stripe → Webhooks → the endpoint's signing secret | Roll in Stripe (it allows an overlap period), replace on the host |
| `STRIPE_PRICE_PRO`, `STRIPE_PRICE_PRO_YEARLY` | `src/server/env.ts` | opt | test prices | live prices ($24.99/month, $149.99/year; checkout refuses others) | Setting | Stripe → Products | Move old ids to `STRIPE_PRICE_PRO_LEGACY` when replacing |
| `STRIPE_PRICE_PLUS`, `STRIPE_PRICE_PLUS_YEARLY`, `STRIPE_PRICE_PLUS_LEGACY`, `STRIPE_PRICE_PRO_LEGACY` | `src/server/env.ts` | unset | unset | only if such subscribers exist | Setting | Stripe → Products | — |
| `STRIPE_ALLOW_PROMOTION_CODES` | `src/server/services/billing.ts` | unset | unset | owner decision | Setting | — | — |
| `STRIPE_API_BASE_URL` | `src/server/services/billing.ts` | tests only | **never** | **never** | Setting (tests) | — | — |
| `REVENUECAT_SECRET_API_KEY` | `src/server/env.ts` | opt | opt | req for store purchases | **Secret** | RevenueCat → Project → API keys | Regenerate in RevenueCat, replace on the host |
| `REVENUECAT_WEBHOOK_AUTH` | `src/server/env.ts` | opt | req with RevenueCat | req | **Secret** | Owner-generated (`Bearer ` plus `openssl rand -hex 32`; under 32 characters after `Bearer ` is ignored and the webhook stays off), set on the RevenueCat webhook too | Change on the RevenueCat webhook and the host together (webhooks fail in between; the reconcile job repairs them) |
| `REVENUECAT_PUBLIC_KEY_IOS`, `REVENUECAT_PUBLIC_KEY_ANDROID` | `src/server/env.ts` | opt | opt | req for store purchases | Public (sent to the app) | RevenueCat → API keys | — |
| `REVENUECAT_ENTITLEMENT_PRO`, `REVENUECAT_ENTITLEMENT_PLUS`, `REVENUECAT_PRODUCTS_PRO_MONTHLY`, `REVENUECAT_PRODUCTS_PRO_YEARLY`, `REVENUECAT_PRODUCTS_PLUS_MONTHLY`, `REVENUECAT_PRODUCTS_PLUS_YEARLY` | `src/server/env.ts`, `src/server/services/store-billing.ts` | defaults | defaults | must match the store products | Setting | App Store Connect / Play Console / RevenueCat | — |
| `REVENUECAT_ALLOW_SANDBOX` | `src/server/env.ts` | opt | `true` or `false` with the tester allow-list | **`false`** | Setting (a gate) | Owner decision | — |
| `REVENUECAT_ALLOW_TEST_STORE` | `src/server/env.ts` | opt | unset | **never** `true` | Setting | — | — |
| `REVENUECAT_API_BASE_URL` | `src/server/env.ts` | tests only | **never** | **never** | Setting (tests) | — | — |
| `PLAN_PRO_YEARLY_PRICE_CENTS`, `PLAN_PLUS_PRICE_CENTS`, `PLAN_FREE_TEMPLATE_LIMIT`, `PLAN_PRO_AI_MONTHLY_LIMIT`, `PLAN_PRO_AI_PLAN_MONTHLY_LIMIT`, `PLAN_PRO_AI_SMART_MONTHLY_LIMIT` | `src/lib/domain/plans.ts` | unset | unset | unset (the defaults are the approved values) | Setting | Owner approval for any change | — |

### 1.4 Scheduled jobs, monitoring and operations

| Name | Read by | Local | Staging | Production | Kind | Issued by | Rotation |
|---|---|---|---|---|---|---|---|
| `CRON_SECRET` | `src/server/env.ts` (billing reconcile, weekly reports, maintenance jobs) | opt | req | req | **Secret** | Owner-generated (16+ characters) | Change on the host **and** in the GitHub `billing` environment at the same time; the half-hourly job fails in between |
| `READINESS_TOKEN` | `src/app/api/health/ready` | unset | opt | opt | **Secret** (unlocks readiness details) | Owner-generated (16+ characters) | Change on the host and in the GitHub deploy environment together |
| `READINESS_MEMBER_AI` | `src/server/services/readiness.ts` | unset | unset (off) | unset (off) until AI is approved for members | Setting | Owner decision | — |
| `NGF_DEPLOYMENT` | `src/lib/deployment.ts` (demo mode, test stand-ins, sign-in rate limits, store sandbox) | unset | `staging` | `production` (required on any host other than Vercel) | Setting | Owner / hosting setup | — |
| `PUBLIC_API_V1` | `src/server/api-response.ts` (all `/api/v1` routes) | unset (off) | unset (off) | unset (off) until the owner opens the API | Setting | Owner decision | — |
| `READINESS_JOBS` | `src/server/services/readiness.ts` (advisory `jobs` check) | unset | unset | job names and ages for each host-scheduled job once it runs (e.g. `weekly-report:8d`) | Setting | Ops owner | — |
| `LOG_ID_SALT` | `src/server/log.ts` | unset | opt | opt | Setting (log pseudonymisation salt; not a credential) | Owner-generated | Changing it only breaks matching of old and new log lines |
| `ERROR_REPORTING`, `NEXT_PUBLIC_ERROR_REPORTING` | `src/app/api/client-errors`, `src/lib/error-report.ts` | unset | opt | after the Privacy Policy update | Setting / Public | Owner decision | — |
| `NGF_BUILD_SHA` | `src/app/api/health`, `src/app/api/health/ready` | unset | only off Vercel | only off Vercel | Setting | The deploy process (the deployed commit) | Set on every deploy |

### 1.5 Legal, food, maps

| Name | Read by | Local | Staging | Production | Kind | Issued by | Rotation |
|---|---|---|---|---|---|---|---|
| `LEGAL_TERMS_URL`, `LEGAL_PRIVACY_URL` | `src/server/services/store-billing.ts` (paywall links); `src/lib/legal/final-urls.ts` (from `next.config.ts`, at build: `/legal/terms` and `/legal/privacy` redirect to an https address); `scripts/legal/check-legal-final.mjs` | unset | unset (the app shows its marked drafts) | final, counsel-reviewed addresses | Setting | Counsel | — |
| `LEGAL_REACCEPT_REQUIRED` | `src/server/legal.ts` | unset | unset | after a material change only | Setting | Counsel | — |
| `USDA_FDC_API_KEY` | `src/server/env.ts` | opt | opt | opt | Secret (free key, low impact) | USDA FoodData Central sign-up | Regenerate on the USDA site |
| `OFF_API_BASE_URL` | `src/server/test-overrides.ts` | tests only | unset | unset | Setting | — | — |
| `FOOD_IQ_SCORE` | `src/lib/food-iq.ts` | opt | off | off until the method is reviewed | Setting | — | — |
| `NEXT_PUBLIC_MAP_STYLE_URL`, `NEXT_PUBLIC_MAP_TILE_URL`, `NEXT_PUBLIC_MAP_TILE_ATTRIBUTION`, `NEXT_PUBLIC_MAP_TILE_MAX_ZOOM` | `src/lib/env.ts`, `src/lib/domain/map-style.ts`, `src/lib/domain/map-tiles.ts` | opt | opt | **empty** until counsel and device checks (`.env.example`) | Public | Map provider | — |

### 1.6 App links (universal links / App Links)

| Name | Read by | Local | Staging | Production | Kind | Issued by | Rotation |
|---|---|---|---|---|---|---|---|
| `APPLE_TEAM_ID`, `CAP_APP_ID`, `ANDROID_APP_CERT_SHA256` | `src/lib/app-links.ts` | unset | opt | req for app links | Public (served in `/.well-known/` files) | Apple Developer membership; the app id; Play Console → App integrity | Update if the signing certificate changes |

### 1.7 Set by the platform (never set by hand)

| Name | Read by | Notes |
|---|---|---|
| `NODE_ENV`, `NEXT_RUNTIME` | several (`src/middleware.ts`, `src/instrumentation.ts`, ...) | Set by Node.js / Next.js |
| `VERCEL_ENV` | `src/lib/deployment.ts` | Set by Vercel. `production` turns off test-only overrides and demo mode. On another host nothing sets it, so set `NGF_DEPLOYMENT=production` there |
| `VERCEL_GIT_COMMIT_SHA`, `VERCEL_GIT_COMMIT_REF` | `src/app/api/health`, `src/lib/demo/build-stamp.ts` | Set by Vercel for git-based deployments; elsewhere use `NGF_BUILD_SHA` |
| `CI`, `VERCEL`, `VERCEL_URL`, `GITHUB_HEAD_REF`, `GITHUB_REF_NAME` | build stamp, tests | Set by the build platform |

### 1.8 Demo and private preview only (never on staging or production)

`DEMO_MODE`, `DEMO_ACCOUNT_EMAIL`, `DEMO_ACCOUNT_PASSWORD`, `DEMO_BIBLICAL_AI`, `PREVIEW_VERSION`,
`PREVIEW_ANTHROPIC_API_KEY`, `PREVIEW_LIVE_AI`, `PREVIEW_LIVE_AI_USER_ID`, `PREVIEW_FOUNDER_AI_MAX_USD`, `PREVIEW_BUILD_COMMIT`,
`PREVIEW_BUILD_BRANCH`, `PREVIEW_BUILD_TIME`, `PREVIEW_BUILD_MODIFIED`.

These are read by `src/lib/demo/`, `src/server/demo.ts` and `scripts/preview/`. The demo refuses to run on a
production or real-money deployment. `PREVIEW_ANTHROPIC_API_KEY` is a **secret**: a GitHub Codespaces secret of the
founder's, revoked in the AI provider console. `DEMO_ACCOUNT_PASSWORD` is generated per demo database. The
`PREVIEW_BUILD_*` values are written into a demo build by the build itself.

### 1.9 Native builds and test tooling (never on the web host)

These are read when the iPhone and Android apps are built, when the browser tests run, or by a helper script. They
are not the website's environment variables.

| Name | Read by | Kind | Notes |
|---|---|---|---|
| `CAP_SERVER_URL` | `capacitor.config.ts` | Setting | The https address the native app loads. Set by `ios.yml` and `android-play.yml` for a store build; an address on a placeholder domain, or not https, stops the build |
| `CAP_MODE` | `capacitor.config.ts` | Setting | `standalone` builds the offline edition (test APK, compile-only iOS check). Never for TestFlight or a store build |
| `CAP_ALLOW_CLEARTEXT` | `capacitor.config.ts` | Setting | `true` allows an http:// address, for testing on a local device only. **Never** `true` in a store build |
| `CAP_APP_ID` | `capacitor.config.ts` (also section 1.6) | Public | The app's store identifier |
| `APP_LINKS_DOMAIN` | `scripts/native/app-links.mjs` | Setting | The plain host name universal links and App Links are set up for. Unset: the script changes nothing |
| `E2E_BASE_URL` | `playwright.config.ts` | Setting | The site the browser tests visit. Unset: they start the local build |
| `E2E_DEMO`, `E2E_DESKTOP`, `E2E_WEBKIT`, `CHROMIUM` | `playwright.config.ts` | Setting | Choose the demo specs, the wide-window and WebKit projects, and a preinstalled Chromium |
| `E2E_VERCEL_BYPASS` | `playwright.config.ts` (sent as Vercel's protection-bypass header) | **Secret** | Lets the browser tests reach a protected Vercel preview. `demo-preview.yml` creates a temporary automation bypass through the Vercel API for one test run, masks it in the log and revokes it straight after. If one is left behind, revoke it in the Vercel project's deployment-protection settings. Never set it for a test run against production |
| `ANTHROPIC_AUTH_TOKEN` | `scripts/ai-eval/`, `scripts/eval/` (they **remove** it from their environment) | **Secret** (a provider credential name) | Never set it. The evaluation scripts delete it on purpose, so the app under test can reach the provider only through their local budget-capped proxy (which holds `AI_EVAL_ANTHROPIC_API_KEY`) |

### 1.10 Scripts only (listed commented-out in `.env.example`; never on the web host)

| Name | Read by | Kind | Notes |
|---|---|---|---|
| `DEMO_SEED_ALLOW_REMOTE`, `DEMO_CREDENTIALS_FILE` | `scripts/demo/seed-demo.ts` | Setting | The seed refuses a database that is not local unless the first is `true` (staging previews only, never production). The second names the git-ignored file the sample sign-in is written to |
| `ALLOW_REMOTE_LOAD_TEST`, `LOAD_SUPABASE_URL` | `scripts/perf/` | Setting | Load tests refuse anything but localhost unless the first is `1` (a staging project, never production) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | `scripts/ops/ai-cost-report.ts`, `scripts/ops/encrypt-memories.ts` | Setting / Public | Fall back to the `NEXT_PUBLIC_` names when unset |
| `PREVIEW_PORT`, `PREVIEW_APP_PORT`, `PREVIEW_DB_PORT`, `PREVIEW_PUBLIC_ORIGIN`, `PREVIEW_AUTO_ENTER`, `PREVIEW_STATUS_FILE` | `scripts/preview/` | Setting | The Codespaces preview front door; its start-up sets them |
| `AI_EVAL_ANTHROPIC_API_KEY` | `scripts/ai-eval/`, `scripts/eval/` | **Secret** (costs money) | Paid evaluations only, from a protected GitHub environment, each stage under its own spending cap. Never a file |
| `AI_EVAL_UPSTREAM`, `BIBLICAL_AI_EVAL_BUDGET_USD`, `BIBLICAL_AI_EVAL_DIR`, `BIBLICAL_AI_EVAL_REPORT` | `scripts/ai-eval/`, `scripts/eval/` | Setting | Evaluation proxy target, the Biblical AI evaluation's own budget and its output paths |

## 2. GitHub Actions: secrets and variables by workflow

Each workflow's secrets live in **its own GitHub environment**, not as repository secrets (private-repository
preparation, 11 December 2026; `tests/unit/release-workflows.test.ts` enforces it for the existing release workflows).
GitHub also passes repository and organization secrets to a job that runs in an environment, whenever the environment
has no secret of that name. So `DEPLOY_DATABASE_URL`, `DEPLOY_HOOK_URL` and `READINESS_TOKEN` must **never** be
created as repository or organization secrets: staging would then read production's value, or the reverse. A workflow
cannot see where a secret came from, so this rule is kept by people (`DEPLOY_RUNBOOK.md` section 9). What the deploy
workflow does check is that the target's environment exists with required reviewers before it reads any secret.

| Name | Kind | Where it is set | Read by | Issued by | Rotation |
|---|---|---|---|---|---|
| `DEPLOY_WEB_ENABLED` | Variable | Repository variable | `deploy-web.yml` (both jobs; anything but `true` skips them) | Owner, with a professional | Delete it to switch the deploy workflow off at once |
| `DEPLOY_DATABASE_URL` | **Secret** | Environments `staging` and `production`, separately | `deploy-web.yml` (migrate and verify steps only) | Supabase → Connect → connection string (session pooler) with the database password | Reset the database password in Supabase, then update both the environment secret and the owner's password manager |
| `DEPLOY_HOOK_URL` | **Secret** | Environments `staging` and `production` | `deploy-web.yml` (placeholder deploy step only) | The host's deploy-hook page (host not decided) | Delete and recreate the hook at the host, then replace the secret |
| `READINESS_TOKEN` | **Secret** | Environments `staging` and `production` (optional) | `deploy-web.yml` (readiness details) | The same value as the deployed app's `READINESS_TOKEN` | Change on the host and here together |
| `DEPLOY_SITE_URL` | Variable | Environments `staging` and `production` | `deploy-web.yml` | The target site's https address | — |
| `DEPLOY_HOOK_BRANCH` | Variable | Environments `staging` and `production` | `deploy-web.yml` | The branch the host's deploy hook builds | — |
| `LEGAL_TERMS_URL`, `LEGAL_PRIVACY_URL` | Variable (optional) | Repository variables | `deploy-web.yml` (check job, production only: the legal-texts check) | Equal to the host's settings of the same names (section 1.5), once counsel-reviewed documents are published | — |
| `DEPLOY_MEMBER_AI` | Variable (optional) | Environments `staging` and `production` | `deploy-web.yml` (verify step: `off`, `on` or `any`; absent means `off`) | Kept equal to the host's `READINESS_MEMBER_AI`; set to `on` only after the owner opens AI to members | — |
| `CRON_SECRET` | **Secret** | Environment `billing` | `billing-reconcile.yml` | The deployed app's `CRON_SECRET` | See section 1.4 |
| `BILLING_RECONCILE_URL` | Variable | Repository variable | `billing-reconcile.yml` (absent: the job is skipped) | The deployed app's https address | — |
| `TF_APPLE_TEAM_ID`, `TF_ASC_KEY_ID`, `TF_ASC_ISSUER_ID`, `TF_ASC_KEY_P8` | **Secret** (the key file is the sensitive one) | Environment `testflight` | `ios.yml` (TestFlight job only) | Apple Developer; App Store Connect → Users and Access → Integrations | Revoke the API key in App Store Connect, create a new one, replace the secrets |
| `ANDROID_UPLOAD_KEYSTORE_BASE64`, `ANDROID_UPLOAD_KEYSTORE_PASSWORD`, `ANDROID_UPLOAD_KEY_ALIAS`, `ANDROID_UPLOAD_KEY_PASSWORD` | **Secret** | Environment `android-release` | `android-play.yml` | Owner-generated upload key | A lost or leaked upload key is reset through Play Console support (Play App Signing keeps the app signing key) |
| `DEMO_SUPABASE_URL`, `DEMO_SUPABASE_ANON_KEY`, `DEMO_SUPABASE_SERVICE_ROLE_KEY`, `DEMO_SUPABASE_DB_URL` | Secret (the service-role key and database URL are the sensitive ones) | Environment `demo-preview` | `demo-preview.yml` | The separate demo Supabase project | Rotate in that project |
| `VERCEL_TOKEN`, `VERCEL_SCOPE` | **Secret** (token); setting (scope) | Environment `demo-preview` | `demo-preview.yml` | Vercel → Account → Tokens | Revoke in Vercel, create a new one with an expiry |
| `ANTHROPIC_API_KEY` | **Secret** (costs money) | Environment `biblical-ai-eval` | `phase5-live-eval.yml` (passed to the step as `AI_EVAL_ANTHROPIC_API_KEY`); `biblical-ai-eval.yml` (retired, never runs) | AI provider console; a separate key with its own spending limit | Revoke in the provider console |

## 3. Operator scripts (run on a person's own computer)

These are read by scripts a person runs by hand. They are never set on the host. Connection strings carry a
database password, so read them without echoing them (`DATABASE_VERIFICATION.md` step 1).

| Name | Read by | Kind |
|---|---|---|
| `DB_URL` | `npm run db:verify` | **Secret** when it points at a hosted database |
| `SOURCE_DATABASE_URL`, `TARGET_DATABASE_URL`, `VERIFY_DATABASE_URL` | `scripts/ops/backup-database.sh`, `restore-database.sh`, `restore-rehearsal.sh` | **Secret** |
| `DEST_SUPABASE_URL`, `DEST_SUPABASE_SERVICE_ROLE_KEY` | `scripts/ops/copy-photos.sh`, `restore-rehearsal.sh` | **Secret** (service-role key) |
| `NGF_BACKUP_AGE_RECIPIENT`, `NGF_BACKUP_GPG_RECIPIENT`, `NGF_BACKUP_AGE_IDENTITY_FILE`, `NGF_BACKUP_DIR`, `NGF_CONFIRM_REMOTE_HOST`, `NGF_PG_CLIENT_IMAGE`, `NGF_REHEARSAL_SOURCE_URL`, `NGF_REHEARSAL_ADMIN_URL`, `NGF_REHEARSAL_STORAGE_URL` | `scripts/ops/*.sh` | Settings. The recipient is a public key. The identity file is the **private** key: keep it offline, never in the repository |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `MEMORY_ENCRYPTION_KEY` | `scripts/ops/encrypt-memories.ts` | **Secret** |
| `AI_EVAL_ANTHROPIC_API_KEY` | `scripts/ai-eval/`, `scripts/eval/` (paid evaluations; owner approval only) | **Secret** |

## 4. Local Supabase CLI (`supabase/config.toml`)

`OPENAI_API_KEY`, `SENDGRID_API_KEY`, `SUPABASE_AUTH_SMS_TWILIO_AUTH_TOKEN`, `SUPABASE_AUTH_EXTERNAL_APPLE_SECRET`,
`SECRET_VALUE`, `S3_HOST`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`. These are the CLI template's placeholders for
the **local** stack only. The features behind them are disabled or commented out, and none is needed. Hosted
projects take their settings from the Supabase dashboard.

## 5. Keeping this list right

- When a new environment variable is added, add it to `.env.example` (`tests/unit/env-example.test.ts`) **and** here
  (`tests/unit/deploy-workflow.test.ts`).
- When a workflow reads a new secret or variable, list it in section 2 with its environment.
- Keep a private record of *which* names are set in each place and when each was last rotated. Never record the
  values (`RELEASE_ROLLBACK_AND_INCIDENTS.md` section 4).
- A leaked secret: rotate it where it was issued, then follow `RELEASE_ROLLBACK_AND_INCIDENTS.md` section 5.
