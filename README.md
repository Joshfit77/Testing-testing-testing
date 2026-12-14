# Narrow Gate Fitness

**ROOTED IN FAITH. BUILT FOR STRENGTH.**

A premium black-and-gold Christian fitness app: training programs and a workout logger, running with GPS, nutrition
tracking, sleep and recovery, progress analytics, an AI fitness coach, and a Faith section with a Bible reader, prayer
journal, reading journeys and the Narrow Gate Biblical AI. It is inspired by Matthew 7:13–14. The Christian identity is
part of the app for every member (there is no faith on/off setting since migration `20261202000103`).

One codebase ships three ways:

| Target | How |
| --- | --- |
| **Web + installable PWA** | Next.js app with manifest, icons, service worker and offline pages |
| **iOS (App Store)** | Capacitor shell in `ios/` (Swift Package Manager; open in Xcode) |
| **Android (Google Play)** | Capacitor shell in `android/` (open in Android Studio) |

## For reviewers: where things stand (10 December 2026)

- **Engineering handoff (start here):** [docs/engineering-handoff/](./docs/engineering-handoff/README.md): executive
  summary, architecture, feature inventory, security audit, AI systems, testing, production readiness, known issues,
  technical debt, developer setup and the consultation agenda.
- **Latest code:** `main` was brought up to date from the development branch (`claude/narrow-gate-biblical-ai`, mirrored
  by `claude/sharp-cray-8y0uuv`) on 10 December 2026 by merge commit `d22dd87e`. The audit behind that is
  `docs/production-consolidation/MAIN_CONSOLIDATION_2026-12-10.md`.
- **Not launched.** No production deployment, live payments are not activated, and public AI is off.
- **Switched off by feature flags until the owner approves** (seeded `false` in the migrations): `ai_coach_public` (live
  AI for members; until it is on only accounts on the admin "live AI tester" list get real AI answers), `biblical_ai`,
  `meal_photo`, `friends_challenges`, `accountability_partners`, `coach_feedback`.
- **AI evaluation (Phase 5)** is in progress and has a written spending cap. Acceptance targets:
  `docs/phase-5/ACCEPTANCE-TARGETS.md`. Current state, limitations and next steps: `docs/phase-5/HANDOFF-2026-12-12.md`.
- **Current status and known limitations:** [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md).
- **Working rules for automated contributors:** [CLAUDE.md](./CLAUDE.md).

## Features

Navigation: five tabs, **Home · Train · Nutrition · Faith · You** (`src/components/shell/nav-config.ts`). Running sits
under Train; My Progress, the AI Coach and Friends sit under You.

- **Home**: today's workout with Start/Resume, weekly activity, nutrition summary, streaks, Scripture card, training
  calendar (`/calendar`) and the onboarding plan summary (`/plan`).
- **Auth and account**: Supabase email/password sign-up with confirmation, password reset, secure cookie sessions with a
  maximum age, admin MFA (`/admin/mfa`), JSON data export and account deletion (with storage and native-journal cleanup).
- **Onboarding**: adults only (18+). A welcome screen and 8 steps (`src/lib/domain/onboarding.ts`): goal, body (sex is
  Male or Female for calorie maths), activity, experience, schedule and equipment, diet, and an information screen about
  the Faith section. It saves a bodyweight entry, sets a calorie budget (labelled an estimate), builds and activates a
  personal starter program and shows a "Your plan is ready" summary at `/plan`.
- **Training**: 217 exercises (instructions, form cues, common mistakes, alternatives, an animated 2D demonstration for
  every move). 64 programs in the library (74 in the catalog including 10 retired), grouped by seven disciplines
  (`src/lib/domain/disciplines.ts`), all on Plus or Pro; Free members train on their personal starter program and up to
  5 saved workouts. Evidence and audit: `docs/PROGRAM_RESEARCH.md`; `npx tsx scripts/audit-programs.ts [slug]` prints a
  program's weekly sets per muscle, lift frequency and session length.
- **Animated exercise demos**: a canvas mannequin engine with no React/Node dependencies (`src/lib/exercise-motion/`,
  definitions in `src/data/exercise-motions.ts`), with controls and reduced-motion support. Illustrations, not filmed
  video; an uploaded video takes priority. 2D only.
- **Build my program**: a guided builder for 12 program types (strength, powerlifting, bench/deadlift/squat
  specialization, MMA, cardio, bodybuilding, show prep, strongman, speed, agility) that uses the member's lifts, schedule
  and equipment to create a periodized plan with working weights, deloads and peaking.
- **Workout logger**: weights, reps, RPE, timed sets, rest timer, pause/resume, substitutions, skip-for-pain, notes and an
  idempotent finish. Several unfinished workouts are kept as versioned drafts on the device and the server, with conflict
  handling across devices.
