# Production setup runbook (first production environment)

Use this once, to stand up production for the first time. Ordinary deploys after that follow `DEPLOY_RUNBOOK.md`.
Nothing here has been run, because production does not exist yet. Roles are placeholders; keep real names, addresses
and values out of this public repository.

**Approvals.** `<FOUNDER>` approves starting, each paid service, and the go-live step. `<ENGINEER>` (a professional)
carries out the steps marked **(pro)** and signs off the checks.

## 0. Before you start

- [ ] Staging has run this exact commit for at least a week, using `docs/STAGING_ENVIRONMENT.md` with test accounts only.
- [ ] The release regression checklist is green: `docs/release/REGRESSION_CHECKLIST.md`, including the iOS checks run
      on the same commit.
- [ ] The two-account isolation check passed on staging: `docs/operations/ISOLATION_CHECK.md`.
- [ ] The hosting provider is chosen, and `DEPLOY_RUNBOOK.md` section 6 is filled in for it **(pro)**.
- [ ] The domain and email sender are ready: `EMAIL_AND_DOMAIN_RUNBOOK.md`.

## 1. Database (Supabase production project)

1. Create a **new** project. Never reuse or promote staging. Choose the region nearest most members.
2. Turn on point-in-time recovery or daily backups, as decided in `BACKUP_AND_RESTORE.md` section 3.
3. Under Database, Extensions, confirm `pg_cron` is available. Migration 118 schedules the nightly session expiry with it.
4. Apply every migration with the deploy workflow's migrate step. Never paste the SQL by hand (`DEPLOY_RUNBOOK.md`
   sections 4 and 5) **(pro)**.
5. Run `scripts/verify-database.sql` against production (`DATABASE_VERIFICATION.md`). Every check must read ok. Before
   the first night, the expire-old-sessions job shows "no run yet is fine"; after that it must show a run.
6. Set up Auth as in `EMAIL_AND_DOMAIN_RUNBOOK.md` sections 2 and 3: Site URL, redirect URLs, SMTP and rate limits.

## 2. App host settings

Set each setting by name from `SECRET_NAME_INVENTORY.md` (column "production"). These need deliberate values:

| Setting | Production value | Why |
|---|---|---|
| `NGF_DEPLOYMENT` | `production` | Turns off demo mode and test-only stand-ins on any host (`src/lib/deployment.ts`) |
| `NEXT_PUBLIC_SITE_URL` | `https://<domain>` | Links in emails and redirects |
| `PUBLIC_API_V1` | unset | `/api/v1` stays off until the owner opens it |
| `READINESS_MEMBER_AI` / `DEPLOY_MEMBER_AI` | `off` | Both AI assistants stay off for members |
| `REVENUECAT_ALLOW_SANDBOX` | `false` | Only sandbox testers on the allow-list can test purchases |
| `STRIPE_LIVE_APPROVED` | `false` | Web billing is after launch |
| `LOG_ID_SALT` | a long random value | Member ids in logs are hashed with it |
| `CRON_SECRET`, `READINESS_TOKEN` | new random values, different from staging | |
| `READINESS_JOBS` | unset until a host job runs on schedule | See `ALERT_RULES.md` J4–J6 |

Then:
- [ ] Confirm production uses **no** staging key (compare names only, never values).
- [ ] Turn off automatic production deploys from git pushes (`DEPLOY_RUNBOOK.md` section 2.2) **(pro)**.

## 3. First deploy

1. Follow `DEPLOY_RUNBOOK.md` from section 3: back up, migrate, verify, deploy, health checks.
2. `/api/health` serves the commit. `/api/health/ready` answers ready.
3. Run the smoke checks (`DEPLOY_RUNBOOK.md` section 8) with an owner test account.
4. Run the isolation check against production with two throwaway accounts, then delete them
   (`ISOLATION_CHECK.md`) **(pro)**.
5. Confirm in the admin screens that both member AI assistants are off and that the switches read as expected.

## 4. Monitoring

- [ ] Alert routes from `ALERT_RULES.md` point at real channels **(pro)**. Send one test alert through each.
- [ ] A readiness probe calls `/api/health/ready` with the token every few minutes.
- [ ] Error reporting is on (`ERROR_REPORTING`). One deliberate client error arrives where expected.

## 5. The iPhone build against production

1. Build TestFlight from the same commit with `server_url` set to the production address
   (`docs/TESTFLIGHT_FIRST_BUILD_GUIDE.md`). The site check refuses a mismatched commit.
2. Install from TestFlight, sign in with the owner test account, and repeat the smoke checks on the phone.
3. Billing stays in sandbox until `BILLING_GO_LIVE_RUNBOOK.md` is complete.

## 6. Record

Write into the readiness report:
- the commit;
- the verify-database result;
- the health and readiness answers;
- the isolation check output (file name only);
- who approved each step.

Production is ready for members only after billing go-live and App Review, both owner decisions.
