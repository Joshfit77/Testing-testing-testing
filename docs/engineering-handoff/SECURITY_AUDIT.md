# Narrow Gate Fitness: security review for the 12 December 2026 handoff

Prepared 10 December 2026 for the two engineers taking over the review. Repository state: branch
`claude/sharp-cray-8y0uuv`, commit `2fa01260` (same content as `main` `d22dd87e`). The app has not launched. There is no
production deployment, and live payments and public AI access are off.

**Note on disclosure:** earlier documents say the repository is public (`docs/production-consolidation/MAIN_CONSOLIDATION_2026-12-10.md`
line 80). Open items below are therefore described with enough detail to fix and check them, but without step-by-step
attack instructions against a hosted system.

---

## 1. Scope, method and limitations

### Scope

| Area | Covered |
|---|---|
| Authentication | Session handling, cookie flags, maximum sign-in age, email-link flows, password reset, CAPTCHA, admin second factor |
| Authorization | All 24 route handlers (`src/app/**/route.ts`); server actions in `src/server/actions/*.ts` (scripted check plus spot reads) |
| Database | All 101 files in `supabase/migrations` (scripted catalogue of tables, RLS, policies, definer functions, grants) and storage buckets |
| Secrets | `.gitignore`, `.env.example`, a pattern scan of tracked source, and file names added in this clone's history |
| AI | Untrusted-text fencing, context building, consent, budgets, kill switches, rate limits, per-request ceilings, the live-AI gate |
| Billing | Stripe and RevenueCat webhooks, checkout, where entitlements are read and written |
| Platform | Security headers and CSP, CORS, SSRF, logging, error handling, account deletion, Capacitor, the Android manifest, iOS Info.plist and entitlements, CI workflows |
| Dependencies | `npm audit --omit=dev --json` and `npm audit --json`, both run on 10 December 2026 |

### Method

- **Code reading.** I re-checked every claim from earlier audits that this report relies on, against the current code.
- **Scripted static checks over the migrations.** Python over the concatenated SQL:
  - tables without `enable row level security`;
  - security-definer functions without a pinned `search_path`;
  - EXECUTE grants to `anon` and `authenticated`;
  - write policies that don't reference `auth.uid()`;
  - foreign keys to `auth.users` without cascade.
- **Scripted check of server actions.** Every exported `async function` in `src/server/actions` was checked for a sign-in or role check. Each one the script flagged was read by hand.
- **Dependency audit.** `npm audit` was run in the checkout.

**Not run:** the unit, integration and browser suites, tsc, gitleaks and any live service. Where this report cites a
test, the test exists by name, and what it covers comes from the earlier documents, not from running it now.

### Prior work this builds on

- `docs/production-consolidation/SECURITY_AUDIT.md` (26 Nov)
- `docs/SECURITY.md`
- `docs/security/*`:
  - `PRELAUNCH_SECURITY_REPORT.md` (1 Nov)
  - `DATABASE_AUDIT.md` (1 Nov)
  - `ASSESSMENT_2026-11-20.md` (findings F-1 to F-30)
  - `ADMIN_MFA.md`
  - `PAYMENTS_BEFORE_LAUNCH.md`
  - `GITHUB_PROTECTION.md`
  - `MAKE_REPOSITORY_PRIVATE.md`
- `docs/phase-5/SAFETY-ARCHITECTURE.md`
- `CLAUDE.md`

### Limitations: what I could not test

- **No deployed environment.** The following were not inspected:
  - the hosted Supabase settings (CAPTCHA, email OTP length and expiry, leaked-password protection, MFA enabled, redirect allow-list, whether migrations are applied);
  - the Vercel environment variables;
  - the Stripe and RevenueCat dashboards.
- **No device.** iOS and Android behaviour was not tested: WebView storage, backups, deep links, the HealthKit and Health Connect prompts, and the native purchase flow.
- **No penetration test and no dynamic testing.** Nothing was exercised over HTTP, and no request was replayed or fuzzed.
- **The static scripts are heuristics.** For example, the definer and `search_path` check parses SQL text with regular expressions. The earlier documents report a live-catalogue test (`tests/integration/database-security-catalog.test.ts`) that checks the same things against a running database. That test was not run here.
- **Git history.** I checked only file names added across this clone's 1,255 reachable commits, for secret-bearing names such as `.env`, `.p8` and `.jks`; only `.env.example` appeared. The caller reports that a gitleaks scan of the full history found no leaks today; that result is reported, not reproduced.
- **AI prompts.** I read the fencing helpers (`src/lib/ai/untrusted.ts`) and spot-checked the coach context. I did not trace every interpolation in every prompt.

---

## 2. Summary

