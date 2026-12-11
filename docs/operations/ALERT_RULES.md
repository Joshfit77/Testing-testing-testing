# Alert rules (E-09a)

Written 2026-12-11. Vendor-neutral definitions of the alerts the owner (or whoever runs operations) should set up once
a hosted deployment exists. Nothing here is switched on: no log drain, uptime service or paging tool is connected, and
none of these rules has fired in a real environment. Wiring the rules to a named on-call person and firing a test
alert for each is the separate item E-09b.

**Thresholds are reasoned defaults, not measurements.** No production traffic exists yet, so every number below is a
starting point chosen from how the code behaves (its own limits, windows and schedules). Tune each one after the first
weeks of real traffic, and write down the change and why.

## How to read this

- **Signal:** where the number comes from. Most are structured JSON lines the app writes to the host's log
  (`src/server/log.ts`: `{"level":"error"|"info","scope":"<event>",...}`; see `docs/ERROR_MONITORING.md`). An alert on
  a log event means "count the lines whose `scope` is X (and `level` is Y) in the window". Others come from an uptime
  probe or from the database provider's metrics.
- **Event names were taken from the code** (a search of `src/` for `logError(` / `logInfo(` scopes on 2026-12-11).
  Anything marked **to be added** does not exist yet; its rule cannot fire until the code writes it.
- **Severity:** **P1** page the on-call person now (members are affected or money is at risk); **P2** notify the
  on-call channel, act the same working day; **P3** notify the operations inbox, review at the next weekly check.
- **Routing placeholders** (fill in under E-09b, keep the real addresses out of this public repository):
  `<ONCALL_PAGE>` (P1 pager), `<ONCALL_CHANNEL>` (P2 chat or email), `<OPS_INBOX>` (P3), `<BILLING_OWNER>`,
  `<AI_OWNER>`, `<DB_OWNER>`.
- Every alert that fires should link to the first step in `docs/operations/RELEASE_ROLLBACK_AND_INCIDENTS.md`
  (section 5) or the runbook named in its row.

## 1. Availability

| # | Alert | Signal | Condition (window) | Severity | Route | First step |
|---|---|---|---|---|---|---|
| A1 | Site down (liveness) | Uptime probe `GET /api/health` from 2+ locations every 1 min, 10 s timeout | Non-200 or timeout on 3 consecutive probes from 2+ locations | P1 | `<ONCALL_PAGE>` | Host status page; Instant Rollback (incidents doc section 3) |
| A2 | Not ready (readiness) | Uptime probe `GET /api/health/ready` every 1 min, 10 s timeout | Non-200 on 3 consecutive probes (about 3 min) | P1 | `<ONCALL_PAGE>` | Call the route with the `x-readiness-token` header to see which check failed (below) |
| A3 | Readiness failures in the log | Log `scope = "readiness.not_ready"`, `level = error` (its fields `database`, `schema`, `scheduled_job`, `ai_switches` say which check failed) | 3+ lines in 5 min | P2 | `<ONCALL_CHANNEL>` | As A2. Also catches failures between probes. The scheduled job alone never causes this line (see J1) |
| A4 | Readiness check itself erroring | Log `scope = "readiness.check"`, `level = error` | 3+ lines in 5 min | P2 | `<ONCALL_CHANNEL>`, `<DB_OWNER>` | The database refused or errored; see D1 to D3 |

