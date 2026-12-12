# Environment variables

Names only. No values are kept in this repository. `.env.example` lists the usual ones; this table also lists every variable the code reads that `.env.example` does not, found by searching `src/` and `scripts/` for `process.env`. Re-run that search when adding a variable.

- **Secret**: set only in the hosting provider or a protected GitHub environment. Never in a `NEXT_PUBLIC_` name, never committed.
- **Public**: built into the browser bundle; anyone can read it.
- **Server setting**: not secret, but changes behaviour (switches, limits, URLs).

Local development needs only the local Supabase values written by `npx supabase status` (see DEVELOPER_SETUP.md). The demo account variables are for the local and preview demo only.

| Variable | Kind | In .env.example | Read in |
|---|---|---|---|
| `AI_BUDGET_ALERT_WEBHOOK_URL` | Secret (server only) | yes | `server/services/ai-budget.ts` |
| `AI_CHAT_RETENTION_DAYS` | Server setting | yes | `server/services/ai-retention.ts` |
| `AI_LIVE_GATE` | Server setting | yes | `app/page.tsx`, `server/services/ai-live-testers.ts` |
| `AI_RATE_LIMIT_PER_MINUTE` | Server setting | yes | `scripts/ai-eval/fitness-eval.ts`, `scripts/ai-eval/run.ts` |
| `ANTHROPIC_API_KEY` | Secret (server only) | yes | `scripts/ai-eval/fitness-eval.ts`, `scripts/ai-eval/run.ts` |
| `ANTHROPIC_BASE_URL` | Server setting | yes | `scripts/ai-eval/fitness-eval.ts`, `scripts/ai-eval/run-proxy.ts` |
| `AUTH_RATE_LIMIT_SCALE` | Secret (server only) | yes | (scripts or config only) |
| `BIBLE_AI_MODEL` | Server setting | yes | `server/services/bible-ai.ts` |
| `COACH_MODEL_FAST` | Server setting | yes | (scripts or config only) |
| `COACH_MODEL_SMART` | Server setting | yes | (scripts or config only) |
| `CRON_SECRET` | Secret (server only) | yes | `scripts/ops/activation-check.mjs`, `server/env.ts` |
| `DEMO_ACCOUNT_EMAIL` | Server setting | yes | `scripts/demo/seed-demo.ts`, `scripts/preview/lib.sh` |
| `DEMO_ACCOUNT_PASSWORD` | Secret (server only) | yes | `scripts/demo/seed-demo.ts`, `scripts/preview/lib.sh` |
| `ERROR_REPORTING` | Server setting | yes | `app/api/client-errors/route.ts` |
| `FOOD_IQ_SCORE` | Server setting | yes | (scripts or config only) |
| `FOUNDER_USER_IDS` | Server setting | yes | `server/actions/biblical-ai.ts` |
| `LEGAL_PRIVACY_URL` | Server setting | yes | `server/services/store-billing.ts` |
| `LEGAL_REACCEPT_REQUIRED` | Server setting | yes | `server/legal.ts` |
| `LEGAL_TERMS_URL` | Server setting | yes | `server/services/store-billing.ts` |
| `LOG_ID_SALT` | Secret (server only) | yes | `server/log.ts` |
| `MEMORY_ENCRYPTION_KEY` | Secret (server only) | yes | `scripts/ops/encrypt-memories.ts`, `server/crypto/memory-crypto.ts` |
| `NEXT_PUBLIC_ERROR_REPORTING` | Public (shipped to the browser) | yes | `lib/error-report.ts` |
| `NEXT_PUBLIC_MAP_STYLE_URL` | Public (shipped to the browser) | yes | `lib/domain/map-style.ts`, `lib/env.ts` |
| `NEXT_PUBLIC_MAP_TILE_ATTRIBUTION` | Public (shipped to the browser) | yes | `lib/domain/map-tiles.ts` |
| `NEXT_PUBLIC_MAP_TILE_MAX_ZOOM` | Public (shipped to the browser) | yes | `lib/domain/map-tiles.ts` |
| `NEXT_PUBLIC_MAP_TILE_URL` | Public (shipped to the browser) | yes | `lib/domain/map-tiles.ts` |
| `NEXT_PUBLIC_SITE_URL` | Public (shipped to the browser) | yes | `lib/env.ts`, `middleware.ts` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public (shipped to the browser) | yes | `scripts/ai-eval/fitness-eval.ts`, `scripts/ai-eval/prompt-sizes.ts` |
| `NEXT_PUBLIC_SUPABASE_URL` | Public (shipped to the browser) | yes | `scripts/ai-eval/fitness-eval.ts`, `scripts/ai-eval/prompt-sizes.ts` |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Public (shipped to the browser) | yes | `lib/env.ts` |
| `NGF_BUILD_SHA` | Server setting | yes | `app/api/health/ready/route.ts`, `app/api/health/route.ts` |
| `OFF_API_BASE_URL` | Server setting | yes | `server/test-overrides.ts` |
| `PLAN_FREE_TEMPLATE_LIMIT` | Server setting | yes | (scripts or config only) |
| `PLAN_PLUS_PRICE_CENTS` | Server setting | yes | (scripts or config only) |
| `PLAN_PRO_AI_MONTHLY_LIMIT` | Server setting | yes | (scripts or config only) |
| `PLAN_PRO_AI_PLAN_MONTHLY_LIMIT` | Server setting | yes | (scripts or config only) |
| `PLAN_PRO_AI_SMART_MONTHLY_LIMIT` | Server setting | yes | (scripts or config only) |
| `PREVIEW_BUILD_BRANCH` | Server setting | yes | `lib/demo/build-info.ts` |
| `PREVIEW_BUILD_COMMIT` | Server setting | yes | `lib/demo/build-info.ts` |
| `PREVIEW_BUILD_MODIFIED` | Server setting | yes | `lib/demo/build-info.ts` |
| `PREVIEW_BUILD_TIME` | Server setting | yes | `lib/demo/build-info.ts` |
| `PREVIEW_VERSION` | Server setting | yes | `scripts/preview/front-door.mjs`, `app/(app)/preview-guide/page.tsx` |
| `PUBLIC_API_V1` | Server setting | yes | `server/api-response.ts` |
| `READINESS_JOBS` | Server setting | yes | `server/services/readiness.ts` |
| `READINESS_MEMBER_AI` | Server setting | yes | `server/services/readiness.ts` |
| `READINESS_TOKEN` | Secret (server only) | yes | `app/api/health/ready/route.ts` |
| `REVENUECAT_ALLOW_SANDBOX` | Server setting | yes | `server/env.ts` |
| `REVENUECAT_ALLOW_TEST_STORE` | Server setting | yes | `server/env.ts` |
| `REVENUECAT_API_BASE_URL` | Server setting | yes | `server/env.ts` |
| `REVENUECAT_ENTITLEMENT_PLUS` | Server setting | yes | `server/env.ts` |
| `REVENUECAT_ENTITLEMENT_PRO` | Server setting | yes | `server/env.ts` |
| `REVENUECAT_PRODUCTS_PLUS_MONTHLY` | Server setting | yes | (scripts or config only) |
| `REVENUECAT_PRODUCTS_PLUS_YEARLY` | Server setting | yes | (scripts or config only) |
| `REVENUECAT_PRODUCTS_PRO_MONTHLY` | Server setting | yes | (scripts or config only) |
| `REVENUECAT_PRODUCTS_PRO_YEARLY` | Server setting | yes | (scripts or config only) |
| `REVENUECAT_PUBLIC_KEY_ANDROID` | Secret (server only) | yes | `server/env.ts` |
| `REVENUECAT_PUBLIC_KEY_IOS` | Secret (server only) | yes | `server/env.ts` |
| `REVENUECAT_SECRET_API_KEY` | Secret (server only) | yes | `server/env.ts` |
| `REVENUECAT_WEBHOOK_AUTH` | Secret (server only) | yes | `server/env.ts` |
| `SESSION_MAX_AGE_DAYS` | Server setting | yes | `app/api/maintenance/sessions/route.ts`, `lib/supabase/middleware.ts` |
| `STRIPE_ALLOW_PROMOTION_CODES` | Server setting | yes | `server/services/billing.ts` |
| `STRIPE_API_BASE_URL` | Server setting | yes | `server/services/billing.ts` |
| `STRIPE_LIVE_APPROVED` | Server setting | yes | `server/env.ts` |
| `STRIPE_PRICE_PLUS` | Server setting | yes | `server/env.ts` |
| `STRIPE_PRICE_PLUS_LEGACY` | Server setting | yes | `server/env.ts` |
| `STRIPE_PRICE_PLUS_YEARLY` | Server setting | yes | `server/env.ts` |
| `STRIPE_PRICE_PRO` | Server setting | yes | `server/env.ts` |
| `STRIPE_PRICE_PRO_LEGACY` | Server setting | yes | `server/env.ts` |
| `STRIPE_PRICE_PRO_YEARLY` | Server setting | yes | `server/env.ts` |
| `STRIPE_SECRET_KEY` | Secret (server only) | yes | `server/env.ts` |
| `STRIPE_WEBHOOK_SECRET` | Secret (server only) | yes | `server/env.ts` |
| `SUPABASE_INTERNAL_URL` | Server setting | yes | `lib/supabase/internal.ts` |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret (server only) | yes | `scripts/ai-eval/fitness-eval.ts`, `scripts/ai-eval/prompt-sizes.ts` |
| `USDA_FDC_API_KEY` | Secret (server only) | yes | `server/env.ts` |
| `VERCEL_GIT_COMMIT_SHA` | Server setting | yes | `app/api/health/ready/route.ts`, `app/api/health/route.ts` |
| `WEEKLY_REPORT_AI` | Server setting | yes | `server/services/weekly-reports.ts` |

## Gaps

None for the app. Every variable the app reads is in `.env.example`, most of them commented out with their safe
default. `.env.example` also lists, commented out, the variables only scripts read (demo seed, load tests, ops scripts,
the Codespaces preview front door and the paid evaluation runners), so none of them reach the hosting by accident.
Variables that are only command-line arguments to screenshot and media scripts (`BASE`, `OUT`, `ROUTES`, `PHONE_W` and
similar) are documented in those scripts and are not listed. `tests/unit/env-example.test.ts` checks the file; re-run
the `process.env` search when adding a variable.