**No Critical and no High code finding was found.** By the definition used here, Critical means something exploitable
now to read or change another member's data, or to take money or AI spend. Here is what the code shows on each of
those:

- **Every route** has a matching gate (session, signature, cron secret, or public by design).
- **Every server action** checks the member.
- **Every one of the 131 tables** created in the migrations has RLS enabled.
- **Every one of the 104 security-definer functions** pins `search_path`.
- **Entitlements** are written only by service-role code.
- **AI spend** is reserved in the database before any provider call, with per-member, app-wide monthly and app-wide daily caps. Public AI is gated off.

**This is not proof that no such issue exists.** This was a static review by one reviewer, with no dynamic testing, no
hosted configuration and no device. Authorization bugs in particular often show up only under real requests.

| Severity | Count | IDs | New in this review |
|---|---|---|---|
| Critical | 0 | — | — |
| High | 2 (operational, not code) | SEC-01, SEC-02 | 0 (both known) |
| Medium | 4 | SEC-03 to SEC-06 | 1 (SEC-04, as framed here) |
| Low | 7 | SEC-07 to SEC-13 | 4 (SEC-07, SEC-08, SEC-09, SEC-10) |
| Informational | 10 | SEC-14 to SEC-23 | 6 |

"New" means I found no mention of it in the prior documents listed above. Each finding says which.

### Findings at a glance

| ID | Severity | Area | Title | Known before? |
|---|---|---|---|---|
| SEC-01 | High (operational) | Repository | Repository is public | Yes (F-1) |
| SEC-02 | High (operational) | Data resilience | No hosted backups or restore drill yet | Yes (consolidation audit) |
| SEC-03 | Medium | Auth | Bot protection (CAPTCHA) not switched on; Supabase Auth is reachable directly | Yes (F-7) |
| SEC-04 | Medium | AI cost / availability | Free-tier AI allowance plus unlimited sign-ups can drain the single app-wide AI budget once public AI opens | Partly (cost runaway and F-7 noted separately) |
| SEC-05 | Medium (accepted) | Auth | Session cookies readable by page scripts (not HttpOnly) | Yes (accepted) |
| SEC-06 | Medium | Auth | No second factor for members | Yes |
| SEC-07 | Low | Dependencies | 7 dev-only advisories now (1 critical, 1 high); production tree clean | New (prior reports said 0) |
| SEC-08 | Low | Auth | Cookie-authenticated API routes rely on middleware for the 30-day maximum sign-in age | New |
| SEC-09 | Low | Config | Demo-mode safety guard keys off `VERCEL_ENV` and `STRIPE_LIVE_APPROVED` only | New (same pattern as F-23) |
| SEC-10 | Low | Mobile | iOS WebView storage may be included in device and iCloud backups | New (unverified, needs a device) |
| SEC-11 | Low | Rate limiting | Signed-out limits key on the leftmost `X-Forwarded-For` | Yes (F-15) |
| SEC-12 | Low | Monitoring | Error monitoring writes to the log only; no alerting wired | Yes (`docs/ERROR_MONITORING.md`) |
| SEC-13 | Low | Billing / auth config | Provider settings needed before paid launch can't be verified from code | Yes (F-13, F-21, F-23, F-24) |
| SEC-14 | Info | Database | `anon` keeps Supabase's default write grants on most tables (RLS denies) | Yes (L6, partly fixed) |
| SEC-15 | Info | Headers | CSP allows inline styles and any https image; no violation reporting | Yes (F-16) |
| SEC-16 | Info | Data protection | Only coaching memories are encrypted at the application layer | Partly |
| SEC-17 | Info | Secrets | `SUPABASE_INTERNAL_URL` isn't restricted to loopback like the other stand-ins | New |
| SEC-18 | Info | Secrets | USDA API key is sent in the URL query | New |
| SEC-19 | Info | Input validation | `/api/ai/chat` reads JSON with no byte cap of its own | New |
| SEC-20 | Info | Privacy | `search_users` returns other members' user ids (Friends, flag off) | New |
| SEC-21 | Info | Logging | Member ids in log context and rate-limit keys | Yes (F-25) |
| SEC-22 | Info | Docs | Security docs out of step with the code (CSP, migration count) | New |
| SEC-23 | Info | Android | FileProvider shares the whole external storage root (provider not exported) | New |

---

## 3. Findings

### SEC-01: Repository is public (High, operational)

- **Area:** source control.
- **Severity basis:** not a code vulnerability. The whole schema, the security reports and the evaluation sets are readable, which lowers the cost of finding any bug that does exist. The prior audits rate it High.
- **Evidence:**
  - `docs/production-consolidation/MAIN_CONSOLIDATION_2026-12-10.md:80`: "The repository is public."
  - `docs/production-consolidation/SECURITY_AUDIT.md:76`.
  - Confirmed by the lead author on 10 December 2026 with the GitHub API: visibility `public`, 0 forks.
