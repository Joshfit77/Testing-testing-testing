# Releases, rollback, backups and incidents (first TestFlight build)

Written 2026-11-23 for release candidate `claude/rc-testflight-1`. Plain steps for the owner. Nothing here has been
done yet. Where a dashboard's wording differs slightly from what is written here, look for the nearest match.

## 1. What runs where

| Part | Where | Notes |
|---|---|---|
| Website and server code | Vercel (staging project) | The iPhone app is a native shell that opens this site, so most fixes reach testers without a new TestFlight build |
| Database, sign-in, photo storage | Supabase (a **separate staging project**, never the future production one) | `docs/TESTFLIGHT_FIRST_BUILD_GUIDE.md` Part B |
| iPhone app shell | App Store Connect / TestFlight | A new build only for native changes (permissions, plugins, icon, server address) |
| Payments | **Off.** No Stripe or RevenueCat keys on staging | `docs/security/PAYMENTS_BEFORE_LAUNCH.md` |
| AI coach | **Off** for the first build: leave `ANTHROPIC_API_KEY` blank on staging | Members see "temporarily unavailable" |

Staging must hold test accounts only. Do not invite real customers to a staging build, and do not copy real data into it.

## 2. Database changes (migrations)

The 75 files in `supabase/migrations/` run in order, once each. **There are no "undo" files**: a change is reversed by a
new migration that puts things back ("rolling forward").

Before every migration on a hosted project:

1. **Take a backup you hold yourself** (the free plan's own backups can't be relied on; section 4). On your computer, in
   the repository folder, with the Supabase CLI linked to the project (`npx supabase link`):
   ```
   npx supabase db dump --linked -f backup-YYYY-MM-DD-roles.sql --role-only
   npx supabase db dump --linked -f backup-YYYY-MM-DD-schema.sql
   npx supabase db dump --linked -f backup-YYYY-MM-DD-data.sql --data-only --use-copy
   ```
   Keep the three files somewhere private (they contain members' data); never commit them.
2. Apply to **staging first**: `npx supabase db push`. Then open the staging site and sign in.
3. Check every migration ran: Supabase → SQL Editor:
   `select count(*) from supabase_migrations.schema_migrations;` (75 on this release candidate).

The two newest migrations, and how each would be reversed if ever needed:

| Migration | What it does | Effect on an older app version | Reverse |
|---|---|---|---|
| 084 `workout_draft_revision` | Adds the column `workout_sessions.draft_rev` (default 0) | None: an older version ignores the column | Not needed. Dropping it would break the current app |
| 085 `admin_requires_mfa` | Admin rights in the database require the second sign-in step (`aal2`) | Admin tools need the authenticator; members unaffected | **Don't** without a decision: it would remove admin two-step protection. If an admin is locked out, use `docs/security/ADMIN_MFA.md` (recovery) instead |

## 3. Rolling back a bad release

- **Website:** Vercel → the project → **Deployments** → the last good deployment → **⋯** → **Instant Rollback** (or
  **Promote to Production**). Takes effect in about a minute, and the iPhone app shows it on next open. Check
  `https://<site>/api/health`: it shows the commit being served.
- **Database:** roll forward (section 2). Restore from your backup only for data loss (section 5), never to undo a
  code release.
- **iPhone build:** App Store Connect → the app → **TestFlight** → the bad build → **Expire Build**. Testers can
  install the previous build from the TestFlight app (**Previous Builds**). Then fix and upload a new build: re-runs of
  the workflow get a new build number automatically (`ios.yml`, `BUILD_NUMBER`).

## 4. Backups: what exists and what to decide

| Data | Covered by | Gap |
|---|---|---|
| Database (accounts, workouts, nutrition, journals, routes) | Your own dumps (section 2). Supabase's daily backups and point-in-time recovery come with **paid** plans: check Supabase → Database → Backups for what your plan includes | **On the free plan, assume no Supabase backup.** Before paying members: decide on Supabase Pro (daily backups) and whether to add point-in-time recovery (cost item) |
| Photos (progress, Body Scan) in Supabase Storage | **Not included in database backups** | Decide before launch whether photos need their own copy; for TestFlight test data, accept the gap |
| Code | GitHub | — |
| Secrets | Vercel, GitHub and Supabase settings | Keep a private list of **which** secrets exist and where they are set (never their values in a document) |

**Test a restore once before launch:** create a throwaway Supabase project, load the three dump files
(`psql -f roles.sql`, then `schema.sql`, then `data.sql`), point a local copy of the site at it, and sign in as a test
account. A backup that has never been restored is not yet a proven backup.

## 5. Incidents: first steps

Write down the time, what you saw and what you did as you go. Keep logs: Vercel → **Logs** and Supabase → **Logs**
keep only a short history on lower plans, so download what matters.

| What happened | Do this first | Then |
|---|---|---|
| **A member's account may be taken over** | Supabase → SQL Editor: `delete from auth.sessions where user_id = '<their id>';` (signs them out everywhere; a session already open lasts at most until its hour-long token expires). Ask them to reset their password from the app | If their email itself was taken over, contact them by another channel before changing anything |
| **A secret may have leaked** (in a screenshot, a chat, a commit) | Rotate it where it was issued: Supabase → Project Settings → API keys; Vercel env vars; App Store Connect → Users and Access → Integrations → **Revoke** the API key; GitHub → Settings → Secrets (replace). Redeploy Vercel after changing its variables | Check the provider's logs for use you don't recognise. A secret in a git commit stays in history: rotate it, don't just delete the line |
| **AI costs rising unexpectedly** (once AI is on) | Admin → **Flags** → turn **ai_coach** off (every AI feature stops at once; needs the admin authenticator) | Look at `AI_GLOBAL_DAILY_BUDGET_USD` and the monthly budget (`src/server/services/ai-budget.ts`); the daily cap already stops spending at the limit |
| **The site is down or showing errors** | Instant Rollback (section 3) | Check Supabase status and Vercel status pages |
| **Data lost or damaged** | Stop: don't make further changes to the affected rows. Take a fresh dump of the current state | Load your last good backup into a **new, separate** project and copy back only the affected rows. Never restore over the live project |
| **Member data seen by someone it shouldn't have been** (a possible breach) | Contain it (rotate keys, roll back, sign out sessions). Preserve logs | **Talk to counsel the same day.** Notification duties and deadlines depend on where members live and what data was involved; counsel decides who must be told and when |

Full procedures: BREACH_RESPONSE_RUNBOOK.md (possible breach), ACCOUNT_RECOVERY_RUNBOOK.md (account takeover); index in docs/operations/README.md.

### When the database is slow or not answering

What members see: the "you're still signed in, try again" page (`/try-again`, with the way back to the page they asked
for), the same page as when the sign-in service can't be reached. A server action (saving something) that needs the
member's profile and can't read it saves nothing; onboarding answers with its own "try again" message, but most other
actions that read the profile (for the time zone or settings) don't turn this into a friendly message yet (the save
fails without the usual wording). A member who has finished onboarding is never sent back to onboarding because their
profile couldn't be read: a profile read with no answer, a 5xx, or a 401/403 (the database not accepting the request,
for example after a signing-key change) is an outage. Only an account whose profile was read and has no row, or hasn't
finished, goes there (as does a 400, a query the database refused).

How it works (`src/lib/supabase/internal.ts`, `src/lib/supabase/read-error.ts`, `src/server/auth.ts`):

- Every server-side database **read** (GET/HEAD to the REST API) is given up after **8 seconds**, together with any
  stop signal the caller already set. It is tried once: the library's automatic retries don't repeat a read that ran
  out of time. A read answered with a 5xx is still retried by the library (up to 3 more times, about 7 seconds in
  all) before the page gives up.
- **Writes are never cut short** (POST/PATCH/PUT/DELETE, including database functions called with POST). Stopping the
  wait doesn't stop the database: the write could still finish, the member would be told it failed and might repeat
  it. Database functions that only read but are called with POST are therefore not covered either.
- "Couldn't be read" means no answer, a network error or a 5xx (and, for the profile, a 401 or 403). A 4xx (a query
  the database refused) otherwise keeps its old meaning, so a coding mistake isn't shown to members as an outage.
