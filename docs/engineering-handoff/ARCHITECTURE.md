# Narrow Gate Fitness: Architecture

Prepared for the engineering review on 12 December 2026. Written from the code at commit `2fa01260` (branch
`claude/sharp-cray-8y0uuv`, content identical to `main` `d22dd87e`), read on 10 December 2026.

**Evidence labels.** *Verified (code)* = read in the repository now. *Reported (doc)* = stated in a named repository doc,
not re-checked. *Unverified* = could not be confirmed, with the reason. Nothing was run except read-only shell
inspection (`ls`, `grep`, `sed`); no build, test, workflow or paid API was run for this document.

**Headline facts**

| Fact | Evidence |
|---|---|
| Next.js 15.5 App Router + React 19, TypeScript, Tailwind 4; Supabase (`@supabase/ssr`, `supabase-js`); Capacitor 8 shells | `package.json` |
| 24 route handlers, 56 server-action modules, 72 service modules, 130 pages | `find src/app -name route.ts`; `ls src/server/actions src/server/services` |
| 101 SQL migrations, 131 tables, every table has `enable row level security` | `supabase/migrations/` (static scan, see §4) |
| **No production deployment exists.** Nothing in the repo deploys production; only a private demo preview to Vercel | `IMPLEMENTATION_STATUS.md:52`, `README.md:22`, `docs/RELEASE_CANDIDATE.md:88`, `.github/workflows/demo-preview.yml` |
| Live payments, public AI, Biblical AI, meal photo and Friends are off | `IMPLEMENTATION_STATUS.md:52-53`; flags in §12; `src/server/env.ts` |

---

## 1. System overview

```mermaid
flowchart LR
  subgraph Clients
    W["Web browser / installed PWA<br/>public/sw.js, src/app/manifest.ts"]
    I["iOS shell, Capacitor<br/>WKWebView loads CAP_SERVER_URL"]
    A["Android shell, Capacitor<br/>WebView loads CAP_SERVER_URL"]
    S["Standalone offline edition<br/>standalone/index.html in test APK<br/>device storage only: no accounts, AI or payments"]
  end
  subgraph NextApp["Next.js app on a Node host, Vercel assumed"]
    MW["middleware.ts<br/>CSP nonce, session refresh, route guard"]
    RSC["Server components + server actions<br/>src/app, src/server/actions"]
    RH["Route handlers<br/>src/app/**/route.ts"]
    SV["Services<br/>src/server/services"]
  end
  subgraph Supabase
    AU["Auth: email + password, TOTP MFA"]
    PG[("Postgres: 131 tables, RLS,<br/>security-definer RPCs")]
    ST[("Storage: avatars, progress-photos,<br/>body-scans, exercise-media")]
  end
  subgraph External
    AN["Anthropic API"]
    SP["Stripe"]
    RC["RevenueCat: App Store / Google Play"]
    US["USDA FoodData Central"]
    OFF["Open Food Facts"]
    MAP["OpenFreeMap tiles, opt-in"]
    TS["Cloudflare Turnstile, opt-in"]
    HK["Apple Health / Health Connect, on device"]
  end
  W --> MW
  I --> MW
  A --> MW
  MW --> RSC
  MW --> RH
  RSC --> SV
  RH --> SV
  SV --> PG
  SV --> AU
  SV --> ST
  SV --> AN
  SV --> SP
  SV --> RC
  SV --> US
  SV --> OFF
  SP -- webhook --> RH
  RC -- webhook --> RH
  I --> HK
  A --> HK
  I -- RevenueCat SDK --> RC
  A -- RevenueCat SDK --> RC
  W --> MAP
  W --> TS
```

- **Online edition**: the native shells are thin WebView wrappers that load the deployed site; there is no static
  export (`capacitor.config.ts:6-12`, `webDir: "native-shell"` holds only `error.html` offline page + offline Bible).
  `CAP_SERVER_URL` is mandatory, must be https and not a placeholder domain (`capacitor.config.ts:29-44`).
- **Standalone/offline edition**: `CAP_MODE=standalone` bundles `standalone/index.html` (a single ~5.4 MB committed
  HTML file; data stored on the device; "no accounts, payments or AI coach", `capacitor.config.ts:19-24`). It is used
  only for the downloadable test APK and an iOS compile check, never TestFlight. It is **not generated from `src/`**;
  no build script for it was found in `scripts/` (*unverified* how it is produced; last changed in commit `7fe42f81`).
- The native shells append `NarrowGateApp` to the user agent so the web app hides web purchase flows
  (`capacitor.config.ts:69`; `startCheckoutAction` refuses on native, `src/server/actions/billing.ts`).

## 2. Frontend

### 2.1 App Router layout (`src/app`)

| Area | Path | Notes |
|---|---|---|
| Root | `layout.tsx`, `page.tsx` (welcome), `global-error.tsx`, `not-found.tsx`, `manifest.ts` | Root layout reads `x-nonce` for inline scripts (`src/middleware.ts`) |
| `(auth)` group | `login`, `signup`, `forgot-password`, `reset-password` | Signed-in users are redirected away (`src/lib/supabase/middleware.ts` `AUTH_PAGES`) |
| `(app)` group | `home`, `train`, `run`, `nutrition`, `faith`, `profile`, `progress`, `coach`, `calendar`, `plan`, `friends`, `search`, `admin`, `preview-guide` | `(app)/layout.tsx` calls `requireOnboardedUser()` and wraps in `AppShell` |
| Onboarding / legal | `onboarding`, `legal/{accept,terms,privacy,notices,delete-account}` | Re-acceptance gate via `LEGAL_REACCEPT_REQUIRED` (`src/server/auth.ts` `requireOnboardedUser`) |
| Auth links | `auth/callback`, `auth/confirm` | Route handlers (§3) |
| Demo | `demo/enter` | 404 unless demo mode |
| API | `api/**` | Route handlers (§3) |
| Universal links | `.well-known/apple-app-site-association`, `.well-known/assetlinks.json` | 404 until env set |

**Main tabs** (`src/components/shell/nav-config.ts:20-32`): Home (also matches `/calendar`, `/plan`), Train (also
`/run`), Nutrition, Faith, You (`/profile`; also `/progress`, `/coach`, `/friends`). Secondary/sidebar: AI Coach, Run,
My Progress, Admin (admin only). Protected prefixes enforced in middleware: `PROTECTED_PREFIXES`
(`src/lib/supabase/middleware.ts:11`).

### 2.2 Component organisation and state

- `src/components/` has 35 feature folders (e.g. `train`, `workout`, `nutrition`, `coach`, `run`, `faith`, `bible`,
  `sleep`, `admin`, `shell`, `platform`, `ui`), 218 `.tsx` files; `ui/` holds Radix-based primitives (`button`,
  `dialog`, `tabs`, `switch`, ...). 159 files are client components (`"use client"` count).
- **Data fetching**: server components read Supabase directly through the cookie-bound client
  (`src/lib/supabase/server.ts` `getServerSupabase`). Mutations are server actions (`src/server/actions/*`) followed by
  `revalidatePath` / `router.refresh()`. No client data library (no React Query/SWR/Redux/Zustand found by grep).
- **Client state**: React context (`src/components/shell/shell-context.tsx`), `localStorage` drafts per user
  (in-progress workout `src/lib/workout-storage.ts`; form drafts `src/lib/use-draft.ts`; `src/lib/drafts.ts`).