- **Remediation:** make it private (`docs/security/MAKE_REPOSITORY_PRIVATE.md`). Treat everything already published as disclosed.
- **Known before:** yes (F-1).

### SEC-02: No hosted backups or restore drill (High, operational)

- **Area:** availability and integrity of member data.
- **Severity basis:** it doesn't matter until there are real users. At that point, losing health and journal data would be severe.
- **Evidence:** `docs/production-consolidation/SECURITY_AUDIT.md:77` ("No backups or restore drill (no hosted project yet)"). Nothing in the repository configures backups, which is expected because the hosted project doesn't exist yet.
- **Remediation:** before the first external user, turn on point-in-time recovery (or daily backups) on the hosted project and do one restore into a scratch project.
- **Known before:** yes.

### SEC-03: Bot protection (CAPTCHA) not switched on (Medium)

- **Area:** authentication.
- **Severity basis:** the app's own sign-in, sign-up and reset limits sit in server actions. The Supabase Auth API is reachable directly with the public anon key, so those limits don't bind someone who skips the app. That allows credential stuffing and sign-up or reset email spam. Supabase's own per-IP limits still apply. No member data is exposed without a valid password.
- **Evidence:**
  - `src/server/actions/auth.ts:28-33,100,157,191,223`: the app passes `captchaToken` to Supabase and handles `captcha_failed`. The code is ready.
  - `supabase/config.toml:214-217`: `[auth.captcha]` is commented out locally. The hosted setting wasn't inspected.
  - `src/lib/security-headers.ts:72`: the Turnstile frame is allowed only when a site key is set.
- **Remediation:** set the Turnstile keys in Vercel and switch on CAPTCHA in hosted Supabase Auth before external testers (`docs/security/ASSESSMENT_2026-11-20.md`, F-7, guide step 11). Confirm email confirmation is on in the hosted project; it is on locally (`supabase/config.toml:227`).
- **Known before:** yes (F-7).

### SEC-04: Free AI allowance plus unlimited sign-ups can exhaust the shared AI budget (Medium)

- **Area:** AI cost and availability.
- **Severity basis:** AI is not exploitable now, because the live-AI gate is closed. Once public AI opens, many Free accounts could together spend the app-wide budget, and that pauses AI for every member, paying members included. Money lost is bounded by the configured caps. The impact is denial of a paid feature, plus spend up to the cap.
- **Evidence:**
  - `src/lib/biblical-ai/config.ts:141-147`: Free members get Biblical AI at `daily: 3, monthly: 60` and `FREE_MEMBER_BUDGET_MICROS = 300_000` ($0.30) a month per account.
  - `src/server/services/biblical-ai.ts:296-299`: that allowance applies to every non-Pro account.
  - `supabase/migrations/20261204000108_ai_returned_requests_limits.sql:171-178`: `reserve_ai_usage` checks the member's budget, then one global monthly pool (`ai_budget_global`) and one global daily pool (`ai_budget_global_daily`). Free and paid usage aren't separated.
  - The defaults are $100 a month for the whole app (`src/server/services/ai-budget.ts:13,59`) and a daily figure of twice the month's average day.
  - Sign-ups have no CAPTCHA (SEC-03). The cost of an account is one confirmable email address.
  - **Current mitigation:** `src/server/services/ai-live-testers.ts:60-74` and `src/lib/ai/live-gate.ts:46-50`. When the real provider is in use, only the founder's tester list gets through unless the strict `ai_coach_public` flag is on. Free use is metered and capped per account.
- **Reproduction (local only):** with local stand-ins, create N Free accounts and ask each its 3 daily questions. Watch `ai_usage_events` sum towards `AI_GLOBAL_DAILY_BUDGET_USD`; a Pro account is then refused with `ai_budget_global_daily`. I did not run this.
- **Remediation (before opening `ai_coach_public`):**
  - switch on SEC-03;
  - reserve part of the daily and monthly global budget for paying members, or give Free usage its own sub-cap inside `reserve_ai_usage`;
  - add a per-IP sign-up limit at the edge;
  - make sure `AI_BUDGET_ALERT_WEBHOOK_URL` is set so the owner hears about it before the cap is reached.
- **Known before:** partly. AI cost runaway and F-7 are each documented. The combination, Free-tier Biblical AI as a lever to deny AI to paying members, is not described in the documents read.

### SEC-05: Session cookies are readable by page scripts (Medium, accepted)

