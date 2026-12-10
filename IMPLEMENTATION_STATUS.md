# Implementation status

_Last updated: 10 December 2026, for the consolidation of `main` before the outside engineering review. The previous
version of this file (last updated 21 October 2026) is kept unchanged as
[`docs/history/IMPLEMENTATION_STATUS-2026-10-21.md`](docs/history/IMPLEMENTATION_STATUS-2026-10-21.md); its counts and
"next steps" are out of date._

This file separates what is **built and verified here**, what is **built but switched off or unverified on a device or
against live services**, and what is **not done**. Area-by-area detail lives in the reports it links to.

## Verification (10 December 2026, local, no paid services)

Run against a full local Supabase stack (Postgres 17, Auth, PostgREST, Storage, Mailpit). Results of the run for this
consolidation are recorded in `docs/production-consolidation/MAIN_CONSOLIDATION_2026-12-10.md` (section "Test results").

- `npm run typecheck` (strict TypeScript) and `npm run lint`
- `npm run test:unit`: about 470 files and 8,900 tests (domain logic, catalog and Scripture integrity, AI safety
  screens, prompt assembly, evaluation tooling)
- `npm run test:integration`: about 140 files against the real database (RLS isolation, billing and entitlements,
  AI allowances, budgets and concurrency, consent, deletion, conversation history and isolation)
- Secrets scan of the whole history with gitleaks (`.gitleaks.toml`, `.gitleaksignore`)
- Playwright e2e journeys exist in `e2e/` and are not part of CI (`ci.yml` runs typecheck, lint, unit, build,
  integration, gitleaks and `npm audit`)

## Status by area

| Area | Status | Notes and where to read more |
| --- | --- | --- |
| Shell, navigation, design system | Built, tested | Tabs Home · Train · Nutrition · Faith · You (`src/components/shell/nav-config.ts`); `docs/design/` |
| Auth, sessions, admin MFA, export, deletion | Built, tested | `docs/security/`, `docs/launch-readiness/` |
| Onboarding (18+, 8 steps) and starter program | Built, tested | `src/lib/domain/onboarding.ts`; sex is Male or Female for new answers (migration `20261202000103`) |
| Training: 217 exercises, 64 listed programs, builder, logger, drafts | Built, tested | Programs are Plus or Pro; not reviewed by a qualified coach. `docs/PROGRAM_RESEARCH.md`, `docs/programs/` |
| 2D exercise animations | Built, tested | `docs/animation/`; 2D only, permanently |
| Running and GPS, native run journal | Built, browser-tested | Background recording needs device verification: `docs/GPS_BACKGROUND_IPHONE.md` |
| Progress, Body Map, Body Scan, weekly reports, achievements | Built, tested | `docs/premium-ux/` |
| Sleep and recovery, Health import | Built, tested | Health import needs device verification |
| Nutrition, food diary, USDA database, barcode, Food IQ, recipes, planner | Built, tested | `docs/FOOD_IQ_METHOD.md`; barcode not tested with a real camera |
| Meal photo | Built, **off** (`meal_photo`) | Pending IP review: `docs/premium-ux/` |
| Faith: Bible reader, journeys, prayer journal, practices, reminders, 40-day challenge | Built, tested | BSB text verified by `tests/unit/scripture.test.ts`; `docs/SCRIPTURE.md`, `docs/faith/` |
| AI Fitness Coach | Built; **live only for accounts on the admin live-AI tester list** (`ai_coach_public` off) | Phase 5 evaluation in progress: `docs/phase-5/` |
| Narrow Gate Biblical AI | Built, **off** (`biblical_ai`) | Off for members until theological review and answer-quality targets are met: `docs/biblical-ai/READINESS.md` |
| AI cost controls (allowances, app-wide budget, kill switches, emergency stop) | Built, integration-tested | `docs/phase-5/ECONOMICS-UPDATE-2026-12-09.md` |
| Friends, challenges, accountability partners | Built, **off** | `docs/friends/` |
| Subscriptions: Stripe (web), RevenueCat (stores) | Built, webhook and entitlement logic tested with signed synthetic events | **Not run against live Stripe or the stores.** Live payments are not activated. `docs/production-consolidation/PAYMENT_VERIFICATION.md` |
| Admin (catalog, flags, subscriptions, AI budget, live testers, audit log) | Built, RLS tested | UI verified by typecheck and build |
| PWA, iOS and Android shells | Built | iOS and Android CI workflows exist; device checklists in `docs/device-testing/` |
| Private preview (Codespaces, demo mode, simulated AI labelled as simulated) | Built, tested | `docs/PREVIEW.md` |
| Legal pages | Drafts | Awaiting counsel: `docs/legal/` |

## Known limitations & decisions

1. **Not launched.** No production deployment; live payments, public AI, the Biblical AI, meal photo and Friends are
   off. The Phase 5 AI evaluation is not complete (`docs/phase-5/HANDOFF-2026-12-12.md`).
2. **No streamed sections (no `loading.tsx`, no server `<Suspense>`).** On Next 15.5, when a screen has a route-level
   `loading.tsx` or a `<Suspense>` around a server component whose data arrives after the page frame, a later in-place
   update of that screen is never applied (`router.refresh()`, a server action calling `revalidatePath`, the Home date
   roll-over, pull-to-refresh). A minimal project reproduces it 12 times out of 12; the same project on Next 16 does
   not. Every `loading.tsx` and the Home reminders `<Suspense>` were removed (2026-12-01); navigation shows the global
   progress bar. `tests/unit/no-streamed-sections.test.ts` keeps them out; `PageSkeleton` is kept for Next 16. One-click
   mutations use `ActionButton` (action + `router.refresh()`), and actions call `router.refresh()` from the client
   instead of `revalidatePath`.
3. **Burst rate limits** use a shared limiter in the database; a per-instance in-memory limiter is only the fallback
   when the shared one can't be reached (`src/server/rate-limit.ts`). Monthly AI allowances are reserved in the database.
4. **Scripture** is the Berean Standard Bible (public domain), checked verse by verse against the official text.
5. **Exercise media.** No filmed videos are bundled; every exercise has an in-app 2D animated demonstration. Admins can
   attach licensed video links.
6. **Nutrition estimates** (Mifflin-St Jeor with activity and pace, with calorie floors) are always labelled estimates.
7. **Offline.** An in-progress workout and the run journal keep working offline and sync later; other pages need a
   connection (offline page shown). The Bible has an offline page. Details: `docs/DATA.md`.
8. **Product decision open:** the Biblical AI's built-in limits give Free members 3 questions a day
   (`src/lib/biblical-ai/config.ts`), while the plan definitions say Free has no generative AI
   (`src/lib/domain/plans.ts`). Both are inactive while `biblical_ai` is off; the founder decides before it is enabled.
9. **No program is free.** All 64 listed programs are Plus or Pro; Free members get their personal starter program
   and saved workouts.

## Where to start

`README.md` (overview, quick start), `CLAUDE.md` (rules for automated contributors), `docs/phase-5/HANDOFF-2026-12-12.md`
(engineering handoff for the AI work), `docs/MASTER-ENGINEERING-ROADMAP.md` (the whole app),
`docs/production-consolidation/EXTERNAL_DEVELOPER_SCOPE.md` (work suited to an outside engineer).