- **Known constraint** (*reported*, `IMPLEMENTATION_STATUS.md:54-61`): no `loading.tsx` / server `<Suspense>` because of
  a Next 15.5 bug with in-place refresh; enforced by `tests/unit/no-streamed-sections.test.ts`.

### 2.3 PWA / service worker

- `src/app/manifest.ts`: `display: standalone`, `start_url: /home?source=pwa`, shortcuts (workout, food, coach).
- `public/sw.js` (86 lines, registered by `src/components/shell/sw-register.tsx`): cache-first for static assets and
  icons; network-first for navigations with `/offline.html` fallback; **authenticated HTML and API responses are never
  cached**; optional Bible offline cache (`ngf-bible-v1`) for the public-domain BSB text. Served `no-cache`
  (`next.config.ts:22`). Journey check-ins queued offline are replayed by `components/faith/journey-checkin-sync`.

### 2.4 Capacitor plugins and native code

| Plugin / code | Use | Location |
|---|---|---|
| `@capacitor/app`, `haptics`, `keyboard`, `splash-screen`, `status-bar` | Shell behaviour, back button, keyboard resize | `src/lib/native*.ts`, `capacitor.config.ts` |
| `@capacitor/local-notifications` | All reminders are **local** notifications scheduled on the phone (no remote push) | `src/lib/native-notifications.ts`, `src/lib/reminders.ts`, `src/lib/native-alarm.ts` |
| `@capacitor/barcode-scanner` (native), `@zxing/browser` (web) | Food barcode scanning | `src/components/nutrition/barcode-scanner.tsx`, `src/lib/native.ts` |
| `@capacitor-community/background-geolocation` | GPS runs/walks in background (Android needs `useLegacyBridge`) | `src/lib/native/location.ts`, `capacitor.config.ts:79-82` |
| `@capgo/capacitor-health` | Read-only Apple Health / Health Connect: steps, sleep, HR, HRV, respiratory rate | `src/lib/native-health.ts`, `src/lib/native-sleep.ts`; `ios/App/App/App.entitlements`; `android/app/src/main/AndroidManifest.xml:60` |
| `@revenuecat/purchases-capacitor` | In-app subscriptions | `src/lib/billing/store-purchases.ts`, `src/components/profile/store-paywall.tsx` |
| **Custom `RunJournal` plugin** | Native code writes every GPS fix to a file without JS, so a route survives WebView suspension or app kill (O-01) | iOS `ios/App/App/RunJournalPlugin.swift`, `RunJournalStore.swift`, Swift package `ios/RunJournalCore` (with tests); Android `android/app/src/main/java/com/narrowgatefitness/app/runjournal/RunJournal{Plugin,Store}.java` (+ unit test); JS bridge `src/lib/native/run-journal.ts` |
| iOS shell | `AppDelegate.swift`, `SceneDelegate.swift`, `MainViewController.swift`; Info.plist usage strings for camera, Health (read only), location when-in-use + always; `UIBackgroundModes` location | `ios/App/App/` |

## 3. Backend

### 3.1 Server actions vs route handlers

- **Server actions** (`src/server/actions/`, 56 modules, e.g. `workouts.ts`, `nutrition.ts`, `coach.ts`, `billing.ts`,
  `store-billing.ts`, `admin*.ts`) carry almost every mutation from the web UI. Each action authenticates itself
  (`requireUser` / `getCurrentUser` / `requireAdmin`); middleware deliberately does **not** redirect server-action POSTs
  (`src/lib/supabase/middleware.ts:132-141`).
- **Route handlers** are used where a plain HTTP endpoint is needed: streaming AI, webhooks, cron jobs, file export,
  bearer-token API for native/API clients, auth email links.
- **Services** (`src/server/services/`, 72 modules) hold business logic shared by both, e.g. `ai-coach.ts` (1,240
  lines), `ai-budget.ts`, `biblical-ai*.ts`, `billing.ts`, `store-billing.ts`, `billing-reconcile.ts`,
  `workouts.ts`, `food-database.ts`, `open-food-facts.ts`, `usda-local.ts`, `account-deletion.ts`, `weekly-reports.ts`.
  Other server modules: `src/server/auth.ts`, `api-auth.ts`, `env.ts`, `flags.ts`, `rate-limit.ts`, `log.ts`,
  `coach/`, `bible/`, `crypto/memory-crypto.ts`.

### 3.2 Every route handler (24)

Auth legend: **session** = Supabase cookie session (`getCurrentUser`); **session/bearer** = `authenticateRequest`
(`src/server/api-auth.ts`): `Authorization: Bearer <Supabase access token>` or cookie, with a same-origin check on
non-GET cookie requests (CSRF); **cron** = `Authorization: Bearer $CRON_SECRET`, constant-time, secret >= 16 chars
(`cronAuthorized`, `src/server/services/billing-reconcile.ts:69-75`).

| Path | Methods | Auth | Purpose |
|---|---|---|---|
| `/api/ai/chat` | POST | session/bearer; then plan, consent, flags, live gate, budgets inside `coachTurn` | AI coach turn; NDJSON stream if `Accept: application/x-ndjson`; `maxDuration` 180 s |
| `/api/ai/food-photo` | POST | session/bearer + `meal_photo` flag (404 if off) + `refusePhotoUpload` plan check | Meal photo estimate (60 s) |
| `/api/ai/label-photo` | POST | session/bearer + `refusePhotoUpload` | Read a nutrition label photo (60 s) |
| `/api/biblical-ai/ask` | POST | session/bearer; flag/limits inside `askBiblicalAi` | Biblical AI question (180 s) |
| `/api/v1/me` | GET | session/bearer | Profile, plan, features, AI limit |
| `/api/v1/programs` | GET | session/bearer | Published programs with `locked` per plan |
| `/api/v1/workouts` | GET, POST | session/bearer (POST same-origin if cookie) | List history / finish a workout (`services/workouts.ts`) |
| `/api/account/export` | GET | session; 3/hour rate limit | Member data export (`services/account.ts`) |
| `/api/foods/search` | GET | session + `nutrition_tracking` feature; 90/min | Bundled USDA SR Legacy + custom foods; USDA FDC API when keyed and `food_search` flag on |
| `/api/foods/barcode` | GET | session + `nutrition_tracking`; 30/min | Barcode lookup via Open Food Facts |
| `/home/today-workout` | GET | session (401 if none) | Where "today's workout" starts (Quick add) |
| `/api/stripe/webhook` | POST | **Stripe signature** (`constructEvent` on raw body); excluded from middleware | Subscription/invoice/refund/dispute events |
| `/api/revenuecat/webhook` | POST | **Authorization header** = `REVENUECAT_WEBHOOK_AUTH`, constant-time (`store-billing.ts:37`) | Store events; re-reads subscriber from RevenueCat |
| `/api/billing/reconcile` | GET, POST | cron | Repair missed webhooks (300 s) |
| `/api/reports/weekly` | GET, POST | cron | Weekly report job (300 s) |
| `/api/maintenance/sessions` | GET, POST | cron | End sign-ins older than `SESSION_MAX_AGE_DAYS` at the auth server |
| `/api/maintenance/ai-retention` | GET, POST | cron | Purge AI chats older than `AI_CHAT_RETENTION_DAYS` (no-op if unset) |
| `/api/client-errors` | POST | public; off unless `ERROR_REPORTING=on`; 4 KB cap; 30/10 min per hashed IP; always 204 | Redacted browser error reports to server log |
| `/api/health` | GET | public | Liveness + commit SHA (used by iOS/Android release workflows) |
| `/auth/callback` | GET | public (rate-limited `authLinkLimited`) | PKCE code exchange; refuses to replace a different signed-in account (F-10) |
| `/auth/confirm` | GET | public (rate-limited) | `verifyOtp` with token hash (email templates link here) |
| `/demo/enter` | GET | public, **404 unless demo mode** | Signs in as the demo account |
| `/.well-known/apple-app-site-association` | GET | public; 404 until `APPLE_TEAM_ID` | iOS universal links |
| `/.well-known/assetlinks.json` | GET | public; 404 until `ANDROID_APP_CERT_SHA256` | Android App Links |