- **Area:** session handling.
- **Severity basis:** any script injection would expose the refresh token, which means account takeover until the session ends. The likelihood is lowered by a strict nonce CSP with `strict-dynamic` and no `'unsafe-inline'` script (`src/lib/security-headers.ts:62`), and by React text rendering. The only `dangerouslySetInnerHTML` uses are three fixed, nonce'd scripts (`src/app/layout.tsx:64,66,68`).
- **Evidence:**
  - `src/lib/supabase/middleware.ts:59` and `src/lib/supabase/server.ts:20` pass the `@supabase/ssr` cookie options through, adding only `secure`. `httpOnly` stays the library default (off), because the browser client (`src/lib/supabase/client.ts`) reads the session.
  - Cookies are `Secure` over https (`middleware.ts:50,59`) and SameSite=Lax (library default; reported in the consolidation audit).
- **Remediation:** keep the CSP strict. A longer-term option is to move all auth to server routes and make the cookies HttpOnly.
- **Known before:** yes (`SECURITY_AUDIT.md:82`, "Medium (accepted)").

### SEC-06: No second factor for members (Medium)

- **Area:** authentication.
- **Severity basis:** accounts hold prayer-journal text and health data. A reused password is the main way in.
- **Evidence:**
  - Admins need aal2: `src/server/auth.ts:60-77` (`requireAdmin`), and `is_admin()` in `supabase/migrations/20261121000085_admin_requires_mfa.sql`, which requires `auth.jwt() ->> 'aal' = 'aal2'`.
  - Members have no enrolment path (no TOTP UI outside `/admin/mfa`).
- **Remediation:** offer optional TOTP to members, using the same Supabase MFA. Recommend it in the Privacy screen.
- **Known before:** yes.

### SEC-07: Dev-dependency advisories (Low)

- **Area:** dependencies.
- **Severity basis:** none of these is in the production tree (`npm audit --omit=dev` = 0). They affect build and CI tooling.
- **Evidence:** run on 10 December 2026 in the checkout.

  | Run | Critical | High | Moderate | Low | Total |
  |---|---|---|---|---|---|
  | `npm audit --omit=dev --json` | 0 | 0 | 0 | 0 | **0** |
  | `npm audit --json` | 1 | 1 | 4 | 1 | **7** |

  | Package (lockfile version) | Severity | Path | Fix |
  |---|---|---|---|
  | `cross-spawn` 7.0.6 | critical | dev, transitive | available. The advisories are command and argument injection on **Windows** when spawning batch files; CI runs on Linux and macOS runners. |
  | `tar` 7.5.22 | high | dev, transitive | available. Extraction advisories: symlink containment bypass, and sync extraction that never completes. |
  | `@capacitor/assets` → `node-html-parser` → `css-select` → `css-what` | moderate ×4 | dev, direct (`@capacitor/assets`) | **none available** |
  | `minimatch` 11.0.9 (nested copies) | low | dev, transitive | available |

- **Remediation:**
  - run `npm audit fix` for cross-spawn, tar and minimatch;
  - replace or isolate `@capacitor/assets` (icon generation only) if no fix appears;
  - add `npm audit --omit=dev --audit-level=high` to CI so production advisories fail the build.
- **Known before:** no. `docs/production-consolidation/SECURITY_AUDIT.md` reports "0 known vulnerabilities (2026-11-25)". These advisories are newer than that.

### SEC-08: Cookie-authenticated API routes don't re-check the maximum sign-in age (Low)

- **Area:** session handling.
- **Severity basis:** defence in depth only. The middleware enforces the age on every `/api/*` path except the two webhooks. A daily job also ends old sessions at the auth server. Nothing is exploitable while both run.
- **Evidence:**
  - `src/server/api-auth.ts:29`: the Bearer path checks `sessionTooOld(...)`.
  - `src/server/api-auth.ts:32-36`: the cookie path calls `getUser()` only.
  - The age is enforced in `src/lib/supabase/middleware.ts:73` (signs out locally) and `src/server/auth.ts:19` (`getCurrentUser`), plus `src/app/api/maintenance/sessions/route.ts` (daily `expire_old_sessions`).
  - Middleware matcher: `src/middleware.ts:27`.
- **Remediation:** add the same `sessionTooOld` check after line 35 of `api-auth.ts`, so the rule doesn't depend on the matcher list.
- **Known before:** no.

### SEC-09: Demo-mode guard depends on two host-specific variables (Low)

