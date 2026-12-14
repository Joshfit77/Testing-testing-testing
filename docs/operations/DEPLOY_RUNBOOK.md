# Deploy runbook: migrate before deploy (E-05a)

Written 2026-12-11. This covers how the website and server code reach staging or production, in which order the
database changes, how to check a deploy, and how to undo one. Related documents:

- `.github/workflows/deploy-web.yml`: the deploy workflow. It is **inert**: nothing runs until a professional sets the
  repository variable `DEPLOY_WEB_ENABLED` to `true`.
- `docs/operations/SECRET_NAME_INVENTORY.md`: every secret and setting name (names only).
- `docs/operations/RELEASE_ROLLBACK_AND_INCIDENTS.md`: rollback, backups and incidents in general.
- `docs/operations/DATABASE_VERIFICATION.md`: `scripts/verify-database.sql`.
- `docs/operations/BACKUP_AND_RESTORE.md`: taking and restoring a backup.

**Status: nothing has been deployed with this.** The workflow has never run on GitHub. What was tested, all locally:

- the migration step's logic, against a scratch database: no history; pending files applied and recorded; a re-run
  applies nothing; a failing file is rolled back and not recorded; a database ahead of the commit is refused; an
  out-of-order file is refused; a bad file name is refused;
- the settings check;
- the environment-protection check (missing environment, no required reviewers, production branch rules), the
  re-read of the hook's branch before the hook call, and the stop when a third commit is served, against stand-ins
  for the GitHub API and the site (not against GitHub itself);
- the deploy-hook call and the health and readiness polling, against a local stand-in server;
- `tests/unit/deploy-workflow.test.ts`, which guards the workflow's shape.

Production does not exist yet.

## 1. Who approves what

| Action | Who decides | How it is enforced |
|---|---|---|
| Turning the deploy workflow on (`DEPLOY_WEB_ENABLED=true`) | The owner, after a professional has reviewed this runbook and the workflow (E-05a/E-05c) | Repository variable. Without it, both jobs are skipped |
| Any deploy to **staging** | The owner or a professional the owner names | GitHub environment `staging` with required reviewers; typed confirmation `deploy-staging` |
| Any deploy to **production**, including its migrations | **The owner, in writing, every time** (CLAUDE.md: no production action without approval) | GitHub environment `production` with the owner as required reviewer and deployment branches limited to `main`; typed confirmation `deploy-production`; a ticked backup confirmation; the workflow refuses a commit that is not on `main` |
| Merging into `main` | The owner | Branch protection (outside this runbook) |
| Rolling back code | Whoever is on call may roll back code at once (it only restores a version that was already approved) | Host dashboard |
| Rolling back a **migration** | The owner, with a professional | By hand, after a backup (section 7) |

The workflow checks, before anything changes, that the target's environment exists with required reviewers and, for
production, that it allows deployments from `main` only. It refuses to run otherwise. This matters because GitHub
creates a missing environment on first use with no reviewers, and a job in it then reads repository or organization
secrets of the same name.

Required reviewers on environments are not offered on every GitHub plan for private repositories. On such a plan the
workflow refuses every run. Do not remove the check: a professional replaces it with another approval gate (for
example limiting who can start the workflow, as `ios.yml` does with `github.triggering_actor`) and records why.

## 2. The order, and why

Every deploy follows the same order:

1. Back up (production: always; staging: before a risky migration).
2. **Apply the new migrations to the database.**
3. Verify the database with `scripts/verify-database.sql`. It is read only and expects member-facing AI off, unless the environment variable `DEPLOY_MEMBER_AI` says `on` (keep it equal to the host's `READINESS_MEMBER_AI`; see SECRET_NAME_INVENTORY.md).
4. **Deploy the code.**
5. Check that `/api/health` serves the deployed commit and that `/api/health/ready` answers ready.
6. Run the smoke checks (section 8).

The database goes first because each new release's code needs that release's database objects, and the app's
migrations are written to be safe under the *previous* code. The reverse is not true.

### 2.1 The current release: migrations 114 to 136

| Migration | New code against the old database | Old code against the new database | Order |
|---|---|---|---|
| 114 `ai_failed_request_protection` | **Fails.** The server passes the new `p_failure_kind` argument to `release_ai_usage`, which the old database does not have | Works, but sends **spurious budget alerts** (it reads the new outcome row as an alert) | **Code and migration ship together, database first.** Keep the gap between steps 2 and 4 short. With both assistants off for members, few or no AI requests run in that gap, so few or no spurious alerts are expected. That is reasoned, not measured. If alerts arrive in that window, they are this, not a budget problem (`docs/phase-5/FAILED-REQUEST-PROTECTION.md`, deploy note) |
| 115 `ai_failure_pause_lift` | Works. The admin "lift a pause" form reports that the change could not be saved | Works. 114-era code ignores the extra `incident_signal` row | Database first |
| 116 `readiness_check` | `/api/health/ready` answers 503 (not ready). That is safe: `/api/health` is unaffected | Works. Older code never calls it | Database first |
| 117 `defence_in_depth_grants` | Works. The new code reads feature flags with the service key | **Older code can't read feature flags.** It read them as a signed-out visitor, which 117 stops. Unreadable flags fail closed: the AI switches (`ai_coach`, `ai_plan_generation`) and every strict feature (both assistants for members, Friends, accountability, meal photos, coach feedback) count as off. Two non-strict switches count as on: `signups` and `food_search`. If either is switched off on that deployment, it is open until the new code is live | Database first; keep the gap short. On a deployment where `signups` is switched off, deploy straight after the migration. Production does not exist yet, so its first deploy runs the new code only |
| 118 `scheduled_jobs` | `/api/health/ready` answers 503 (its schema marker is missing). The `/api/maintenance/sessions` route reports a failure. Run records are skipped and logged as `jobs.record` | Works. Older code ignores `job_runs`. pg_cron starts expiring sessions in the database each night | Database first |
| 119 `profile_birth_year_adult` | Works. The new code reads the birth year it already read; the database just doesn't refuse an under-18 one | Works. The app's forms already refuse an age under 18, so it never sends one; a member's direct API call with one is refused | Database first |
| 120 `password_change_events` | Password resets work (marking the change is logged as `auth.password_change_mark`). **Account deletion is refused** with "We couldn't check your account right now", because the hold check it calls is missing | Works. Every password change is recorded, but older code doesn't mark reset-link changes, so a member who resets in the gap waits 24 hours before they can delete the account | Database first; keep the gap short |
| 121 `onboarding_requires_acceptances` | Works. The onboarding page sends a member with no record of the sign-up acceptances to accept them first; the database just doesn't insist yet | Works for every member who signed up through the app. A member with no acceptance record (an account made outside the app) can't finish onboarding and sees "We couldn't finish setting up your plan" until the new code, which asks them to accept first, is live | Together: the migration just before the code (the gap affects only accounts made outside the app) |
| 122 `coach_rows_written_by_server` | Works. The new code saves the coach's conversation and the member's question with the service key, as it already saved replies | **The coach can't save a member's message.** Older code saves the conversation and question with the member's own session, which 122 no longer allows, so every coach turn fails with a general error. Nothing is charged: the allowance is reserved only after the question is saved | Code first, then the migration (with both assistants off for members, only testers are affected in the gap) |
| 123 `reset_link_sessions` | **Password resets are refused.** The reset page asks for a new link and the new password is not accepted, because the code can't record or find the session the reset link opened (logged as `auth.reset_link_record` and `auth.reset_link_check`). Nothing else is affected | Works. Older code doesn't use the new table; it lets any recent emailed-link session choose a password, as before | Database first; keep the gap short |
| 124 `profile_birth_year_kept` | Works. The code doesn't depend on it | Works. The app never clears a birth year; a member's direct API call that tries is refused | Either; database first |
| 125 `member_daily_insert_ceiling` | Works. The code doesn't depend on it | Works. Only a member adding more than 5,000 rows a day to one logging table is refused | Either; database first |
| 126 `member_records_held` | Works, but the data export's `records_about_you` section says the records "couldn't be read just now" instead of listing them; the rest of the export is unaffected | Works. Older code doesn't call the new read-only function | Database first |
| 127 `privacy_draft_version` | Works. The server lists the new privacy-draft version itself before it records an acceptance (`registerLegalVersions`); if that listing fails, a sign-up skips the privacy record and onboarding asks the member to accept it | Works. Older code shows and records the earlier draft version, which stays listed | Either; database first |
| 128 `records_held_own_ip_only` | Works. The code doesn't depend on it | Works. Older code calls the same function; its export now leaves out the IP address of sign-in events a staff member caused | Either; database first |
| 129 `member_daily_insert_ceiling_all` | Works. The code doesn't depend on it | Works. A member adding more than 5,000 rows a day to one of the remaining member-writable tables (50,000 program exercises, 10,000 program days, 20,000 meal-plan entries) is refused, and a step day more than two years back or more than two days ahead is refused for everyone. The app writes far less, and steps only up to a year back and one day ahead | Either; database first |
| 130 `invite_and_journey_limits` | Works. The code doesn't depend on it | Works. A member already holding five open invite codes (accountability) or links (friends) can't add another, even in one request that adds several; the app already stops at five. A member adding more than 500 invites, 500 journey starts, 5,000 journey attempts or 1,000 blocks in a day is refused. The app writes one per tap | Either; database first |
| 131 `workout_client_id_fixed` | Works. The code doesn't depend on it | Works. A saved workout's client id can no longer be changed (the app never changes it; writing the same id again, as the finish does, is fine). A member adding more than 20,000 first-workout activation records in a day is refused; each workout adds at most four | Either; database first |
| 132 `password_change_events_daily_rows` | Works. The code doesn't depend on it | Works. Each password change is still recorded and still holds account deletion for 24 hours unless it was made from a reset email's link. An account keeps at most 20 rows a day; later changes that day update its newest row. No password change is refused | Either; database first |
| 133 `activation_finish_lookup` | Works. The code doesn't depend on it | Works. Finishing a workout records the same first-workout activation events as before, and now reads only that workout's own sets instead of, at worst, every set the member has logged | Either; database first |
| 134 `founder_ai_testing` | Works. Founder live testing stays closed: the server can't read the founder's status, so it refuses (outside the demo) or simulates (in it), exactly as when no approval exists. With no `FOUNDER_AI_TEST_MAX_USD` set, the server never asks | Works. Older code ignores the new tables and functions. The tester list still opens live AI for its testers on older code; the new code no longer does | Either; database first |
| 135 `privacy_draft_outside_services` | Works. The server lists the new privacy-draft version itself before it records an acceptance (`registerLegalVersions`); if that listing fails, a sign-up skips the privacy record and onboarding asks the member to accept it | Works. Older code shows and records the earlier draft version, which stays listed | Either; database first |
| 136 `ai_consent_needs_onboarding` | Works. The code checks onboarding and an age itself before turning AI data sharing on, and every AI feature refuses a member who hasn't finished setting up their profile | Works. The app's pages already send a member who hasn't finished onboarding to it; if one turns AI data sharing on from a screen left open, the database refuses and they see "Couldn't save your choice". Turning it off always works | Either; database first |

The orders conflict: 120 and 123 must reach the database before the code, and 122 after it. Migrations are applied
in number order (the workflow and `supabase db push` refuse to skip one), so one gap has to be accepted. While both
assistants are off for members (true for this release), the gap after 122 affects only testers, so the safe order is:

1. Apply **114 to 136** (all of them, in order, as the workflow does) and verify the database.
2. Deploy the code **straight after**. Until it is live, coach turns fail for testers (122); members are not affected.
3. Run the smoke checks.

Never deploy this code to a database that does not have 114, 118, 120 and 123: AI requests, the readiness check,
account deletion and password resets would fail. If the assistants are ever on for members when a release like this
ships, apply 114 to 121, deploy the code, then apply 122 to 136 straight away instead: the gap then refuses password
resets (123) for those minutes, and members can ask for a new link afterwards. Production does not exist yet, so its
first deploy runs the new code against a database with every migration, and none of these gaps apply.

When a later release adds migrations, add a row here for each and update this heading.
`tests/unit/docs-consistency.test.ts` fails while the newest migration is missing from this table.

### 2.2 Automatic deploys from the host must be off for production

If the host deploys every push to `main` by itself (Vercel's default for a git-connected project), new code can go live
**before** its migrations. Before production exists, a professional must make sure production code goes live only
through this procedure. For example: turn off automatic production deploys on the host, or deploy only by the hook or
CLI this workflow calls. Staging can keep automatic deploys while it holds test accounts only, provided its database is
migrated first.

## 3. Before a production deploy: backup

1. Take a backup you hold yourself: `docs/operations/BACKUP_AND_RESTORE.md` (`scripts/ops/backup-database.sh`), or
   the three `supabase db dump` commands in `RELEASE_ROLLBACK_AND_INCIDENTS.md` section 2. Keep it outside the
   repository. It contains members' data.
2. Confirm it is readable (the backup script writes checksums and row counts).
3. Only then tick `backup_taken` when starting the workflow. The workflow cannot check this; it records that a person
   said so.

## 4. One-time: the database's migration history

The workflow applies the files in `supabase/migrations/` that are not yet recorded in
`supabase_migrations.schema_migrations` (the table `supabase db push` keeps). It refuses to run when:

- **The table does not exist.** This happens when the database was built by pasting `supabase/setup-all.sql` into the
  SQL editor (the TestFlight guide's route). Record the history once, by hand, with a professional:
  1. Run `scripts/verify-database.sql` against it. A `PASS` shows the schema matches the commit it was built from.
  2. Record the versions that commit contains, for example with the Supabase CLI's `migration repair --status applied`
     for each version, linked to that project.
  3. Check the count: `select count(*) from supabase_migrations.schema_migrations;`.
- **A file is older than the newest recorded version but was never applied** (out-of-order history). A person decides
  whether it was applied by other means (then record it) or must be applied by hand.
- **The database has versions this commit does not have.** Deploying older code over a newer database is refused.
  Roll forward instead (section 7).

Each pending file runs in its own transaction with a 15-second lock timeout and is recorded in the same transaction.
A failure rolls that file back and stops the run. Earlier files stay applied, as with `supabase db push`.

## 5. Deploying with the workflow (once enabled)

1. Staging first, always, with the same commit.
2. GitHub → Actions → **Deploy website (inert until enabled)** → **Run workflow**. Choose `target`, set `ref` (for
   production a commit already on `main`), type `deploy-<target>` exactly, and for production tick `backup_taken`.
3. The `check` job (no secrets) checks the request and that the target's environment exists with required reviewers
   (production: deployments from `main` only), then runs typecheck and the unit tests.
4. The `deploy` job waits for the environment's reviewers. Once approved it:
   1. checks the environment's protection again, and every setting, before anything changes, so a missing host secret
      stops the run here;
   2. migrates;
   3. verifies;
   4. reads the head of `DEPLOY_HOOK_BRANCH` again and calls the host only if it is still the commit being deployed;
   5. waits up to 25 minutes for `/api/health` to serve the commit, then up to 5 minutes for `/api/health/ready`. If
      the site starts serving a third commit (neither the one it served before nor this one), the run stops at once:
      roll back (7.1).
5. The run summary lists the migrations applied and the commit served. Keep it with the release record.

**Freeze merges into the hook's branch while a deploy runs**, from starting the workflow until the run is green. The
hook builds whatever its branch points at when the host starts the build. The workflow re-reads the branch right before
calling the hook, but it cannot stop a merge that lands after that call and before the host starts building. Such a
commit could go live without its migrations. If the run stops because the branch moved, the database is already
migrated for the commit you chose. Either start a new run for the new head (its own migrations are then applied first)
or deploy the chosen commit another way.

Only one deploy per target runs at a time, and a running one is never cancelled by a newer one.

## 6. The host step (placeholder; the host is not decided)

The documents so far assume Vercel (`RELEASE_ROLLBACK_AND_INCIDENTS.md` section 1). The workflow's deploy step is a
host-neutral **placeholder**. It calls a deploy hook (`DEPLOY_HOOK_URL`, an environment secret) and requires the
commit being deployed to be the current head of the branch the hook builds (`DEPLOY_HOOK_BRANCH`). The health check
then confirms the exact commit is served. Without those names the run stops in the settings check, **before** the
database is touched.

A deploy hook cannot name a commit, so a small window remains between calling it and the host starting its build
(section 5: freeze merges). A host CLI that deploys the exact checked-out commit closes that window and is preferred.

A professional replaces or confirms this step once the host is chosen (E-05a/E-05c), for example with the host's CLI
deploying the exact checked-out commit and pinned to an exact version. The rules stay:

- deploy only after the migrate and verify steps;
- keep host credentials in the target's environment, not the repository;
- never run a package's install scripts in a job that holds the database secret;
- make `/api/health` report the commit (Vercel sets `VERCEL_GIT_COMMIT_SHA` for git deploys; otherwise set
  `NGF_BUILD_SHA`).

## 7. Rolling back

### 7.1 Code (first and usually only step)

Host → the project → Deployments → the last good deployment → **Instant Rollback** (or Promote). Check
`/api/health` for the commit. The database **stays migrated**: the app's migrations are written so the previous code
keeps working against them. For migration 114 the previous code works but sends spurious budget alerts until the fix
is redeployed. Prefer fixing forward: a new commit, deployed through this runbook.

### 7.2 A migration (rare; owner and professional)

Rolling back a migration is a change to a live database. Do it only when the migration itself is the problem.

1. Take a fresh backup (section 3).
2. **Roll the code back first** to the last commit before the change. For 114 this is required: code that passes
   `p_failure_kind` fails once 114 is reversed.
3. Reverse the migrations **newest first**, each in one transaction, using the statements in each migration's header:
   - **116**: `drop function if exists public.readiness_check(text[], text[], text, text[]);` After this,
     `/api/health/ready` answers 503. That is safe.
   - **115**: drop `admin_lift_ai_failure_pause(uuid, text)`; re-run `release_ai_usage` and `reserve_ai_usage` from
     migration 114; drop the column `ai_returned_requests.pause_lifted`. The audit rows stay.
   - **114**: drop the three-argument `release_ai_usage`; re-run `release_ai_usage` and `reserve_ai_usage` from
     migration 108 and `claim_ai_request` from migration 109; drop `admin_set_ai_failure_incident(integer, text)` and
     `ai_failure_incident()`; drop the new columns listed in the header. Its `failure_incident` audit rows stay, so the
     audit table's action check must keep allowing them.
4. Remove the reversed versions from `supabase_migrations.schema_migrations` in the same transaction, so the history
   matches the database and a later deploy re-applies them.
5. Run `scripts/verify-database.sql`. It checks objects through migration 116 (blocks 106 to 116), so after
   reversing a migration that migration's checks fail. That is expected; every other block must pass.

"Re-run the function from migration N" means the exact `create or replace function` text from that file.
**Prepare the full rollback script before the production deploy and rehearse it on a local or scratch copy.** Do not
write it during an incident. The same rule as `RELEASE_ROLLBACK_AND_INCIDENTS.md` applies: never restore a backup over
the live project to undo a release. A backup is for data loss.

## 8. Smoke checks after every deploy

On staging, with test accounts only:

1. `/api/health` shows the deployed commit; `/api/health/ready` answers `{"ok":true,...}` (HTTP 200).
2. `scripts/verify-database.sql` passed in the run (or run it by hand: `DATABASE_VERIFICATION.md`).
3. Sign in with a test account; log a workout, a meal and a journal entry; sign out and in again; they are still
   there.
4. Both assistants are closed to members: the coach and Biblical AI show their "unavailable" state to a member
   account.
5. Admin pages load only after the authenticator step; `/admin/ai-budget` shows the failure settings (migration 114)
   and the lift form (115).
6. The host's logs show no new errors. Budget alerts in the minutes between migrate and deploy are expected for 114
   (section 2.1). Later ones are not.
7. If billing reconciliation is configured, its next run succeeds (`billing-reconcile.yml`).

Anything that fails: roll back the code (7.1), then investigate.

## 9. Turning the workflow on: checklist for the professional

1. Create the GitHub environments `staging` and `production` **before the first run** (the workflow refuses a missing
   or unprotected one):
   - required reviewers (production: the owner);
   - deployment branches (production: "Selected branches" with the single rule `main`; the workflow checks this);
   - the secrets `DEPLOY_DATABASE_URL`, `DEPLOY_HOOK_URL` and optional `READINESS_TOKEN`;
   - the variables `DEPLOY_SITE_URL` and `DEPLOY_HOOK_BRANCH`.

   **Never create `DEPLOY_DATABASE_URL`, `DEPLOY_HOOK_URL` or `READINESS_TOKEN` as repository or organization
   secrets.** GitHub passes those to every environment that lacks its own, so one target could use the other's
   database or hook. Check Settings → Secrets and variables → Actions → Repository secrets (and the organization's)
   once now and at every access review.

   Names are in `SECRET_NAME_INVENTORY.md` section 2.
2. Confirm the database has its migration history (section 4).
3. Decide the host step (section 6) and switch off automatic production deploys on the host (section 2.2).
4. Prepare and rehearse the rollback script for the release (section 7.2).
5. Set the repository variable `DEPLOY_WEB_ENABLED` to `true`. Run staging first and read every step's log.
6. To switch it off again at once, delete the variable.