(24 rows = the 24 `route.ts` files found by `find src/app -name route.ts`.) There is **no admin route handler**: admin work is pages + server
actions guarded by `requireAdmin` (13 of 14 admin pages; `/admin/mfa` uses `requireUser` + role check by design).

Observations: `foods/*`, `account/export` and `home/today-workout` are cookie-only (not bearer); this is fine for the
WebView shells, which use cookies, but those endpoints are not usable by a bearer-token API client. The AI-route plan
check is inside the service, not the handler. Rate limiting is DB-backed (`rate_limit_hit` RPC) with a per-instance
in-memory fallback (`src/server/rate-limit.ts:1-5`).

## 4. Database

- **Migrations**: 101 files in `supabase/migrations/` (`20261016000001_core_schema.sql` .. 
  `20261209000112_ai_budget_admin_controls.sql`; numbering has gaps). `supabase/setup-all.sql` is a bundle
  (`npm run db:bundle`); `supabase/seed.sql` seeds catalog data. Local stack config: `supabase/config.toml`.
- **Tables**: 131 `create table` statements outside comments. The `drop table` lines found are all in rollback
  comments (checked in `..._member_awards.sql:19`, `..._friends_foundation.sql:15-25`).

### 4.1 Tables by domain (all 131)

| Domain | Tables |
|---|---|
| Identity, platform, admin (14) | profiles, onboarding_answers, onboarding_drafts, legal_acceptances, legal_document_versions, activation_events, notification_devices, notification_prefs, notification_reminders, rate_limit_counters, storage_upload_reservations, admin_audit_logs, feature_flags, content_items |
| Training (24) | exercises, exercise_alternatives, exercise_media, exercise_targets, program_categories, training_programs, program_weeks, program_days, program_exercises, user_programs, planned_session_overrides, workout_sessions, workout_exercises, workout_sets, workout_templates, workout_template_exercises, personal_records, fitness_goals, training_adjustments, training_recommendation_decisions, recovery_checkins, habit_program_enrollments, habit_program_checkins, member_awards |
| Running / activity (3) | activities, running_goals, daily_steps |
| Body & progress (5) | weight_entries, measurement_entries, progress_photos, body_scans, body_scan_photos |
| Sleep (4) | sleep_sessions, sleep_stages, sleep_checkins, sleep_import_runs |
| Nutrition (17) | foods, food_favorites, meals, meal_items, nutrition_goals, nutrition_day_marks, water_entries, recipes, recipe_ingredients, meal_plans, meal_plan_entries, meal_plan_settings, meal_plan_drafts, grocery_lists, grocery_items, supplement_stack, supplement_logs |
| Faith & Bible (18) | faith_journal_entries, faith_journeys, faith_journey_attempts, faith_journey_checkins, faith_daily_goals, faith_reminders, faith_reminder_prefs, discipline_goals, discipline_checkins, scripture_memory, bible_bookmarks, bible_highlights, bible_notes, bible_reading_history, bible_reading_state, bible_study_progress, challenge_enrollments, challenge_checkins |
| Social (10, flag-gated) | friendships, friend_requests, friend_invites, social_profiles, user_blocks, user_reports, accountability_partnerships, accountability_invites, accountability_shares, accountability_nudges |
| AI coach & usage (9) | ai_conversations, ai_messages, ai_message_feedback, ai_usage_events, coach_memories, ai_returned_requests, ai_live_testers, bible_ai_messages, bible_ai_usage |
| AI budget (8) | ai_budget_months, ai_budget_days, ai_budget_alerts, ai_budget_day_alerts, ai_budget_member_counts, ai_budget_member_counts_by_source, ai_budget_settings, ai_budget_settings_audit |
| Biblical AI (7) | biblical_ai_conversations, biblical_ai_messages, biblical_ai_feedback, biblical_ai_saved_studies, biblical_ai_sources, biblical_ai_source_documents, biblical_ai_source_audit |
| Billing (11) | user_entitlements, subscriptions, store_subscriptions, billing_customers, stripe_events, revenuecat_events, billing_reconcile_state, billing_state_versions, store_sync_state, legacy_plan_terms, sandbox_testers |
| Reports (1) | weekly_reports |

### 4.2 Core ER diagram

Foreign keys taken from `references` clauses in the migrations; `auth_users` is Supabase `auth.users`.

```mermaid
erDiagram
  auth_users ||--|| profiles : "id"
  auth_users ||--o| user_entitlements : "user_id (server-written)"
  auth_users ||--o{ subscriptions : "Stripe subs"
  auth_users ||--o{ store_subscriptions : "App Store/Play subs"
  auth_users ||--o| billing_customers : "Stripe customer"
  program_categories ||--o{ training_programs : "category_id"
  auth_users ||--o{ training_programs : "owner_id (custom)"
  training_programs ||--o{ program_weeks : "program_id"
  program_weeks ||--o{ program_days : "week_id"
  program_days ||--o{ program_exercises : "day_id"
  exercises ||--o{ program_exercises : "exercise_id"
  training_programs ||--o{ user_programs : "program_id"
  auth_users ||--o{ user_programs : "user_id"
  auth_users ||--o{ workout_sessions : "user_id"
  user_programs ||--o{ workout_sessions : "user_program_id"
  program_days ||--o{ workout_sessions : "program_day_id"
  workout_sessions ||--o{ workout_exercises : "session_id"
  exercises ||--o{ workout_exercises : "exercise_id"
  workout_exercises ||--o{ workout_sets : "workout_exercise_id"
  workout_sessions ||--o{ personal_records : "session_id"
  workout_templates ||--o{ workout_template_exercises : "template_id"
  auth_users ||--o{ meals : "user_id"
  meals ||--o{ meal_items : "meal_id"
  foods ||--o{ meal_items : "food_id"
  auth_users ||--o{ ai_conversations : "user_id"
  ai_conversations ||--o{ ai_messages : "conversation_id"
  ai_messages ||--o{ coach_memories : "source_message_id"
  auth_users ||--o{ ai_usage_events : "user_id (metering)"
  auth_users ||--o{ activities : "GPS runs/walks"
  auth_users ||--o{ sleep_sessions : "user_id"
  measurement_entries ||--o{ body_scans : "measurement_id"
```

### 4.3 Row Level Security

- **Every one of the 131 tables has `alter table ... enable row level security`** (static set-difference of
  `create table` names vs `enable row level security` names across all migrations: zero tables without it). This is a
  text scan, not a check of a running database; `scripts/verify-database.sql` (`npm run db:verify`) exists for the
  live check (*not run here*).