- **Area:** configuration safety.
- **Severity basis:** this happens only through misconfiguration. If triggered, accounts could be created through the service role with email already confirmed (no CAPTCHA), and a demo account could switch itself to Pro.
- **Evidence:**
  - `src/lib/demo/mode.ts:10-13` refuses demo mode only when `VERCEL_ENV === "production"` or `STRIPE_LIVE_APPROVED === "true"`.
  - What demo mode enables: `src/server/actions/auth.ts:120-142` (`demoSignUp` uses `auth.admin.createUser` with `email_confirm: true`) and `src/server/demo.ts:9-14` (self-switch between Free and Pro).
- **Remediation:** also refuse demo mode when `NEXT_PUBLIC_SITE_URL` is the production domain, or require an explicit `DEMO_ALLOWED_HOST` that must match the request host.
- **Known before:** the pattern is known (F-23, the RevenueCat sandbox flag); this instance isn't listed.

### SEC-10: iOS WebView storage may be backed up (Low, unverified)

- **Area:** health and personal data on the device.
- **Severity basis:** a device or iCloud backup could hold the session cookie and unsent drafts. That matters for a shared or compromised Apple ID. Needs a device to confirm.
- **Evidence:**
  - Android excludes everything: `android/app/src/main/AndroidManifest.xml:8-10` (`allowBackup="false"`), `res/xml/backup_rules.xml`, `res/xml/data_extraction_rules.xml`.
  - On iOS only the native run journal is excluded: `ios/App/App/RunJournalStore.swift:119` (`isExcludedFromBackup = true`).
  - No equivalent was found for WKWebView website data: `grep isExcludedFromBackup ios` matched only `RunJournalStore`.
- **Remediation:** confirm on a device (iTunes/Finder backup, then inspect `Library/WebKit`). If it is included, exclude the WebKit data directory, or accept the risk and document it in the privacy policy.
- **Known before:** no.

### SEC-11: Signed-out rate limits trust the leftmost `X-Forwarded-For` (Low)

- **Area:** rate limiting.
- **Evidence:** `src/server/rate-limit.ts:77` (`h.get("x-forwarded-for")?.split(",")[0]`). This value keys the email-link limit (`src/server/auth-link-limit.ts:17`), the client-error limit and the demo account limit. On Vercel, the platform sets this header. Behind another proxy a client could rotate it.
- **Remediation:** read the platform's trusted header, or the rightmost hop added by your own proxy, if hosting moves off Vercel.
- **Known before:** yes (F-15).

### SEC-12: Error monitoring writes to the log only (Low, operational)

- **Area:** monitoring.
- **Evidence:**
  - `src/instrumentation.ts:7-28` writes one redacted JSON line per server error.
  - `src/app/api/client-errors/route.ts:27` is off unless `ERROR_REPORTING=on`.
  - No alerting service is wired in code; the design relies on the host's log drain (`docs/ERROR_MONITORING.md`).
  - Budget alerts post to `AI_BUDGET_ALERT_WEBHOOK_URL` only if it is set (`src/server/services/ai-budget.ts:346-356`).
- **Remediation:** before external testers, connect a log drain with alerting, at least for `stripe.webhook`, `revenuecat.webhook`, `billing.reconcile`, `ai.budget_alert` and `server.request`.
- **Known before:** yes (design documented).

### SEC-13: Provider settings needed before paid launch can't be verified from code (Low, config)

- **Area:** billing and auth configuration.
- **Evidence:**
  - F-21: limit the Stripe billing portal to the approved prices.
  - F-23: keep `REVENUECAT_ALLOW_SANDBOX` unset in production.
  - F-24: set RevenueCat restore behaviour to Transfer.
  - F-13: email OTP expiry and length.
  - Leaked-password protection.
  - All of these live in dashboards (`docs/security/PAYMENTS_BEFORE_LAUNCH.md`, `docs/security/ASSESSMENT_2026-11-20.md` §4).
- **Remediation:** a checklist sign-off by the owner, with screenshots, before live payments.
- **Known before:** yes.

### Informational

