# Database verification (`npm run db:verify`)

Written 2026-12-11 (E-03a). `scripts/verify-database.sql` checks that a database has every object the deployed code
relies on, in the expected shape, after migrations are applied. It covers migrations 001 to 133 (in detail from 106
on), the scheduled database job, and the member-facing AI switches. It is **read only**: it runs inside one
`READ ONLY` transaction, so Postgres refuses any write, and it rolls back at the end. It reads the catalog, the
migration history, pg_cron's job table, a few named feature flags and the AI budget settings row. It reads no member's
data: the only member-related reads are two counts (accounts whose retired faith setting is false, for migration 103's
check, and how many live AI testers have access, shown as information).

Tested so far: the local Supabase stack only (`tests/integration/verify-database.test.ts`), including the "pg_cron
not installed" path, the pg_cron run-history warnings (against stand-in job tables) and the "admin guard before the
first write" check, all in a scratch database the test creates and drops. It has **not been run against staging or
production yet**, and not on a read replica.

## Running it

### Locally

```bash
npm run db:verify          # uses DB_URL, default the local Supabase CLI database
```

### Against staging or production (read only)

1. **Get the connection string from the secret store.** That is the password manager or the database provider's
   dashboard, wherever the owner keeps it. Never paste it into a chat, an issue, a commit, a shared terminal
   recording or a command line that is saved to shell history. Read it into an environment variable without echoing
   it:

   ```bash
   read -rs STAGING_DB_URL && export STAGING_DB_URL     # paste, press Enter; nothing is shown or saved
   ```

   A `~/.pgpass` file (mode 600) with the password and a connection string without it works too.
2. **Use the least-privileged role that can read what the script reads.** That means the catalog (every role can),
   `supabase_migrations.schema_migrations`, `cron.job` and `cron.job_run_details`, and in `public` the tables
   `feature_flags`, `profiles` (one count), `ai_live_testers` (one count) and `ai_budget_settings`. The provider's
   default `postgres` role can read all of these. A role that cannot read `cron.job` makes the pg_cron check **fail**
   ("could not check: permission denied ..."). It does not pass silently.
3. **Run it, staging first:**

   ```bash
   psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/verify-database.sql
   ```

   Run it the same way against production, but only after the owner has approved the production migration it
   follows. The script itself changes nothing, but it still connects to the live database.
4. **Read the result.** The output contains no secrets and no member data: object names, counts and switch states
   only. It can go into a release record.
   - `PASS: N checks ok.` and exit status 0 means every check passed.
   - `PASS: N checks ok, W check(s) NOT verified (...)` and exit status 0 means nothing failed, but W checks could not
     be verified. Their blocks read `NOT VERIFIED (n)` in the summary, and each is listed as a WARNING note with the
     reason. A warning is **not** a pass of that check. Decide for each one whether it is acceptable for this
     database (for example no pg_cron on a scratch copy), or run with `-v strict=1` so that any warning fails the run.
   - `ERROR:  db:verify FAILED: K of N checks failed` and a non-zero exit status: each failed check is listed as
     `[block] kind object [expectation]: reason`. Do not route member traffic to a deployment whose database fails.
     Re-run the named migration, or roll back the deployment (`RELEASE_ROLLBACK_AND_INCIDENTS.md`).
5. `unset STAGING_DB_URL` when finished.

### Options (psql variables)