- Approach (`20261016000002_rls_policies.sql` header): owner-only access via `user_id = (select auth.uid())`, generated
  in `DO` loops for simple owner tables (lines 130-145); admins manage catalog tables (exercises, programs, content,
  flags) but are **not** granted other members' health, nutrition, journal or AI rows; billing/entitlement tables
  written only by the service role. Column-level grants restrict `profiles` updates (lines 120-125).
- Policies were rewritten to the `(select auth.uid())` initplan form (`20261126000094_rls_policy_initplans.sql`).
- Some tables are service-role only (RLS on, no member policy), e.g. webhook event logs and budget ledgers
  (*verified for intent from migration comments; per-table policy listing not exhaustively checked*, because many
  policies are created through `format()` in loops, which a text scan cannot attribute reliably).

### 4.4 Security-definer functions of note

49 migration files contain `security definer`; a text scan finds 104 distinct security-definer function names. The
examples read (e.g. `is_admin`, `can_view_program`) `set search_path = public`; not every function was read
individually (migration 093 is named `..._search_path.sql`, suggesting a sweep, *unverified*).

| Function | Role |
|---|---|
| `is_admin()` | Admin check; since migration 085 also requires JWT `aal = 'aal2'` (`20261121000085_admin_requires_mfa.sql:20`) |
| `has_plan`, `plan_of`, `has_ai_coach`, `can_use_program`, `can_view_program`, `can_edit_program` | Entitlement checks inside RLS/triggers (`20261023000024_plan_enforcement.sql`) |
| `enforce_free_template_limit`, `enforce_live_gps_plan`, `enforce_running_goal_limit`, `enforce_progress_photo_quota`, `enforce_body_scan_photo_quota`, `enforce_coach_memory_limit`, `enforce_wellness_consent`, `enforce_ai_subconsents` | Trigger-level plan/quota/consent enforcement |
| `reserve_ai_usage`, `finalize_ai_usage`, `release_ai_usage`, `claim_ai_request`, `ai_budget_check`, `ai_budget_settle`, `ai_emergency_stop_guard`, `admin_set_ai_emergency_stop` | AI metering, budgets and the emergency stop, enforced in the database |
| `apply_entitlement`, `upsert_stripe_subscription`, `apply_store_snapshot`, `bump_billing_version`, `claim_webhook_event`, `finish_webhook_event`, `store_reconcile_candidates` | Billing writes with compare-and-set and webhook idempotency |
| `rate_limit_hit`, `reserve_storage_upload`, `expire_old_sessions`, `handle_new_user`, `record_signup_acceptances` | Platform |
| `friends_*`, `accept_friend_invite`, `search_users`, `block_user`, `report_user`, `accountability_*` | Social features (flag-gated) |

### 4.5 Storage buckets

| Bucket | Public | Size limit | Policy |
|---|---|---|---|
| `avatars` | no | 2 MB, png/jpeg/webp | Owner folder = `auth.uid()` |
| `exercise-media` | **yes** | 50 MB, images + mp4/webm | Catalog media |
| `progress-photos` | no | 8 MB | Owner folder only |
| `body-scans` | no | 8 MB | Owner folder only |

Source: `insert into storage.buckets` in `20261016000003_storage.sql` and later migrations; upload quotas via
`storage_upload_reservations` / `reserve_storage_upload` (migration 097, 099).

## 5. Authentication and authorization