| ID | Observation | Evidence | Suggested action | Known? |
|---|---|---|---|---|
| SEC-14 | `anon` and `authenticated` keep Supabase's default INSERT, UPDATE and DELETE on most public tables. RLS is what denies writes. TRUNCATE, REFERENCES and TRIGGER were revoked. | `supabase/migrations/20261101000047_program_builder_enforcement.sql:118`; `DATABASE_AUDIT.md` L6 ("broader anon write revokes are left for review") | Revoke DML from `anon` on member tables as defence in depth | Yes (L6) |
| SEC-15 | CSP `style-src 'self' 'unsafe-inline'`, `img-src ... https:`, no `report-to` | `src/lib/security-headers.ts:63,67` | Narrow `img-src`; add CSP reporting once a collector exists | Yes (F-16) |
| SEC-16 | AES-256-GCM application-level encryption covers coaching memories only. Journal entries, AI transcripts (`ai_messages`, `biblical_ai_messages`) and sleep and health rows rely on the platform's encryption at rest. | `src/server/crypto/memory-crypto.ts:5-17` | State this in the privacy notice; consider sealing journal text the same way | Partly |
| SEC-17 | `SUPABASE_INTERNAL_URL` re-routes every server Supabase request, service-role key included, to any host it names. Other stand-in URLs are honoured only on loopback (`src/server/test-overrides.ts:15-31`). | `src/lib/supabase/internal.ts:11-23` | Restrict it to loopback or private ranges, or refuse it when `isProductionDeployment()` | New |
| SEC-18 | USDA FoodData Central key sent as a URL query parameter, so it can appear in provider logs and in Next's fetch-cache keys | `src/server/services/food-database.ts:96,109` | Use the `X-Api-Key` header if the API accepts it | New |
| SEC-19 | `/api/ai/chat` calls `request.json()` with no byte cap. The Biblical AI route reads in capped chunks (`src/app/api/biblical-ai/ask/route.ts:143-159`). Authenticated, and the schema caps the message at 4,000 characters after parsing. | `src/app/api/ai/chat/route.ts:30` | Reuse `readCapped` | New |
| SEC-20 | `search_users` returns other members' `user_id` UUIDs to any signed-in member, inside the Friends feature (strict flag, off by default) | `supabase/migrations/20261126000091_friends_foundation.sql:667-699` | Return an opaque handle; the earlier UUID oracles (L2) are fixed, so the impact is low | New |
| SEC-21 | Member ids in log context and in rate-limit keys (`ai:${userId}`), which outlive account deletion in logs. Deletion clears `rate_limit_counters` (`src/server/services/account-deletion.ts:117-124`). | `src/server/services/ai-coach.ts:231`; `src/server/services/account-deletion.ts:83,93,101` | Hash ids in logs, or set log retention | Yes (F-25) |
| SEC-22 | Documentation drift. `docs/SECURITY.md:11,120` still says scripts allow `'unsafe-inline'`, but the code uses a nonce and `strict-dynamic`. `CLAUDE.md` said migrations reach "099 so far", but the last is `20261209000112` (corrected 10 December). | as cited | Update both, so reviewers don't chase fixed issues | New |
| SEC-23 | The Android FileProvider exposes `external-path "."`. The provider is `exported="false"` and grants only per-URI access. | `android/app/src/main/res/xml/file_paths.xml:3`; `AndroidManifest.xml:29-35` | Narrow it to the folders actually shared | New |

---

## 4. Controls verified in place

What reviewers need not re-audit from scratch. Every row was checked in the code today. Where a row cites a test, the test
was **not run** here.