| Variable | Default | Meaning |
|---|---|---|
| `member_ai` | `off` | What the member-facing AI switches must be. `off`: both assistants are closed to members (today's rule). `on`: both open, and the master switch `ai_coach` is not off. `any`: not checked; the check is reported as a WARNING. Anything else fails. |
| `verbose` | unset | `-v verbose=1` also lists every individual check. |
| `strict` | `0` | `-v strict=1`: a check that could not be verified (a WARNING) fails the run with `db:verify FAILED (strict)`, listing each one. Use it where pg_cron and the migration history must be present. |
| `verify_inject` | empty | Extra expectation lines, separated by `;`. The tests use it to prove that each kind of check fails when its object is missing. Not needed in normal use. |

## What each block proves

The summary shows one row per block. Blocks from 106 on are lists of expectations, one per line
(`<block> | <kind> | <object> | <expectation>`). One checker evaluates all of them, and the kinds are listed at the
top of the script. Later migrations replace earlier functions, so each block checks the **current** shape. A function
that a later migration redefined is checked in that migration's block as well: for example `release_ai_usage`,
`reserve_ai_usage` and `claim_ai_request` keep their migration 114 checks in block 114 and add what migration 115
changed in block 115.

| Block | Proves |
|---|---|
| base (001-105) | At least 122 migrations recorded (one per migration file through 133). Row level security on every public table. Photo quota triggers and reservation-only upload policies. Byte limits count the new file. Photos cannot be replaced. Policies call permission helpers once per statement. `is_admin()` requires a second factor (aal2). Members cannot write the retired faith setting. The "unspecified sex" trigger exists. `onboarding_drafts` is private. `member_awards` and billing tables are not writable by members. All eight `server_created_at` triggers exist. |
| 106 | Every exercise-media column, with its type, nullability and defaults. All ten constraints, including "reviewed needs reviewer, credential and date". The replacement foreign key, the current-version index and the `updated_at` trigger. Writes are admin-only through `exercise_media_admin_write`. |
| 107 | `ai_live_testers` exists with RLS on, no policies, and no table rights for `public`, `anon` or `authenticated`, so nobody can add themselves. `is_ai_live_tester(uuid)` is security definer with a fixed `search_path`, and members cannot execute it. The latency and answer-source columns and their checks exist. The `ai_coach_public` flag row exists. |
| 108 | `ai_returned_requests` is server-only (RLS on, no policies, no member rights), with its columns, the positive-charge check, the cascade foreign key and both indexes. |
| 109 | `ai_usage_events.request_id` and the partial unique index (one request id, one charge). `claim_ai_request` has its exact signature and result, takes the member's advisory lock, and only the service role can execute it. |
| 110 | `ai_budget_member_counts` is server-only, with its first-of-month check. `count_ai_budget_members()` can only be executed by the service role. |
| 111 | The fat target limit is 900 g (`fat_g <= 900`). |
| 112 | Paid/granted/free counts are server-only. `ai_budget_settings` is readable by administrators only, through the admin-read policy, has no write policy, and members have no write rights. It is a single row with bounded values. The audit table is append-only (no UPDATE, DELETE or TRUNCATE right even for the service role, plus both append-only triggers). The two admin functions are security definer and `anon` cannot execute them. In each body (comments ignored), the `is_admin()` guard and its `raise exception 'ai_budget_not_admin'` come **before the first write statement** (`insert into`, `update ... set`, `delete from`, `merge into`, `truncate`), and the first write, the update and the audit insert follow in that order. The emergency-stop trigger is on `ai_usage_events` (BEFORE INSERT). |
| 113 | The `biblical_ai_planner_timeout_rollback` flag row exists. Its value is not checked: it is an operator's switch. |
| 114 | The failure-kind columns (default `'unknown'`, generated `failure_class`) and their checks. The incident and free-failures settings. The audit action `failure_incident`. `ai_failure_incident()` and the new `release_ai_usage(uuid,bigint,text)`, `reserve_ai_usage` and `claim_ai_request` bodies are present and service-role only. The old `release_ai_usage(uuid,bigint)` is gone. `admin_set_ai_failure_incident` is guarded by `is_admin()` before its first write, like the other admin functions. |
| 115 | `ai_returned_requests.pause_lifted` (boolean, not null, default false). `admin_lift_ai_failure_pause(uuid,text)` returns an integer, is security definer with `search_path=public`, can be executed by `authenticated` but not by `public` or `anon`, and its `is_admin()` guard and `raise exception 'ai_budget_not_admin'` come before its first write; its body then takes the member's metering lock (`pg_advisory_xact_lock(hashtextextended('ai_usage:' ...`) and writes to `admin_audit_logs`, in that order. `admin_find_member_by_email(text)` returns a uuid, is security definer, stable, with `search_path=public`, and only the service role can execute it. `release_ai_usage` and `claim_ai_request` can return the `'incident_signal'` row, and `reserve_ai_usage`'s slow-down leaves out lifted failures (`not r.pause_lifted`). |
| 116 | `readiness_check(text[],text[],text,text[])` returns jsonb, is security definer and stable with an empty `search_path` (stored as `search_path=""`; every name in its body is qualified), and only the service role can execute it (not `public`, `anon` or `authenticated`). Its body has, in order: the 50-marker cap (`'too many readiness markers'`), the function and column marker lookups, the migration history read, the pg_cron job and last-run reads, `'server_uptime_seconds'`, the feature flag read, and the counts it answers with. Its `lock_timeout = '1s'` setting and its comment are not checked. |
| 117 | Visitors (`anon`) hold no writes on representative member tables and cannot read `feature_flags`; members can. Trigger functions are not executable by any API role; `has_plan`, `can_edit_program` and `is_own_coach_reply` are member-only, `is_admin()` is callable by both. |
| 118 | `job_runs` is server-only (RLS on, no member or visitor rights). `record_job_run`, `run_expire_old_sessions` and `job_freshness` are not executable by API roles (the service role may call `record_job_run` and `job_freshness`), and the session job records its runs. |
| 119 | `refuse_under_18_birth_year()` (security invoker, empty `search_path`, not executable by API roles) refuses a new or changed birth year under 18, through the `profiles_birth_year_adult` trigger (BEFORE INSERT OR UPDATE OF birth_year). |
| 120 | `password_change_events` is service-role only (RLS on, no policies, no rights for `public`, `anon` or `authenticated`), with its columns, defaults, cascade foreign key and index. The `on_auth_user_password_changed` trigger on `auth.users` records each changed password. `confirm_password_change_by_reset_link(uuid)` and `password_change_hold_until(uuid,integer)` are security definer, service-role only, with the five-minute and hold markers in their bodies. |
| 121 | `onboarding_requires_acceptances()` runs as the member and refuses a first onboarding completion without the three acceptances and a birth year, through its BEFORE UPDATE OF onboarding_completed_at trigger. |
| 122 | Neither `anon` nor `authenticated` holds INSERT on `ai_conversations` or `ai_messages`. Each has exactly three policies (SELECT, UPDATE, DELETE of the member's own rows), so no insert policy is left. |
| 123 | `password_reset_link_sessions` is service-role only, with its columns, keys and index. `record_reset_link_session(uuid,uuid)` and `reset_link_session_open(uuid,uuid,integer)` are security definer, service-role only, with the one-day clean-up, owner check and minutes window in their bodies. |
| 124 | `refuse_member_clearing_birth_year()` and its `profiles_birth_year_kept` trigger (BEFORE UPDATE OF birth_year): a member's own update cannot clear a stored birth year. |
| 125 | `member_daily_insert_counts` is service-role only, keyed by member and table. `member_daily_insert_ceiling()` (5,000 a day, members only) is not executable by API roles, and each of the 28 logging tables has its statement-level AFTER INSERT trigger that sees the new rows. |
| 126 | `my_records_held(uuid)` returns jsonb, is security definer and stable with an empty `search_path`, is executable by `authenticated` only, answers nothing for another id, and reads the four kinds of records held plus sign-in history. |
| 127 | Data only (a privacy draft version row): only the migration record is checked here; `tests/unit/legal-versions-db.test.ts` checks the row against the app. |
| 128 | `my_records_held` gives a sign-in event's IP address only when the member made the request. |
| 129 | `member_daily_insert_ceiling_by_requester()` (counted against the requesting member, ceiling from the trigger argument) is not executable by API roles, and each of the 28 remaining member-writable tables has its trigger with its own ceiling. `daily_steps_day_range()` and its trigger keep new or moved step days from two years back to two days ahead. |
| 130 | `member_open_invite_limit()` is not executable by API roles, and a row-level BEFORE INSERT trigger on `accountability_invites` and `friend_invites` keeps at most five open invites per member, rows of the same statement included. A `body_match` line pins the limit of exactly 5, the exclusive per-member lock (`pg_advisory_xact_lock(`, not `_shared`) and the count of that member's own unused, unexpired invites. The invite tables, `faith_journeys`, `faith_journey_attempts` and `user_blocks` have the requester-based ceiling (500, 500, 500, 5,000 and 1,000 a day). |
| 131 | `workout_sessions_client_id_fixed()` (security invoker, empty `search_path`, not executable by API roles) refuses a different client id for a saved workout, through the `workout_sessions_client_id_fixed` trigger (BEFORE UPDATE OF client_id, every writer); a `body_match` line pins that any different value is refused. `activation_events` has the requester-based ceiling (20,000 a day). |
| 132 | `password_change_events.later_changes` (integer, not null, default 0) exists. `record_password_change()` (security definer, empty `search_path`, not executable by API roles) still adds a row for each password change, up to 20 a day per account (UTC days), and after that updates the account's newest row (time now, reset-link mark cleared, `later_changes` counted), so the account-deletion hold still reads the latest change; `body_match` lines pin the limit of exactly 20, the UTC day and the newest-row ordering. The `on_auth_user_password_changed` trigger on `auth.users` still runs it. |
| 133 | `activation_on_workout_write()` (security definer, `search_path=public`, not executable by API roles) still runs from the `workout_sessions_activation_write` trigger (after insert or update of status or draft, each row). A `body_match` line pins the finish check's per-exercise lookup: the exercise query names only this workout, the sets query only that exercise, the owner is compared in the loop, and it stops at the first completed set, so a finish reads only its own workout's sets. |
| 136 | `ai_consent_needs_onboarding()` (security invoker, empty `search_path`, not executable by API roles) and its `profiles_ai_consent_needs_onboarding` trigger (BEFORE UPDATE OF ai_data_consent_at): a member's own update that turns AI data sharing on needs onboarding finished and a birth year; turning it off is always allowed, and the service role is unaffected. |
| pg_cron | Where pg_cron is installed, `faith-journeys-settle` exists and is active, runs in this database every 15 minutes (`*/15 * * * *`), and calls `public.faith_journeys_settle_due()`, which exists. If it is missing or wrong, the check **fails**. A failed last run, no run in 45 minutes, or no run recorded at all is a WARNING (the block then reads `NOT VERIFIED`): the job exists, but it is not shown to run. **Where pg_cron is not installed, the check is a WARNING saying the job is NOT verified.** It never reports a pass. (Migration 053 allows a database without pg_cron. Journeys then settle only on page load and check-in.) |
| member AI | With `member_ai=off`, neither `ai_coach_public` (live AI coach for members) nor `biblical_ai` is on. A missing row counts as off, because the app treats these flags strictly. An information line shows the master switch `ai_coach`, `meal_photo`, the **number** of live AI testers with access, the emergency stop and any declared provider incident. The script only reads these switches and never changes them. |

The migration history is checked per migration as well. A migration whose objects exist but which is not recorded in
`supabase_migrations.schema_migrations` (for example one applied by hand) is a WARNING, not a pass.

## What it cannot prove

- **Behaviour.** It checks that objects exist, how they are shaped and who may use them. It does not run any function.
  Whether a limit is enforced correctly, a budget is settled correctly or a policy admits exactly the right rows is
  proved by the integration tests against the local database, not by this script.
- **Function bodies beyond markers.** A `body` check looks for named pieces of text in order, and text inside a
  comment would also match. Because it matches substrings, it cannot tell `>= 5` from `>= 50` or a lock from its
  `_shared` form. Where such a detail is the point of the check, a `body_match` line uses regular expressions (in
  order, comments ignored) that end at a word boundary or at the next token. It is still text, not behaviour. A
  `guard_first` check ignores comments and proves that the guard text comes before the
  first write statement it can recognise. It does not parse PL/pgSQL. It cannot see a write made by calling another
  function (`perform`, `select f()`) before the guard, and it does not prove that the guard's `if` really ends in the
  `raise`. It needs Postgres 15 or later (`regexp_instr`); on an older server the check fails with "could not check".
- **Anything it does not list.** It does not look for unexpected extra objects, extra grants on functions it does not
  name, or extra policies, apart from the explicit checks ("no policies", "no write policy", "RLS on every public
  table", "no member write policy on billing tables").
- **Whether the admin guard admits the right people.** The admin functions are executable by `authenticated` by design.
  The script proves that the `is_admin()` check comes before their first write statement and that `is_admin()`
  requires a second factor. It cannot prove who holds the admin role.
- **The app's own settings.** Environment variables (for example `AI_GLOBAL_HARD_CAP_USD`, `READINESS_MEMBER_AI`, AI
  provider keys), the server-side live-AI gate, storage bucket settings, Auth settings and the deployed code version are
  outside the database. `GET /api/health/ready` checks the deployment side (`docs/operations/ALERT_RULES.md`).
- **Isolation level.** The open-invite limit (migration 130) takes a per-member lock and then counts that member's
  open invites. That serializes two requests for the same member only under READ COMMITTED, where the count after the
  lock wait sees the other request's committed rows. READ COMMITTED is Postgres's and PostgREST's default. Members
  cannot choose another level through the API, and the app's server code does not set one. Under REPEATABLE READ or
  SERIALIZABLE the count would use the snapshot taken before the wait. Any future server code that opens its own
  transaction at a stricter level and inserts invites must not rely on this limit. This is reasoned from how Postgres
  takes snapshots; the two-session test in `member-insert-ceiling-coverage.test.ts` runs under READ COMMITTED only.
- **The future.** A pg_cron job that exists and is active can still fail on its next run. The readiness route and the
  stale-job alert watch that.
- **Databases without pg_cron.** The scheduled job is reported as not verified and nothing more.
- **Migrations 134 and later.** The script has a marked placeholder after block 133. Until a block is added there, a
  newer migration is not checked beyond the base and member-AI blocks (and `verify-database.test.ts` fails until the
  base count and a block for it are added).

## Adding a block for a new migration

Copy the placeholder after block 133 and list one line for every object the migration adds or changes:

- tables, with `rls`, `policy_count` or `policy`, and `no_grant` for member roles
- columns, with type and `not null`
- constraints and indexes, with a piece of their definition
- functions, by exact argument types, with `security_definer search_path=...`
- `no_execute` for `public,anon,authenticated` and `execute` for the role that should call them
- for anything an administrator calls, a `guard_first` line proving the `is_admin()` check and its `raise` come
  before the first write

A new pg_cron job is one `cron_job` line in the pg_cron block. Then run `npm run db:verify` locally and
`npx vitest run --project integration tests/integration/verify-database.test.ts`.