| Topic | How it works | Evidence |
|---|---|---|
| Method | Supabase email + password; email confirmation required; TOTP MFA enabled; Apple/OAuth disabled; no `linkIdentity`/OAuth/OTP sign-in in code | `supabase/config.toml:227,316-319,337-338`; `src/server/actions/auth.ts` |
| Cookies | `@supabase/ssr` cookies, refreshed in middleware via `getUser()` (validates JWT with Auth server); marked `Secure` over HTTPS | `src/lib/supabase/middleware.ts:44-63`; `src/lib/supabase/server.ts:12` |
| Session max age | `SESSION_MAX_AGE_DAYS` (default 30, 1-365) from the original sign-in time in the JWT `amr` claim; enforced in middleware, `getCurrentUser`, bearer API auth; server-side cleanup by `/api/maintenance/sessions` (`expire_old_sessions`) | `src/lib/auth/session-age.ts`; `src/server/auth.ts:13-21`; `src/server/api-auth.ts:29` |
| Access token | 1 h JWT, refresh-token rotation on (local config; hosted project must match) | `supabase/config.toml:166,172` |
| Email links | Templates link to `/auth/confirm?token_hash=...`; `/auth/callback` handles PKCE. Both hold cookie writes until they confirm the link's account equals any already signed-in account (F-10) | `supabase/templates/*.html`; `src/server/auth-link-session.ts` |
| "Account linking" | No social identity linking exists. Two linkings exist: (a) email-link session protection above; (b) store purchases are bound to the account by using the Supabase user id as the RevenueCat `appUserID` | `src/lib/billing/store-purchases.ts:19-29` |
| CAPTCHA | Cloudflare Turnstile: widget `src/components/auth/captcha-field.tsx`; token passed as `captchaToken` to `signUp`, `signInWithPassword`, `resend`, password reset; verification is done by Supabase Auth (secret stored in Supabase, not the app). Off unless `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set; CSP allows it only then | `src/server/actions/auth.ts:28-33,100,157,191,223`; `src/middleware.ts:14` |
| Admin | `profiles.role = 'admin'` **and** `aal2` session: `requireAdmin()` redirects to `/admin/mfa` otherwise; DB `is_admin()` also requires `aal2`, so a password-only admin session has no admin rights in RLS | `src/server/auth.ts:62-74`; migration 085 |
| Server user check | Pages: `requireUser` / `requireOnboardedUser`; actions: `requireUser`/`getCurrentUser`; API: `authenticateRequest` (bearer or cookie + same-origin for writes); plan for bearer requests read through the same client (`planForAuth`) | `src/server/auth.ts`; `src/server/api-auth.ts` |
| Service role | `getServiceSupabase()` used in 27 modules for webhooks, metering, deletion, admin metrics; never sent to client (`server-only` imports) | `src/lib/supabase/server.ts:42`; `src/server/env.ts` |
| Headers | Per-request CSP nonce; HSTS and security headers from `src/lib/security-headers.ts` via `next.config.ts:19-28` | `src/middleware.ts` |
| Auth rate limits | App-level limits; `AUTH_RATE_LIMIT_SCALE` multiplies them for tests and is ignored on production deployments | `src/server/test-overrides.ts`; `.env.example` |

## 6. Subscription entitlements

### 6.1 Plans (`src/lib/domain/plans.ts`; the brief's `lib/plans.ts` path does not exist)

| Plan | Sold | Price | Features | AI allowance (per month) |
|---|---|---|---|---|
| `free` | yes | 0 | `workout_logging`, `starter_programs`, `basic_progress`, `nutrition_tracking`; 5 templates | 0 |
| `pro` (Pro All Access) | yes | $24.99/mo, $149.99/yr, fixed in code (`APPROVED_PRO_PRICE_CENTS`, line 112) | all 20 `FEATURES` | 150 requests; plan generations min(150, `PLAN_PRO_AI_PLAN_MONTHLY_LIMIT`, default 10); larger-model requests default 10 |
| `plus` (legacy) | no | `PLAN_PLUS_PRICE_CENTS` (1199) shown to legacy subscribers | paid toolkit without AI | 0 (legacy terms via `legacy_plan_terms`) |

Faith reading/prayer features are free and ungated (header comment, lines 3-19).
**Discrepancy:** `.env.example` sets `PLAN_PRO_AI_PLAN_MONTHLY_LIMIT=15` and `PLAN_PRO_AI_SMART_MONTHLY_LIMIT=15`, while
the code defaults are 10 and 10 (`plans.ts:126,182`). A deployment copied from `.env.example` gets 15/15.

### 6.2 Where entitlements are enforced

1. **Source of truth**: `user_entitlements (plan, valid_until, source)`, written only by the server/service role;
   read via `planFromEntitlement` (expired `valid_until` -> `free`) (`plans.ts:415-419`).
2. **Server**: `getUserPlan` / `assertFeature` / `hasFeature` (`src/server/auth.ts:84-105`). Feature checks found in
   server code: `nutrition_tracking` (6), `sleep_analytics` (6), `meal_planning` (5), `custom_program_builder` (4),
   `advanced_analytics` (3), `ai_bible_study` (3), `weekly_reports` (3), `live_gps` (2), `unlimited_templates` (2),
   `sleep_ai_coaching` (2), and one each for `advanced_calendar`, `food_comparisons`, `food_goal_analysis`,
   `full_program_library`, `ai_coach`. AI is additionally gated by the allowance (`assertAiAllowed`,
   `src/server/services/ai-coach.ts:208-240`).
3. **Database**: triggers/RLS helpers (`has_plan`, `can_use_program`, `enforce_free_template_limit`,
   `enforce_live_gps_plan`, `has_ai_coach`, quota functions), so a direct API write with the anon key cannot bypass
   plan limits for those tables.
4. **UI**: paywall helpers `src/lib/billing/paywall.ts` (presentation only).

### 6.3 Stripe (web)

- Checkout: `startCheckoutAction` (`src/server/actions/billing.ts`) requires auth, `pro` only, renewal-consent tick
  (recorded in `legal_acceptances`), refuses inside native apps and when a store subscription exists, rate-limits
  10/10 min, then `createCheckoutSession` (hosted Stripe Checkout, `client_reference_id` + `metadata.user_id`,
  `src/server/services/billing.ts:195-221`). Checkout refuses if the Stripe price amount/currency/interval differs from
  the approved price (`PriceMismatchError`). Portal: `openBillingPortalAction`.
- Webhook (`/api/stripe/webhook`): signature verified on raw body -> `handleStripeEvent` claims the event once
  (`stripe_events`, `claim_webhook_event`) -> handles `checkout.session.completed`, `customer.subscription.*`,
  `invoice.paid|payment_failed`, `charge.refunded`, `charge.dispute.created|closed`; re-fetches the subscription from
  Stripe, `upsert_stripe_subscription`, then `recomputeEntitlement` -> `apply_entitlement` (compare-and-set on
  `billing_state_versions`). Refunds/disputes revoke access. `past_due` grace 14 days (`plans.ts:226`).
- **Live-mode guard**: a live key (`sk_live_`/`rk_live_`) is ignored unless `STRIPE_LIVE_APPROVED=true`; demo mode
  blanks all payment secrets (`src/server/env.ts:18-40`).

### 6.4 RevenueCat (App Store / Google Play)

- App: `connectStore(publicKey, userId)` configures the SDK with the Supabase user id; after purchase/restore the app
  calls `syncStorePurchasesAction`, which re-reads the subscriber from RevenueCat REST (never trusts the device) and
  writes `apply_store_snapshot` -> `recomputeEntitlement` (`src/server/services/store-billing.ts:76-108`). A purchase
  re-confirmed on another account moves ownership (O-10).
- Webhook (`/api/revenuecat/webhook`): header check, idempotent claim (`revenuecat_events`), then re-sync every affected
  app user id; the event body is not trusted (`store-billing.ts:110-125`).
- Sandbox/Test Store purchases count only for allow-listed testers (`sandbox_testers`, migration 052) unless
  `REVENUECAT_ALLOW_SANDBOX`/`_TEST_STORE` is true, and both are forced off on production deployments
  (`src/server/env.ts:32,73-76`).

### 6.5 Reconciliation

`/api/billing/reconcile` (`src/server/services/billing-reconcile.ts:11-24`) replays Stripe events (3-30 days), ends
expired admin grants, rotates through store subscribers, re-reads stale Stripe subscriptions, finds unstored Stripe
subscriptions, and counts members paying twice. Scheduler: `.github/workflows/billing-reconcile.yml` every 30 min, but
**dormant** until the `BILLING_RECONCILE_URL` repository variable and `CRON_SECRET` secret are set.

### 6.6 Live status

| Item | Status | Evidence |
|---|---|---|
| Stripe web checkout | Implemented; **not live** (no deployment; live key refused without approval) | `docs/RELEASE_CANDIDATE.md:4`; `src/server/env.ts` |
| Store products in App Store Connect / Play / RevenueCat | **Not configured** | *Reported* `docs/production-consolidation/PAYMENT_VERIFICATION.md:17` |
| Device purchase tests | Not done | *Reported* `PAYMENT_VERIFICATION.md:43` |
| Stale doc | `docs/RELEASE_CANDIDATE.md:268` still says $17.99/$119.99; code says $24.99/$149.99 | `plans.ts:112` |

## 7. AI architecture (high level; assistants are covered in a separate document)

```mermaid
flowchart LR
  UI["Coach chat / plan / meal plan / food photo / label / weekly report / Bible helper / Biblical AI"]
  UI --> G1["Kill switch flags<br/>ai_coach, ai_plan_generation fail closed"]
  G1 --> G2["Plan allowance + AI data consent"]
  G2 --> G3["Live gate: ai_coach_public flag<br/>or ai_live_testers list"]
  G3 --> G4["Per-minute rate limit"]
  G4 --> G5["DB reservation reserve_ai_usage:<br/>member budget, app monthly + daily budget,<br/>concurrency, emergency stop"]
  G5 --> R["Router: smaller model by default,<br/>larger model for plans/complex/careful topics,<br/>capped per member per month"]
  R --> P["Anthropic API"]
  P --> F["finalize_ai_usage: token cost recorded"]