- **Running**: live GPS recording (Pro), route maps (MapLibre, OpenFreeMap tiles), splits, treadmill and manual entry,
  history and records (`/run`, `src/lib/run/`). A native run journal keeps the track while the WebView is suspended.
- **History, PRs and progress**: edit or delete past workouts with PRs recalculated; bodyweight, frequency, volume, e1RM,
  calorie and macro trends; Body Map, Body Scan and weekly progress reports (Pro); progress photos.
- **Achievements**: 20 achievement badges and 27 rank badges (nine ranks in each of three categories), stored as permanent
  awards (`src/lib/domain/achievements.ts`, `awards.ts`, `/progress/badges`).
- **Sleep and recovery**: sleep logging, score, debt, schedule and alarm, consent-gated readiness check-ins, Apple Health /
  Health Connect import, mobility and recovery routines (`/progress/sleep`, `src/lib/domain/sleep-*.ts`).
- **Nutrition**: a nutrition dashboard, food diary (Goal − Food + Exercise = Remaining), exact amounts and units, the
  bundled USDA FoodData Central SR Legacy database (7,448 foods in 24 groups; works without an API key), 94 common foods,
  barcode scanning (Open Food Facts, labelled community data), custom foods, saved meals, recipes, meal planner, meal prep,
  grocery lists, water and 13 diet styles. **Food IQ**: a 0–100 food quality score with additive evidence, an
  ingredient-label checker, product pages and food comparison (`src/lib/food-iq.ts`, `docs/FOOD_IQ_METHOD.md`).
  **Meal photo** (Pro, flag `meal_photo`, off): estimate a meal from a photo for the member to correct and confirm.
- **Supplements** (every plan): 24 supplements with purpose, dose, timing, evidence rating and cautions, and a daily stack.
- **Steps**: daily goal, 7- and 30-day charts, manual entry and Apple Health / Health Connect sync in the native apps.
- **AI Coach** (Pro): a streaming coach (`src/lib/coach/`, `src/server/services/`) with a cached knowledge base, a compact
  context from the member's own data, 13 read-only tools and 9 proposal tools whose changes apply only when the member taps
  Confirm, coach memory (`/coach/memory`) and program generation with deterministic checks. A smaller model answers most
  requests and a larger one handles plans and complex questions (`src/lib/coach/routing.ts`; overridable with
  `COACH_MODEL_FAST` / `COACH_MODEL_SMART`). Layered server-side safety: a crisis and medical-emergency screen that runs
  before the model, careful replies for eating-disorder signs, minors and pregnancy, prompt-injection defences for stored
  member text, and output checks for invented member data.
- **Faith**: Berean Standard Bible (public domain) reader with search, history, saved verses, red-letter text and
  original-language word studies; reading journeys, memory verses, studies, a private prayer journal, practices and
  reminders, the "40 Days Through the Narrow Gate" challenge, and an offline Bible page (`public/bible-offline.html`).
- **Narrow Gate Biblical AI** (flag `biblical_ai`, off; its pages return 404 while off): a Scripture study assistant at
  `/faith/biblical-ai` with BSB retrieval (lexical, reference, topic and original-language search, a passage planner),
  deterministic BSB quotation checks and repair, a safety check and crisis handling, saved answers and study plans.
  Framework, readiness gates and evaluations: `docs/biblical-ai/`. The earlier AI Bible helper was retired (E-13b): `/faith/ask` sends
  questions on to Biblical AI and keeps a member's earlier helper conversations readable.
- **Friends and accountability** (flags `friends_challenges` and `accountability_partners`, both off).
- **Subscriptions**: Free and Pro All Access ($24.99/month or $149.99/year); legacy Plus ($11.99/month, no AI) is kept
  only for existing subscribers. Pro prices are fixed in code (`APPROVED_PRO_PRICE_CENTS`). Web: Stripe Checkout, Billing
  Portal and signature-verified idempotent webhooks with outage-aware replay. iPhone/Android: App Store and Google Play
  through RevenueCat (`/api/revenuecat/webhook`), off until configured. Pro includes 150 AI requests a month, of which at
  most 10 use the larger model. Details: `docs/MEMBERSHIPS.md`, `docs/MOBILE_BILLING.md`.
- **AI cost and safety controls**: fail-closed kill switches (`ai_coach`, `ai_plan_generation`), per-member monthly
  allowances reserved in the database before each call, an app-wide daily and monthly budget with an emergency stop,
  concurrency limits and alerts (`src/server/services/ai-budget.ts`; admin pages `/admin/ai-budget`, `/admin/ai-costs`,
  `/admin/ai-live`).
- **Reminders**: optional Faith, workout, food, water and recovery reminders delivered as local notifications by the
  native apps (`docs/NOTIFICATIONS.md`).
- **Admin**: role-protected pages (MFA required) for exercises, programs, categories, content, subscriptions, feature
  flags, AI budget and live testers, aggregate metrics and an audit log. No access to members' health or journal data.