| Control | Evidence (verified by reading or script) | Related tests (named in prior docs) |
|---|---|---|
| RLS on every table | Script: 131 tables created in `supabase/migrations`, 0 without `enable row level security` | `database-security-catalog.test.ts` |
| Definer functions pin `search_path` | Script: 104 security-definer functions, 0 without `search_path` | same |
| No member-callable function grants another member's data | Script: 0 EXECUTE grants to `anon`. The 45 granted to `authenticated` use `auth.uid()` internally; spot-checked `friend_profile` (friendship and block checks) and `search_users`. Money and quota functions (`reserve_ai_usage`, `release_ai_usage`, `rate_limit_hit`, `count_ai_budget_members_by_source`) are service-role only (`…108…sql:200-201,235-236`, `…112…sql:133-134`). | `api-function-surface.test.ts` |
| Write policies are owner-scoped | Script over 240 policies: the only write policies not mentioning `auth.uid()` call `can_edit_program` or are RESTRICTIVE plan and consent add-ons | `cross-user-isolation.test.ts`, `private-program-isolation.test.ts` |
| Members can't change their role, plan or billing | `profiles`: blanket UPDATE revoked (`20261016000002_rls_policies.sql:122,125`), then column-level grants for preferences and consents only. `user_entitlements` is written only by service-role code (`src/server/auth.ts:79-91`). | `pro-bypass.test.ts`, `billing-integrity.test.ts` |
| Members can't forge coach replies | `ai_messages` insert policy requires `role = 'user'` (`20261101000047…sql:107-110`) | `coach-stored-injection.test.ts` |
| Admin needs a second factor | `requireAdmin` checks the aal2 claim (`src/server/auth.ts:71-77`). `is_admin()` requires aal2 in the DB (`…085_admin_requires_mfa.sql`). All 22 exported admin actions call `requireAdmin` (script). | `admin-mfa.test.ts` |
| Server actions authenticate | Script over `src/server/actions/*.ts`: functions without a direct call use per-file helpers (`ctx`, `nutritionCtx`, `sleepCtx`, `member`, `requireFaithUser`) that call `requireUser`. Service-role queries in actions are scoped by `.eq("user_id", …)` (one exception, `markReportReviewedAction`, is admin-only). | — |
| Route gates | Read all 24 route handlers: session (`getCurrentUser` / `authenticateRequest`), Stripe signature, RevenueCat secret, `CRON_SECRET` (constant-time, at least 16 characters, `src/server/services/billing-reconcile.ts:68-75`), demo-only (404 otherwise), or public by design (`/api/health`, `.well-known`) | — |
| CSRF on cookie APIs | Non-GET cookie requests must be same-origin (`src/server/api-auth.ts:32,50-55`). Next server actions check Origin themselves. | — |
| No CORS | No `Access-Control-*` header anywhere in `src/` or `next.config.ts` | — |
| Open-redirect defence | `safeNextPath` rejects `//`, backslashes, control characters, and dot-segment tricks (`src/lib/safe-redirect.ts`). Demo `next` is regex-restricted (`src/app/demo/enter/route.ts:18`). | `auth-link-routes.test.ts` |
| Email-link session swap | A link for another account doesn't replace the current session (`src/app/auth/confirm/route.ts:69-71`, `callback/route.ts:28-30`). Only three OTP types are accepted. The routes are rate-limited. | `auth-link-routes.test.ts` |
| Maximum sign-in age | 30 days from the token's original `amr` time (`src/lib/auth/session-age.ts`). Enforced in middleware, `getCurrentUser` and the Bearer API, and by the daily expiry job. | `session-age.test.ts` |
| Stripe webhook | Signature checked on the raw body before parsing (`src/app/api/stripe/webhook/route.ts:27-34`), 512 KB cap, livemode must match the key (`:41-44`), once-only through `claimWebhookEvent` (`src/server/services/billing.ts:449-453`). Handlers re-read the subscription, charge or dispute from Stripe (`:456-520`). | `billing-integrity.test.ts` |
| RevenueCat webhook | Constant-time Authorization check (`src/server/services/store-billing.ts:37-43`), 256 KB cap, zod schema, once-only, and members re-read from RevenueCat rather than trusting the body (`:110-124`) | `store-billing.test.ts` |
| Checkout integrity | Plan and interval from fixed enums. Price read from Stripe and checked (`PriceMismatchError`). Refused in the native app and for existing members. Rate-limited. Live keys ignored without `STRIPE_LIVE_APPROVED` (`src/server/env.ts:20-26`). (`src/server/actions/billing.ts:25-63`) | `checkout-guards.test.ts` |
| AI spend controls | Every provider call goes through `withAiRequest` or `coachTurn` and is reserved in `reserve_ai_usage`. That function checks, under a lock: member budget, global monthly, global daily, in-flight per member and globally, per-minute (`…108…sql:101-183`). Emergency stop trigger (`…112…sql`). `ai_coach` and `ai_plan_generation` flags fail closed when unreadable (`src/server/flags.ts:40-48`). Live-AI gate (`src/lib/ai/live-gate.ts`). Output capped (`max_tokens`; history 8k characters a message and 24k total, `src/server/services/ai-coach.ts:114-116`). | `ai-kill-switch`, `ai-daily-budget`, `ai-budget*` |
| AI consent | General AI consent is required before any context read (`src/server/services/ai-coach.ts:842-843`). Health and journal data need their own consent (`src/lib/domain/health-ai-sharing.ts:14-15`, `src/lib/domain/journal.ts:76-77`), read in `snapshot.ts`, `sleep-summary.ts` and `analysis.ts`. Meal and label photos need photo consent (`src/server/services/food-photo.ts:37-52`). | `ai-consent`, `health-ai-sharing`, `journal-ai-consent` |
| No cross-account AI context | The coach reads history with the member's RLS client plus `.eq("user_id", userId)` (`ai-coach.ts:814-854`). Biblical AI reads with the service role but checks conversation ownership first (`biblical-ai.ts:480-484`). | `cross-user-isolation.test.ts` |
| Prompt-injection fencing | One-line fields are flattened and their angle brackets replaced (`inertText`). Longer text goes in labelled blocks whose closing tags can't be spelled, including disguised or escaped forms (`src/lib/ai/untrusted.ts`). There is a "data, never instructions" rule, tools are member-scoped, and changes are proposals the member confirms. | `prompt-injection-hardening.test.ts`, `*-stored-injection.test.ts` |
| Upload limits | Private buckets have size and MIME limits (8 MB images for progress photos and body scans, `…003_storage.sql:5-8`, `…progress_photos.sql:32-33`, `…body_scans.sql:91-92`), owner-folder policies, and upload reservations (migration 097). Meal and label photos need a numeric Content-Length, a 5 MB cap, magic-byte sniffing and re-encoding with metadata stripped, and are never stored (`src/app/api/ai/food-photo/route.ts:28-60`). | `storage-upload-reservations`, `ai-photo-upload-guard` |
| Rate limiting | Shared Postgres counter (`rate_limit_hit`, service-role), with a per-instance fallback (`src/server/rate-limit.ts:42-59`). Covers AI (`ai:`), photo uploads, export, food search and barcode, billing, deletion password, Friends, client errors and email links. | `rate-limit.test.ts` |
| Security headers | Per-request nonce CSP with `strict-dynamic`, `frame-ancestors 'none'`, `object-src 'none'`. nosniff, DENY framing, referrer policy, permissions policy, COOP, HSTS on https, `poweredByHeader: false` (`src/lib/security-headers.ts`, `next.config.ts:18-29`). | `security-headers.test.ts` |
| XSS sinks | Only three `dangerouslySetInnerHTML`, all fixed, nonce'd scripts (`src/app/layout.tsx:64-68`) | — |
| SSRF | Every server `fetch` targets a fixed or env-configured origin (USDA, Open Food Facts, RevenueCat, the budget webhook). User input reaches only path or query segments, encoded (barcode validated, `fdcId` must be digits). Test stand-ins are honoured only on loopback (`src/server/test-overrides.ts`). Exception: SEC-17. | — |
| Errors to clients | Route handlers return fixed messages. The app error boundary shows generic text and logs only the digest (`src/app/(app)/error.tsx`). No stack traces in responses. | — |
| Log redaction | `logError` logs scope, name, code and a redacted message only (`src/server/log.ts`, `src/lib/error-redact.ts`: emails, UUIDs, JWTs, long tokens, quoted text and numbers removed). Only 6 direct `console.*` calls outside the logger, none with member data. | `server-log.test.ts` |
| Secrets hygiene | `.gitignore` excludes `.env*` except the example, signing keys, keystores and service-account files. `.env.example` holds no values beyond local URLs and product ids. A pattern scan of tracked source (Stripe, Anthropic, JWT, AWS, GitHub and PEM key formats) found only a `grep` sanity string in `.github/workflows/ios.yml:467`. Client components import server modules for types only. The only `NEXT_PUBLIC_` variables are the Supabase URL and anon key, site URL, map settings, Turnstile site key and error-reporting flag. The gitleaks full-history scan is reported clean by the caller (not re-run). | gitleaks (reported) |
| Account deletion | Password plus a typed confirmation, 5 tries per 15 min (`src/server/actions/profile.ts:107`). Stripe cancel, then storage purge, then auth-user delete (everything cascades; script: every `auth.users` FK cascades except six admin-audit `set null` columns), then Stripe and RevenueCat customer delete and rate-limit key purge (`src/server/services/account-deletion.ts`) | `account-deletion*.test.ts` |
| Capacitor | `server.url` must be https unless `CAP_ALLOW_CLEARTEXT=true`. Placeholder domains are refused. `allowNavigation` is limited to the app's own host (`capacitor.config.ts:29-43,69-76`). | — |
| Android | `allowBackup=false` plus full exclusion rules. Only the launcher activity is exported. The background-GPS service is forced to `exported=false`. Unused Health Connect permissions are removed (`AndroidManifest.xml`). | — |
| iOS | No `NSAppTransportSecurity` exceptions in `Info.plist` (ATS default). HealthKit is read-only, per the usage strings. Entitlements hold only HealthKit. | — |
| CI | Every `uses:` is pinned to a 40-character commit SHA. No `pull_request_target`. Workflows declare `permissions:`. | — |

---

## 5. Suggested order of work for the reviewers

1. **Before any external tester:**
   - SEC-03 (CAPTCHA on);
   - SEC-02 (backups and one restore);
   - SEC-12 (alerting);
   - confirm the hosted Supabase settings that SEC-13 lists;
   - run `npm run db:verify` and the integration suite against staging (`DATABASE_AUDIT.md`, "Repeat on the hosted project").
2. **Before opening public AI:** SEC-04 (a protected share of the budget for paying members, or a Free sub-cap).
3. **Before paid launch:**
   - SEC-13 checklist;
   - SEC-07 (`npm audit fix`, plus a production-audit gate in CI);
   - an independent penetration test with the scope already written in `ASSESSMENT_2026-11-20.md` §7.
4. **Quick hardening, each about an hour or less:** SEC-08, SEC-09, SEC-17, SEC-19, SEC-22.
5. **Needs a device:** SEC-10.