```

| Concern | Where |
|---|---|
| Entry points | `src/app/api/ai/chat`, `api/ai/food-photo`, `api/ai/label-photo`, `api/biblical-ai/ask`; server actions `coach.ts`, `ai-meal-plan.ts`, `bible-ai.ts`, `biblical-ai.ts`, `food-quality.ts`, `weekly-reports.ts` |
| Shared wrapper | `coachTurn` and `withAiRequest` (`src/server/services/ai-coach.ts:771,1140`): allowance, consent, reservation, release on failure, token accounting |
| Model routing | `src/lib/coach/routing.ts` (`routeCoachRequest`, `coachModelIds`): smaller model default; larger model for program design, multi-week review, pain/injury/medical topics; capped by `aiSmartMonthlyLimit`, with 2 requests held back for plans (`PLAN_RESERVE`). Model ids overridable by `COACH_MODEL_FAST`, `COACH_MODEL_SMART`, `BIBLE_AI_MODEL` |
| Budgets | `src/server/services/ai-budget.ts`: per-member monthly, app-wide monthly (default $100) and daily, concurrency (default 20), optional "scaled" mode needing both a deployment hard cap and an admin setting; alerts to an optional webhook. Enforced in DB (`ai_budget_check`, migrations 066, 081, 110, 112) |
| Kill switches | Flags `ai_coach`, `ai_plan_generation` (fail closed if flags unreadable, `src/server/flags.ts:38-45`); admin emergency stop refused in the DB (`ai_emergency_stop_guard`, migration 112; `ai-coach.ts:295-296`); `AI_GLOBAL_HARD_CAP_USD=0` or `AI_GLOBAL_MONTHLY_BUDGET_USD=0` stops all AI |
| Live gate | `src/lib/ai/live-gate.ts`, `src/server/services/ai-live-testers.ts`: with the real provider, only `ai_live_testers` accounts unless `ai_coach_public` is on |
| Safety | Rule-based screen (`src/lib/coach/safety-screen.ts`) plus an extra smaller-model check on by default (`AI_SAFETY_MODEL_CHECK`, `src/server/services/safety-model-check.ts`) |
| Data protection | Memories sealed with AES-256-GCM (`MEMORY_ENCRYPTION_KEY`, `src/server/crypto/memory-crypto.ts`); optional retention purge; prompt caching only for text shared by all members (`src/lib/ai/prompt-cache.ts`) |
| Demo/preview | Demo mode answers from a script; no provider key is used (`src/server/env.ts:51`) |

## 8. Third-party integrations

| Service | Purpose | Code | Status (verified from code unless noted) |
|---|---|---|---|
| Supabase | Postgres, Auth, Storage | `src/lib/supabase/*`, `supabase/` | Required. Local stack + demo project only; **no production project** (*reported* `docs/STAGING_ENVIRONMENT.md:8`) |
| Stripe | Web subscriptions | `src/server/services/billing.ts`, `api/stripe/webhook` | Implemented; off without keys; live mode needs `STRIPE_LIVE_APPROVED` |
| RevenueCat | App Store / Play subscriptions | `src/lib/billing/*`, `src/server/services/store-billing.ts`, `api/revenuecat/webhook` | Implemented; store products not configured (*reported*) |
| Anthropic API | All generative AI | `src/server/services/ai-coach.ts`, `bible-ai.ts`, `biblical-ai*.ts`, `food-photo.ts`, `label-photo.ts`, `safety-model-check.ts` | Implemented; off without key; real-provider calls limited to live testers until `ai_coach_public` |
| Apple Health | Read steps, sleep, HR, HRV, respiration | `src/lib/native-health.ts`, `native-sleep.ts`, `ios/App/App/App.entitlements` | Implemented (iOS shell); real-device check pending (*reported* `docs/device-testing/`) |
| Health Connect | Same, Android | same + `AndroidManifest.xml:60` | Implemented; device check pending |
| MapLibre + OpenFreeMap | Interactive route map background | `src/components/run/run-map-gl.tsx`, `src/lib/domain/map-style.ts`, `NEXT_PUBLIC_MAP_STYLE_URL` | Off by default; used in the private preview only; raster tile option `NEXT_PUBLIC_MAP_TILE_*` also off |
| USDA FoodData Central | External food search | `src/server/services/food-database.ts` (`api.nal.usda.gov/fdc/v1`) | Optional (`USDA_FDC_API_KEY` + `food_search` flag) |
| USDA SR Legacy (bundled) | Offline food database | `src/server/services/usda-local.ts`; built by `.github/workflows/food-db.yml` | Works without any key |
| Open Food Facts | Barcode product lookup | `src/server/services/open-food-facts.ts` (`OFF_API_BASE_URL`, default public API) | Implemented; no key needed |
| Barcode scanning | Camera scan | `@capacitor/barcode-scanner`, `@zxing/browser` in `components/nutrition/barcode-scanner.tsx` | Implemented |
| Notifications | Reminders | `@capacitor/local-notifications` (`src/lib/native-notifications.ts`) | Local only; **no remote push** (no APNs/FCM code found); web has none while closed |
| Email | Confirmation and recovery | Supabase Auth email + `supabase/templates/*.html` | Hosted project needs custom SMTP (*reported* `docs/STAGING_ENVIRONMENT.md:27`); no app-sent email |
| Cloudflare Turnstile | Bot protection on auth forms | `components/auth/captcha-field.tsx`, verified by Supabase | Off until site key set |
| Error monitoring | Redacted server and browser errors to stdout | `src/instrumentation.ts`, `src/instrumentation-client.ts`, `api/client-errors` | First-party only; no third-party monitoring service; forwarding is the host's job (`docs/ERROR_MONITORING.md`) |
| Budget alerts | Slack-compatible webhook | `AI_BUDGET_ALERT_WEBHOOK_URL` in `ai-budget.ts` | Optional |
| Google Fonts | Fonts in standalone edition | `standalone/index.html` head | Standalone only (main app self-hosts fonts in `src/app/fonts`) |
| BSB Bible text | Scripture | `public/bible/bsb`, `.github/workflows/bsb-text.yml` | Bundled, public domain |
| Vercel | Hosting assumed | `.vercelignore`, `VERCEL_ENV`/`VERCEL_GIT_COMMIT_SHA` reads, `demo-preview.yml` | Demo preview only |

## 9. Hosting and deployment

- **Assumed infrastructure**: a Node 22 host for Next.js (`package.json` `engines`, `.nvmrc`), Vercel by preference
  (`.vercelignore`; `VERCEL_ENV=production` drives production guards in `src/server/test-overrides.ts`; docs say
  "Vercel or any Node host", `docs/STAGING_ENVIRONMENT.md:42`), a hosted Supabase project, and an external scheduler
  for the cron routes. **No `vercel.json`, Dockerfile, docker-compose or other IaC** exists. `.devcontainer/` is a
  GitHub Codespaces private preview (Node 22 + Docker-in-Docker, starts `scripts/preview/start.sh` with a throwaway local
  database), not a deployment.
- **Scheduler gap**: only `/api/billing/reconcile` has a scheduler in the repo (the dormant workflow). Nothing schedules
  `/api/reports/weekly` (hourly), `/api/maintenance/sessions` (daily) or `/api/maintenance/ai-retention` (daily); the
  host's cron must be configured (`.env.example` CRON_SECRET comment). No `vercel.json` `crons` exist.
- **Staging**: `docs/STAGING_ENVIRONMENT.md` is a runbook for a separate staging Supabase project and Vercel deployment;
  it states "Nothing has been deployed, and no hosted database has been changed" (line 8).
- **Production**: **none exists.** `IMPLEMENTATION_STATUS.md:52` "No production deployment"; `README.md:22`;
  `docs/RELEASE_CANDIDATE.md:88` "Nothing deploys production"; no workflow deploys production. The release candidate is
  "ready for a TestFlight internal build once the owner deploys a staging server" (`RELEASE_CANDIDATE.md:242`, *reported*).

### GitHub Actions (`.github/workflows/`, 12 files)

| Workflow | Trigger | Effect |
|---|---|---|
| `ci.yml` | push `main`, `release/**`; all PRs; manual | typecheck, lint, unit tests, `next build`; integration tests on fresh local Supabase (`db reset`); gitleaks full history; `npm audit --omit=dev --audit-level=high` |
| `ios.yml` | push `main`/`release/**` (paths); manual (`checks`/`testflight`/`webkit-matrix`) | macOS: RunJournal native tests, offline-edition compile, unsigned archive check, full app in Simulator + XCUITest; WebKit Playwright tests; manual signed TestFlight build/upload (needs Apple secrets + deployed URL) |
| `android-apk.yml` | push `main` (standalone/android paths); manual | Gradle unit tests + debug APK of the **offline edition**; publishes `android-latest` GitHub release |
| `android-play.yml` | manual; push to two old `claude/*` branches | Online (Play bundle, needs `server_url` answering `/api/health`) or offline build checks |
| `billing-reconcile.yml` | cron `7,37 * * * *`; manual | Calls `/api/billing/reconcile`; skipped until `BILLING_RECONCILE_URL` var + `CRON_SECRET` set (dormant) |
| `demo-preview.yml` | push tag `demo-preview-*` | Private Vercel **preview** of demo mode on a separate demo Supabase project; never `--prod`; no payment/AI keys |
| `food-db.yml` | push `main` (script paths); manual | Builds `usda-foods.json`; optional release |
| `bsb-text.yml` | push `main` (script paths); manual | Extracts BSB Bible text; optional release / data branch |
| `preview-check.yml` | manual; push `claude/narrow-gate-biblical-ai` | Playwright preview tour + a11y on the demo |
| `preview-codespace-check.yml` | manual; same branch | Codespace start-up/update check |
| `phase5-live-eval.yml` | push to `claude/sharp-cray-8y0uuv` touching Phase 5 eval request files | Runs a Phase 5 AI evaluation stage (stand-in and live; uses a paid API). Not run for this document |
| `biblical-ai-eval.yml` | manual only | Retired; its job never runs (header comment) |

## 10. Environment variables (names only)

Sources: `.env.example`, `src/lib/env.ts` (public), `src/server/env.ts` (server), plus direct `process.env` reads in
`src/`. "Req" = required for a real deployment of that capability; the app starts without most of them and degrades.

| Name(s) | Side | Req | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | public | **yes** | Supabase client; without them the app shows `SetupRequired` |
| `NEXT_PUBLIC_SITE_URL` | public | **yes** (prod) | Origin for redirects, CSRF same-origin check, Stripe return URLs (defaults to localhost) |
| `SUPABASE_SERVICE_ROLE_KEY` | server | **yes** | Webhooks, AI metering, deletion, admin metrics, shared rate limiter |
| `SUPABASE_INTERNAL_URL` | server | no | Preview only: server-side DB address |
| `SESSION_MAX_AGE_DAYS` | server | no | Sign-in max age (default 30) |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | public | no | CAPTCHA widget (secret lives in Supabase) |
| `AUTH_RATE_LIMIT_SCALE` | server | no | Test-only multiplier, ignored in production |
| `ANTHROPIC_API_KEY` | server | for AI | AI provider key; AI disabled when blank |
| `ANTHROPIC_BASE_URL`, `AI_LIVE_GATE` | server | no | Tests: local mock only; force live gate |
| `MEMORY_ENCRYPTION_KEY` | server | **yes in prod** for memories | AES-256-GCM key for coach memories |
| `COACH_MODEL_FAST`, `COACH_MODEL_SMART`, `BIBLE_AI_MODEL` | server | no | Model overrides |
| `AI_RATE_LIMIT_PER_MINUTE`, `AI_MAX_CONCURRENT`, `AI_MAX_CONCURRENT_CAP`, `AI_CONCURRENT_PER_1000` | server | no | Burst and concurrency limits |
| `AI_MEMBER_MONTHLY_BUDGET_USD`, `AI_GLOBAL_MONTHLY_BUDGET_USD`, `AI_GLOBAL_DAILY_BUDGET_USD`, `AI_GLOBAL_DAILY_MULTIPLIER` | server | no (defaults) | Spend limits; per-member default derived in code (comments disagree: ~$1.40 in `.env.example`, $1.90 in `ai-budget.ts:12`; exact value *unverified* without running) |
| `AI_GLOBAL_BUDGET_MODE`, `AI_GLOBAL_HARD_CAP_USD`, `AI_GLOBAL_BUDGET_HEADROOM`, `AI_GLOBAL_BUDGET_MAX_UTILISATION`, `AI_GLOBAL_BUDGET_MAX_GRANTED_CAP`, `AI_GLOBAL_BUDGET_MAX_FREE_CAP` | server | no | Scaled app-wide budget and its ceilings |
| `AI_BUDGET_ALERT_WEBHOOK_URL` | server | no | Budget alert destination |
| `AI_CACHE_LARGER_MODEL_TTL`, `AI_CACHE_PROGRAM_CATALOG` | server | no | Prompt caching options (off) |
| `AI_SAFETY_MODEL_CHECK` | server | no | Extra safety check (on unless `off`) |
| `AI_CHAT_RETENTION_DAYS` | server | no | AI chat retention (unset = keep) |
| `WEEKLY_REPORT_AI` | server | no | `off` removes AI summary from weekly report |
| `BIBLICAL_AI_{FREE,PRO}_{DAILY,MONTHLY,PER_MINUTE}`, `BIBLICAL_AI_PASSAGE_PLANNER` | server | no | Biblical AI limits and planner |
| `FOUNDER_USER_IDS` | server | no | Admins allowed to approve Biblical AI sources |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_PRO_YEARLY` | server | for web billing | Stripe |
| `STRIPE_LIVE_APPROVED` | server | no | Allows a live Stripe key; also marks a production deployment |
| `STRIPE_PRICE_PLUS`, `STRIPE_PRICE_PLUS_YEARLY`, `STRIPE_PRICE_PLUS_LEGACY`, `STRIPE_PRICE_PRO_LEGACY` | server | no | Legacy price mapping |
| `STRIPE_ALLOW_PROMOTION_CODES`, `STRIPE_API_BASE_URL` | server | no | Promo codes; test stand-in only |
| `CRON_SECRET` | server | **yes** for jobs | Bearer secret for the four cron routes (>= 16 chars) |
| `REVENUECAT_SECRET_API_KEY`, `REVENUECAT_WEBHOOK_AUTH` | server | for store billing | RevenueCat REST + webhook auth |
| `REVENUECAT_PUBLIC_KEY_IOS`, `REVENUECAT_PUBLIC_KEY_ANDROID` | server, sent to app | for store billing | SDK keys (safe to expose) |
| `REVENUECAT_ENTITLEMENT_PLUS`, `REVENUECAT_ENTITLEMENT_PRO`, `REVENUECAT_PRODUCTS_{PRO,PLUS}_{MONTHLY,YEARLY}` | server | no (defaults) | Entitlement/product mapping |
| `REVENUECAT_ALLOW_TEST_STORE`, `REVENUECAT_ALLOW_SANDBOX`, `REVENUECAT_API_BASE_URL` | server | no | Test/sandbox only; forced off in production |
| `LEGAL_TERMS_URL`, `LEGAL_PRIVACY_URL`, `LEGAL_REACCEPT_REQUIRED` | server | for launch | Final legal documents; re-acceptance |
| `PLAN_PLUS_PRICE_CENTS`, `PLAN_FREE_TEMPLATE_LIMIT`, `PLAN_PRO_AI_MONTHLY_LIMIT`, `PLAN_PRO_AI_PLAN_MONTHLY_LIMIT`, `PLAN_PRO_AI_SMART_MONTHLY_LIMIT`, `PLAN_PRO_YEARLY_PRICE_CENTS` | server | no | Plan limit overrides (see §6.1 discrepancy) |
| `USDA_FDC_API_KEY`, `OFF_API_BASE_URL` | server | no | Food search; Open Food Facts mirror |
| `FOOD_IQ_SCORE` | server | no | Experimental Food IQ rating (off) |
| `NEXT_PUBLIC_MAP_STYLE_URL`, `NEXT_PUBLIC_MAP_TILE_URL`, `NEXT_PUBLIC_MAP_TILE_ATTRIBUTION`, `NEXT_PUBLIC_MAP_TILE_MAX_ZOOM` | public | no | Map backgrounds (off) |
| `ERROR_REPORTING`, `NEXT_PUBLIC_ERROR_REPORTING` | server / public | no | First-party error reports (both must be `on`) |
| `NGF_BUILD_SHA` (and host-set `VERCEL_GIT_COMMIT_SHA`, `VERCEL_ENV`, `VERCEL_GIT_COMMIT_REF`) | server | no | Commit reported by `/api/health`; production detection |
| `DEMO_MODE`, `DEMO_ACCOUNT_EMAIL`, `DEMO_ACCOUNT_PASSWORD`, `DEMO_BIBLICAL_AI` | server | no | Demo deployment only; refused on production |
| `PREVIEW_VERSION`, `PREVIEW_ANTHROPIC_API_KEY`, `PREVIEW_LIVE_AI`, `PREVIEW_LIVE_AI_USER_ID`, `PREVIEW_BUILD_{COMMIT,BRANCH,TIME,MODIFIED}` | server | no | Private Codespaces preview only (build-info names are written by the build) |
| `CAP_APP_ID`, `APPLE_TEAM_ID`, `ANDROID_APP_CERT_SHA256` | server / build | no | Universal links / App Links |
| `CAP_SERVER_URL`, `CAP_MODE`, `CAP_ALLOW_CLEARTEXT` | build (`cap sync`) | **yes** for online native builds | Native shell target (`capacitor.config.ts`) |

## 11. Key data flows

### 11.1 Log a workout

1. Member starts a workout at `/train/workout`; the draft is kept in `localStorage` per user
   (`src/lib/workout-storage.ts`) and periodically synced with `syncWorkoutDraftAction` (`src/server/actions/workouts.ts:42`).
2. Finish calls `finishWorkoutAction` (`workouts.ts:120`): `getCurrentUser`, schema parse, conflict check against the
   account's copy (F-30).
3. `finishWorkout` (`src/server/services/workouts.ts`) writes `workout_sessions` keyed by `client_id` (idempotent on
   retry), `workout_exercises`, `workout_sets` under RLS as the member; advances the program day; computes records.
4. The summary (badges, milestones, next session, verse) is computed in parallel with time limits and cannot turn a
   saved workout into an error (O-12). Native/API clients can use `POST /api/v1/workouts` instead.
5. GPS runs: native `RunJournal` writes fixes to file -> web reads back on resume -> saved to `activities`
   (`live_gps` gated, DB trigger `enforce_live_gps_plan`).

### 11.2 Ask the AI coach

```mermaid
sequenceDiagram
  participant C as coach-chat.tsx
  participant R as /api/ai/chat
  participant S as coachTurn (ai-coach.ts)
  participant DB as Supabase (RLS + RPCs)
  participant AI as Anthropic API
  C->>R: POST (Accept: application/x-ndjson)
  R->>R: authenticateRequest (cookie+same-origin or bearer)
  R->>DB: planForAuth (user_entitlements)
  R->>S: coachTurn(stream)
  S->>DB: replay check, history screen (safety rules)
  S->>S: assertAiAllowed: flags, allowance, live gate, rate limit, quotas
  S->>DB: consent check, save conversation + message
  S->>S: routeCoachRequest (smaller vs larger model)
  S->>DB: reserve_ai_usage (budgets, concurrency, emergency stop)
  S->>AI: optional safety check, then streamed reply (+ tools over member's own data)
  S->>DB: save reply, finalize_ai_usage (tokens, cost)
  S-->>C: NDJSON events, final result
```

### 11.3 Buy a subscription

Web (Stripe):
1. `/profile/billing` -> `startCheckoutAction` (consent recorded, guards in §6.3) -> redirect to Stripe Checkout.
2. Stripe -> `POST /api/stripe/webhook` -> signature check -> `claim_webhook_event` -> fetch subscription ->
   `upsert_stripe_subscription` -> `recomputeEntitlement` -> `apply_entitlement` -> `user_entitlements.plan = pro`.
3. Return to `/profile/billing?checkout=success`; pages read the plan server-side. Reconcile job repairs missed events.

App (RevenueCat):
1. `store-paywall.tsx` -> `connectStore(publicKey, userId)` -> store purchase sheet.
2. App calls `syncStorePurchasesAction` -> RevenueCat REST -> `apply_store_snapshot` -> `recomputeEntitlement`.
3. RevenueCat webhook later re-syncs the same user (idempotent); reconcile rotates through store subscribers.

## 12. Feature flags

Module: `src/server/flags.ts`. Flags are rows in `feature_flags (key, enabled, description)`, publicly readable, edited
on `/admin/flags`. Two read modes: `isFlagEnabled` (missing row = **on**; `ai_coach`/`ai_plan_generation` count as off
if the table cannot be read) and `isFlagOn` (strict: only an existing enabled row = on). Defaults below are the
values inserted by migrations.

| Flag | Seeded default | Read mode | Gates |
|---|---|---|---|
| `ai_coach` | true | enabled, fail closed | All AI coach features (7 call sites) |
| `ai_plan_generation` | true | enabled, fail closed | AI program drafts |
| `ai_coach_public` | **false** | strict | Real-provider AI for all entitled members; otherwise only `ai_live_testers` |
| `biblical_ai` | **false** | strict | Narrow Gate Biblical AI (Faith) |
| `meal_photo` | **false** | strict | `/api/ai/food-photo` meal estimate |
| `coach_feedback` | **false** | strict | "Was this useful?" under coach replies |
| `accountability_partners` | **false** | strict | Accountability partners |
| `friends_challenges` | **false** | strict | Friends & Challenges (usernames, requests, blocking, reporting) |
| `food_search` | true | enabled | USDA FDC external search (also needs key) |
| `signups` | true | enabled | New account registration |

Environment switches that act as flags (not in the table): `FOOD_IQ_SCORE`, `ERROR_REPORTING`,
`AI_SAFETY_MODEL_CHECK`, `BIBLICAL_AI_PASSAGE_PLANNER`, `WEEKLY_REPORT_AI`, `AI_CACHE_*`, `DEMO_MODE`,
`STRIPE_LIVE_APPROVED`, `LEGAL_REACCEPT_REQUIRED`. The DB also holds an AI emergency stop in `ai_budget_settings`.

---

## Points for the reviewers

1. No production deployment, no IaC, and no scheduler for three of the four cron routes; a deployment plan is the main
   missing piece (§9).
2. RLS is enabled on every table by static scan; run `scripts/verify-database.sql` against a real database to confirm,
   and review the loop-generated policies by hand (§4.3).
3. Entitlements are enforced in three layers (server helpers, DB triggers/RLS, and billing writes through
   compare-and-set RPCs); the event body of either webhook is never trusted (§6).
4. Admin rights require MFA (`aal2`) in both app and database (§5).
5. `.env.example` plan limits (15/15) differ from code defaults (10/10); budget comments disagree; one release doc
   carries old prices (§6.1, §6.6, §10).
6. The standalone/offline edition is a separate 5.4 MB hand-maintained HTML file, not built from `src/` (§1).
7. Notifications are local only; there is no remote push infrastructure (§8).