- **Security**: Postgres Row Level Security on every table, Zod validation on every input, no secrets in client bundles,
  same-origin checks on cookie-authenticated API routes, member-written text marked as untrusted data in AI prompts, and
  structured error logging that excludes private data. Security reviews: `docs/security/`.

## Tech stack

Next.js 15 (App Router) · React 19 · TypeScript 6 (strict) · Tailwind CSS 4 · Radix-based components · Supabase
(Postgres 17, Auth, Storage; 101 migrations) · Stripe · RevenueCat · Anthropic SDK · MapLibre GL · Recharts · Zod ·
Capacitor 8 · Vitest 5 · Playwright. Node 22.x (`.nvmrc`).

## Quick start

```bash
npm run setup               # scripts/dev-setup.sh: dependencies, local Supabase (Docker), migrations, DB checks, .env.local
npm run dev                 # http://localhost:3000
```

Or step by step:

```bash
npm install
npx supabase start          # local Postgres/Auth/Storage (requires Docker)
npx supabase db reset       # applies migrations + seed (exercises, programs, content)
cp .env.example .env.local  # fill in the values printed by `supabase start`
npm run dev
```

Confirmation and reset emails go to the local Mailpit inbox at http://127.0.0.1:54324. A demo mode with sample data and
scripted (simulated, clearly labelled) AI answers runs with `npm run demo`; a private preview in GitHub Codespaces is
described in `docs/PREVIEW.md`.

Full instructions (Stripe, AI, food search, admin bootstrap, deployment, native builds) are in **[SETUP.md](./SETUP.md)**.
The mobile API boundary is described in **[API.md](./API.md)**.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run setup` / `verify` | One-command local setup / full local verification (`scripts/verify.sh`) |
| `npm run dev` / `build` / `start` | Next.js (`predev`/`prebuild`/`postinstall` apply `scripts/react-hydration-replay-fix.mjs`) |
| `npm run lint` / `typecheck` | ESLint / `tsc --noEmit` |
| `npm test` / `test:unit` | Unit tests (domain logic, data integrity, AI safety screens, evaluation tooling) |
| `npm run test:integration` | Real-database tests (RLS isolation, billing, entitlements, AI limits and budgets). Needs local Supabase |
| `npm run test:e2e` / `test:e2e:mocked` | Playwright journeys (needs the app and local Supabase) / with a mocked AI API |
| `npm run db:start` / `db:reset` / `db:verify` | Local database start, reset, and schema/RLS verification SQL |
| `npm run demo` / `demo:seed` / `demo:reset` | Demo mode with sample members |
| `npm run seed:generate` | Regenerate `supabase/seed.sql` from `src/data/*` |
| `npm run icons` | Re-render PWA and native icons and splash screens |
| `npm run cap:sync` / `cap:ios` / `cap:android` / `native:app-links` | Native projects and app links |

## CI and workflows (`.github/workflows/`)

`ci.yml` (typecheck, lint, unit, build, integration on local Supabase, gitleaks and `npm audit`; on pushes to `main` and
`release/**`, pull requests and manual runs), `ios.yml`, `android-apk.yml`, `android-play.yml` (never uploads),
`preview-check.yml` and `preview-codespace-check.yml` (private preview), `demo-preview.yml`, `billing-reconcile.yml`
(dormant until configured), `food-db.yml`, `bsb-text.yml`, `phase5-live-eval.yml` (paid AI evaluation; runs only from
an approved request file on one development branch, within a written cap) and `biblical-ai-eval.yml` (retired).

## Project layout

```
src/
  app/                 routes (App Router): (auth), (app) pages, api/, legal/
  components/          UI primitives (ui/), shell, charts, feature components
  data/                exercise, program, food and content catalog (source of truth for the seed)
  lib/domain/          pure, unit-tested logic (units, PRs, streaks, nutrition, plans, generator, workout reducer, sleep)
  lib/coach/           AI coach: knowledge, prompt, tools, routing, safety screen
  lib/biblical-ai/     Biblical AI: configuration, retrieval, checks
  lib/exercise-motion/ 2D exercise animation engine
  lib/validation/      Zod schemas (forms, API, AI output)
  server/              server-only: auth guards, services, server actions, Stripe, AI, rate limiting, flags
supabase/              migrations (schema, RLS, storage) and generated seed
ios/, android/         Capacitor native projects (including the native run journal plugin)
tests/                 unit/ and integration/ tests, evaluation fixtures
e2e/                   Playwright specs
scripts/               setup, verification, data builds, AI evaluation harnesses (scripts/ai-eval, scripts/eval)
docs/                  specifications, audits, phase reports, legal drafts, operations runbooks
```

## Disclaimer

Narrow Gate Fitness provides general fitness information. It is not medical advice, diagnosis or treatment. The privacy
policy and terms are drafts awaiting legal review (`docs/legal/`).