- The 8 seconds apply to every server-side read, including the service-role reads of maintenance jobs and exports, and
  a caller can't give a read longer. Each request of a paged scan has its own 8 seconds. A legitimately slow read at
  production scale would fail; the limit is `SERVER_READ_DEADLINE_MS` in `src/lib/supabase/internal.ts`.
- Sign-in (Auth) and file storage requests are not covered by the 8-second limit; Auth has its own outage handling.
- On its own this did not stop the server's memory growth under sustained load; that is fixed separately (see
  "Server memory under sustained load" below).

In the logs: `scope: "data.unavailable"` (with `where`: page or action, and the first part of the route; never the
query or the member) at most once every 10 seconds per place, with the number held back since. Many of these at once
means the database is slow or down: check Supabase → **Reports** and the Supabase status page before rolling back. A
release can't fix a database that isn't answering.

Pages that turn a failed read into the "try again" page today: Home, Nutrition, Progress, Plan, Train, Coach, and any
page behind the onboarded-member check (the profile read). On Home, Nutrition, Progress, Plan and Train a loader that
throws its read error for an outage goes there too. Not yet covered: some secondary reads on these pages (and the Faith
pages) still show an empty section; the member's plan reads as Free while it can't be read (Pro features are hidden,
nothing is changed); and on other pages a loader that throws its read error shows the error page (a 500) after about
8 seconds instead of "try again". See the known limitation in `docs/decisions/DECISIONS.md`.

### Server memory under sustained load

Until the change in `src/lib/abort-reason-stacks.ts`, a server under continuous traffic kept most of the page renders
it had finished and freed them only once requests paused: about 95-110 KB per request with the local load mix (signed-in
pages, `/api/v1` reads, food search, Bible chapters and server actions; no AI routes or AI-backed actions, whose keys
were blank, and no signed-out pages), so a
process capped at a 1 GB heap ran out of memory after about 8 minutes at about 20 requests a second (local
measurements). The cause was in how Next.js/React and Node interact, not in a cache of ours: React aborts each finished
render's cache controller with an Error, that Error's unread stack trace kept the `setImmediate` it was raised in, and
that Immediate kept the overlapping requests' contexts, and so on from one render to the next. Route handlers (the
`/api/` routes) kept nothing; page renders and server actions did. At server start (`register` in
`src/instrumentation.ts`) every `AbortController#abort` now reads its reason's stack once, which releases it.

Measured locally after the change (same mix, c=10, 1 GB heap cap): about 0.3-2 KB per request, the live heap level
at about 200-210 MB for 30 minutes (29,384 requests, no errors) and RSS about 600 MB. Not measured on hosted
infrastructure, and not measured on the AI routes and actions: those use `AbortSignal.timeout`, which never calls
`AbortController#abort`, so this change does not reach them (see the follow-up below).

Still worth keeping: an old-space cap (`NODE_OPTIONS=--max-old-space-size=` about 50-70% of the container's memory),
restart on crash, and an alert on RSS. If memory climbs steadily again under steady traffic, check that the
instrumentation hook still runs (it needs the Node.js runtime) and look for a newer Next.js/React that no longer
aborts with an Error whose stack is never read.

Follow-up, not yet measured: the AI requests (`src/server/services/provider-deadline.ts`, `src/app/api/ai/chat/route.ts`,
`src/app/api/biblical-ai/ask/route.ts`, the study-plan action) and the food lookups use `AbortSignal.timeout`. In a
standalone Node test, each such signal kept the request context that created it until its timer fired (up to 170
seconds for a study plan), and longer if something in that context pointed back at the signal. Before the AI features
are opened to members, load-test those routes; if they hold memory, give them the timer-and-AbortController deadline
that `withReadDeadline` (`src/lib/supabase/internal.ts`) already uses, keeping the time-out error the coach reports.

## 6. Contacts to keep in one private place

Supabase project owner login (with its two-step recovery codes), Vercel, GitHub, Apple Developer account holder,
App Store Connect API key owner, counsel. Each account should have two-step sign-in turned on.