**About `/api/health/ready`** (`src/app/api/health/ready/route.ts`, `src/server/services/readiness.ts`, migration
116). It answers `200 {"ok":true,"commit":...}` or `503 {"ok":false,"commit":...}` and nothing else. It checks, in one
database call with a 2.5 s limit and no member data: the database answers; the functions and columns the deployed
code needs exist (a deployment ahead of its migrations is not ready); and the member-facing AI switches
(`ai_coach_public`, `biblical_ai`) match `READINESS_MEMBER_AI` (`off` by default; `on` once the owner opens AI to
members; `any` to skip). Any of those failing makes it answer 503 (A2, P1). It also checks, as an **advisory** check
that never makes it answer 503, that the pg_cron job `faith-journeys-settle` is present, active, its last run did not
fail and was under 45 minutes ago, and that a job with no recorded run at all is only accepted in the first 45 minutes
after the database server started (skipped where pg_cron isn't installed). A failed advisory check is logged as
`readiness.degraded` and alerts through J1 (P2), because journeys still settle on page load and members are not
blocked. Per-check details are returned only when the request carries
`x-readiness-token: <READINESS_TOKEN>` (16+ characters; unset means details are never shown). Public answers are reused
for up to 10 seconds per server, and public requests that arrive while a check is running share it, so a fast probe
does not load the database. With no `READINESS_TOKEN` configured the header is ignored entirely.

- Keep `/api/health` as the liveness check (the iOS workflow and any load balancer use it). Do not use the readiness
  route to take servers out of rotation: an AI switch in the wrong state makes it answer 503 although the site works,
  which is meant to page a person, not to stop traffic.
- Store `READINESS_TOKEN` only in the monitoring service's secret store and the deployment's environment. Send it as a
  header, never in the address.

## 2. Errors

| # | Alert | Signal | Condition (window) | Severity | Route | First step |
|---|---|---|---|---|---|---|
| E1 | Server error rate | Log lines `level = error`, `scope = "server.request"` (`src/instrumentation.ts`), divided by requests from the host's request metrics | Above 2% of requests over 5 min **and** at least 20 errors | P1 | `<ONCALL_PAGE>` | Compare with the latest deployment time; Instant Rollback if it started with a release |
| E2 | Server errors, low traffic | Same lines, absolute count | 50+ in 15 min (catches a spike while traffic is too low for E1's ratio) | P2 | `<ONCALL_CHANNEL>` | Group by `route` and `name` in the log lines |
| E3 | Browser crash reports | Log `scope` starting `client.` (`client.error`, `client.unhandledrejection`, `client.boundary`, `client.hydration`, `client.server`; only while `ERROR_REPORTING=on`) | 30+ in 15 min, or 3x the same 15 min a week earlier | P2 | `<ONCALL_CHANNEL>` | Group by `path` and `kind` |
| E4 | Any error line | `level = error`, any scope | 200+ in 15 min | P2 | `<ONCALL_CHANNEL>` | Group by `scope`; most scopes name the feature (`workouts.finish`, `gps.save`, ...) |

## 3. AI (both assistants stay off for members until the owner approves; these matter from the first live tester)

| # | Alert | Signal | Condition (window) | Severity | Route | First step |
|---|---|---|---|---|---|---|
| AI1 | App-wide budget near the cap | Log `scope = "ai.budget_alert"` (`level = info`), field `threshold` (monthly 50/75/90, daily 80) and `period` | Any line with `period = "day"` and `threshold = 80`, or `period = "month"` and `threshold >= 90` | P2 | `<AI_OWNER>`, `<ONCALL_CHANNEL>` | `/admin/ai-budget`; decide whether to raise the budget or let it pause |
| AI2 | App-wide budget at the cap | Same event, `threshold = 100` | Any line | P1 | `<ONCALL_PAGE>`, `<AI_OWNER>` | AI features are paused for everyone; non-AI features are unaffected. Check `/admin/ai-budget` for unusual spend before raising |
| AI3 | Budget alert webhook failing | Log `scope = "ai.budget_alert_webhook"`, `level = error` | Any line | P2 | `<ONCALL_CHANNEL>` | The direct alert (`AI_BUDGET_ALERT_WEBHOOK_URL`) is not arriving; fix the URL. AI1/AI2 still work from the log |
| AI4 | Member slow-downs spiking | Log `scope = "ai.failures_slow_down"`, `level = error` (written by the coach path, `src/server/services/ai-coach.ts`; field `kind`) | 5+ lines in 15 min, or 3+ in 15 min while A2/AI5 is also firing | P2 | `<AI_OWNER>`, `<ONCALL_CHANNEL>` | Many members paused at once usually means a provider problem rather than abuse: see AI5 and `docs/phase-5/FAILED-REQUEST-PROTECTION.md` |
| AI5 | Automatic incident signal | Log `scope = "ai.failure_incident_signal"`, `level = error` (at most one line per server per 15 min) | Any line | P1 | `<ONCALL_PAGE>`, `<AI_OWNER>` | Check the AI provider's status page; if it is an outage, declare an incident on `/admin/ai-budget`. The signal changes no limit by itself |
| AI6 | Provider authentication failing | Log `scope = "ai.provider_auth"`, `level = error` | Any line | P1 | `<ONCALL_PAGE>`, `<AI_OWNER>` | The provider key is invalid or revoked; rotate it (incidents doc, "A secret may have leaked") |
| AI7 | Provider errors | Log `scope = "ai.provider"` or `"ai.provider_unreadable"`, `level = error` | 10+ in 15 min | P2 | `<AI_OWNER>` | Provider status page; compare with AI5 |

AI5's event, `ai.failure_incident_signal`, is written by `noteFailureIncidentSignal` in
`src/server/services/ai-budget.ts` (migration 115, failed-request pause work). Both assistants write
`ai.failures_slow_down`: Biblical AI requests go through `withAiRequest`, which reserves usage through the same code
path as the coach, so their slow-downs count in AI4.

## 4. Scheduled jobs

| # | Alert | Signal | Condition (window) | Severity | Route | First step |
|---|---|---|---|---|---|---|
| J1 | Database job stale | Log `scope = "readiness.degraded"`, `level = error`, field `scheduled_job = "fail"` (written by every readiness check that runs, so as often as the A2 probe calls; the job check does not affect A2); or `scheduled_job` in the token-gated details; or directly `cron.job_run_details` for `faith-journeys-settle` | 3+ lines in 15 min (last run older than 45 min, last run `failed`, job missing or inactive, or no run recorded although the database server has been up over 45 min, which also catches pg_cron scheduling it from another database or run logging being off) | P2 | `<ONCALL_CHANNEL>`, `<DB_OWNER>` | Supabase, Database, Cron (or `select * from cron.job`). Journeys still settle on page load and check-in, so members are not blocked |
| J2 | Billing reconciliation not running | Log `scope = "billing.reconcile"`, `level = info` (one per run; the GitHub workflow runs it at :07 and :37 past each hour once switched on) | No line for 75 min | P2 | `<BILLING_OWNER>`, `<ONCALL_CHANNEL>` | GitHub, Actions, "Billing reconciliation" run log (`HTTP 200` expected). Only once the workflow is active (`docs/ERROR_MONITORING.md`) |
| J3 | Billing reconciliation failing | Log `scope = "billing.reconcile"`, `level = error`; or the workflow run failing (GitHub emails the owner) | Any line, or 2 failed runs in a row | P2 | `<BILLING_OWNER>` | The run log's counts; the route answers 503 without the service-role key |
| J4 | Session expiry job | pg_cron job `expire-old-sessions` (03:17 UTC daily, migration 118) writes a row to `public.job_runs` each run. Readiness reads it: log `scope = "readiness.degraded"` with field `jobs = "fail"`; or `jobsStale` in the token-gated details; or directly `select * from public.job_runs where job = 'expire-old-sessions' order by finished_at desc limit 5` | `jobs = "fail"` on 3+ lines in 15 min (last run failed, or last success older than 26 h; no run yet is allowed while the database server has been up under 26 h) | P3 | `<OPS_INBOX>`, `<DB_OWNER>` | Supabase, Database, Cron (`select * from cron.job_run_details order by start_time desc limit 5`). A failed row's `detail.sqlstate` names the error. `/api/maintenance/sessions` runs the same function by hand. Members are not blocked: old sessions simply stay open longer |
| J5 | AI retention job | Log `scope = "ai_retention.purged"` (info) / `"ai_retention.job"` (error) from `/api/maintenance/ai-retention`; each run also writes a `job_runs` row (`ai-retention`). Errors writing that row log `scope = "jobs.record"` | Error line: any. Staleness: once a host scheduler calls the route, add `ai-retention:26h` to `READINESS_JOBS`, and J4's `jobs = "fail"` signal covers it | P3 | `<OPS_INBOX>` | **No scheduler calls this route yet** (it needs `CRON_SECRET` on the caller; owner decision). Until then only the error half applies |
| J6 | Weekly report job | Log `scope = "weekly_report.job"` (info summary per run, error per failure) from `/api/reports/weekly`; each run also writes a `job_runs` row (`weekly-report`) | Error lines: 5+ in one run, or the summary's `failed` above 10% of `attempted`. Staleness: add `weekly-report:8d` to `READINESS_JOBS` once scheduled | P3 | `<AI_OWNER>`, `<OPS_INBOX>` | As J5: **no scheduler calls it yet** |

## 5. Billing

| # | Alert | Signal | Condition (window) | Severity | Route | First step |
|---|---|---|---|---|---|---|
| B1 | Stripe webhook failures | Log `scope = "stripe.webhook"`, `level = error` (fields `type`, `code`); plus host request logs for `/api/stripe/webhook` answering 5xx | 3+ in 15 min, or any 5xx for 15 min | P1 | `<ONCALL_PAGE>`, `<BILLING_OWNER>` | Stripe dashboard, Developers, Webhooks (delivery attempts); the reconciliation job repairs missed events once it runs |
| B2 | Stripe mode mismatch | Log `scope = "stripe.webhook_mode_mismatch"` | Any line | P1 | `<BILLING_OWNER>` | Live events reaching a test key or the reverse: check `STRIPE_SECRET_KEY` and the webhook endpoint's mode |
| B3 | RevenueCat webhook failures | Log `scope = "revenuecat.webhook"`, `level = error`; host 5xx on `/api/revenuecat/webhook` | 3+ in 15 min, or any 5xx for 15 min | P1 | `<ONCALL_PAGE>`, `<BILLING_OWNER>` | RevenueCat dashboard, Integrations, Webhooks |
| B4 | Webhook replay backlog | Log `scope = "billing.reconcile.events"`, `level = error` (fields `stripeFailed`, `stripeStuck`, `revenueCatFailed`, `revenueCatStuck`) | Any line where the four add up to 5+, or any line on 3 runs in a row | P2 | `<BILLING_OWNER>` | Failed or stuck rows in `stripe_events` / `revenuecat_events`; see `docs/MOBILE_BILLING.md` and the reconcile service |
| B5 | Stripe replay could not keep up | Log `scope = "billing.reconcile.backlog"`, `level = error`; or `billing.reconcile` with `stripeEventsComplete = false` on 3 runs in a row, or a non-empty `incomplete` field | Any `backlog` line; the others as stated | P2 | `<BILLING_OWNER>` | The run stopped before reaching the present; it resumes next run. Persistent means volume outgrew one run's time budget |
| B6 | Paying twice | Log `scope = "billing.reconcile.duplicate_paid_sources"` (field `count`) | Any line | P2 | `<BILLING_OWNER>` | Members with both a Stripe and a store subscription; contact them about a refund |

## 6. Sign-in and abuse

| # | Alert | Signal | Condition (window) | Severity | Route | First step |
|---|---|---|---|---|---|---|
| S1 | Sign-in limit refusals spiking | Log `scope = "rate_limit.refused"` (`level = info`), field `action = "signin"` (covers the per-address and per-email sign-in limits) | 50+ in 15 min, or 5x the same 15 min a week earlier | P2 | `<ONCALL_CHANNEL>` | Possible password guessing or credential stuffing; check Supabase, Authentication logs for the spread of addresses; consider turning on CAPTCHA (`docs/SECURITY.md`) |
| S2 | Email sending throttled | Log `scope = "auth.resend_throttled"` or `"auth.reset_throttled"`, `level = error` | 10+ in 1 h | P3 | `<OPS_INBOX>` | The auth provider's email limit; check for sign-up abuse and the email provider's quota |
| S3 | Shared limiter unavailable | Log `scope = "rate_limit.shared"`, `level = error` | 5+ in 5 min | P2 | `<ONCALL_CHANNEL>`, `<DB_OWNER>` | Burst limits fell back to per-server counting (weaker); usually a database problem, see D1 |
| S4 | Failed sign-ins at the auth provider | Supabase Auth logs (provider-side; the app writes no event for a wrong password) | 100+ failed password sign-ins in 15 min, or 20+ for one account in 15 min | P2 | `<ONCALL_CHANNEL>` | As S1. **To be added:** export or forward the provider's auth logs to the same log service |
| S5 | Admin sign-in anomalies | Supabase Auth logs: admin accounts' MFA challenges failing | 5+ failed MFA verifications for an admin account in 15 min | P1 | `<ONCALL_PAGE>` | Possible takeover attempt on an admin; see `docs/security/ADMIN_MFA.md` and the incidents doc ("account may be taken over"). **To be added** with S4's log forwarding |

## 7. Database (provider metrics, not app logs)

Read from the database provider's metrics (Supabase, Reports / Observability, or its metrics endpoint). Limits depend on
the plan's compute size, so thresholds are fractions of the plan's limit.

| # | Alert | Signal | Condition (window) | Severity | Route | First step |
|---|---|---|---|---|---|---|
| D1 | CPU | Database CPU % | Above 80% for 10 min (P2); above 95% for 5 min (P1) | P2 / P1 | `<DB_OWNER>`; P1 also `<ONCALL_PAGE>` | Slow-query report; recent deployment; consider a larger compute size (cost item) |
| D2 | Connections | Active connections as a share of the plan's maximum (direct and pooler separately) | Above 80% for 5 min (P2); above 95% for 2 min (P1) | P2 / P1 | as D1 | Look for a deployment that opened connections without the pooler, or a stuck job |
| D3 | Storage | Database disk used as a share of the plan's disk | Above 80% (P2); above 90% (P1); growth of 5%+ in a day (P3) | P2 / P1 / P3 | `<DB_OWNER>` | Largest tables; `cron.job_run_details` and log tables grow without bound unless purged |
| D4 | Photo storage | Storage bucket size (progress photos, Body Scan) against the plan | Above 80% | P3 | `<DB_OWNER>`, `<OPS_INBOX>` | Plan upgrade or retention decision (backups doc section 4) |
| D5 | Replication or backup | Provider's backup status (paid plans) | Backup failed or missing for 26 h | P2 | `<DB_OWNER>` | Take a manual dump (incidents doc section 2) |

## 8. Checking that the rules work (E-09b)

For each rule: fire it once on staging and confirm a named person received it.

- A1/A2: point a second monitor at a staging address that answers 503 (for example, set `READINESS_MEMBER_AI=on` on
  staging while member AI is off; the readiness route answers 503 and A2 should fire), then put the setting back.
- Log-based rules: write a test line with the same `scope` and `level` through the log service's own test feature, or
  trigger the condition on staging (for AI1/AI2, a tiny staging-only daily budget). Never trigger them on production.
- Database rules: most providers offer a "send test notification" per alert.

Record the date, the rule and who received it in the E-09b checklist. Until then, treat every rule here as unverified.
