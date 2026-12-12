# Operations documents

Runbooks for running Narrow Gate Fitness once a hosted deployment exists. None has been exercised against production,
which does not exist yet. Roles in them are placeholders (`<FOUNDER>`, `<SUPPORT>`, `<ENGINEER>`, `<COUNSEL>`); keep
real names, addresses and phone numbers out of this public repository.

## Running the service

| Document | Use it when |
|---|---|
| [PRODUCTION_SETUP_RUNBOOK.md](PRODUCTION_SETUP_RUNBOOK.md) | Standing up production the first time: database, host settings, first deploy, monitoring, the iPhone build |
| [DEPLOY_RUNBOOK.md](DEPLOY_RUNBOOK.md) | Deploying: migrations before code, smoke checks, rolling back |
| [EMAIL_AND_DOMAIN_RUNBOOK.md](EMAIL_AND_DOMAIN_RUNBOOK.md) | The domain, the email sender (SMTP, SPF, DKIM, DMARC) and Auth addresses and templates |
| [ISOLATION_CHECK.md](ISOLATION_CHECK.md) | Proving with two accounts that one member cannot read or change another's data (`npm run ops:isolation`) |
| [RELEASE_ROLLBACK_AND_INCIDENTS.md](RELEASE_ROLLBACK_AND_INCIDENTS.md) | First steps in any incident; rolling back a release (written for the first TestFlight build) |
| [BACKUP_AND_RESTORE.md](BACKUP_AND_RESTORE.md) | Backups, restoring into a separate project, the restore rehearsal |
| [DATABASE_VERIFICATION.md](DATABASE_VERIFICATION.md) | Read-only database checks (`npm run db:verify`) |
| [ALERT_RULES.md](ALERT_RULES.md) | What to alert on and who is paged |
| [SECRET_NAME_INVENTORY.md](SECRET_NAME_INVENTORY.md) | Every secret and setting by name (never values), where it is set and how to rotate it |
| [SIGNING_JOB_HARDENING.md](SIGNING_JOB_HARDENING.md) | Running or changing the iOS TestFlight signing job; the checklist for its first real signed run |
| [LOCAL_DISK_SPACE.md](LOCAL_DISK_SPACE.md) | Disk space for local and agent runs: what fills it, the browser-suite guard, and what to do if the disk fills |
| [BROWSER_TESTS_IN_CI.md](BROWSER_TESTS_IN_CI.md) | The browser suite and accessibility checks in CI: what runs, how long, and how to read a failure |

## Members, money and security (E-25b)

| Document | Use it when |
|---|---|
| [SUPPORT_RUNBOOK.md](SUPPORT_RUNBOOK.md) | Answering any member message: triage, cancellation, deletion, export, bug reports, templates |
| [BILLING_GO_LIVE_RUNBOOK.md](BILLING_GO_LIVE_RUNBOOK.md) | Switching iPhone subscriptions from sandbox to real money: preconditions, store side, reconciliation, first purchase |
| [REFUND_RUNBOOK.md](REFUND_RUNBOOK.md) | Refunds, double charges and disputes on Stripe, the App Store and Google Play |
| [ACCOUNT_RECOVERY_RUNBOOK.md](ACCOUNT_RECOVERY_RUNBOOK.md) | Forgotten passwords, lost email access, suspected takeover, an admin's lost authenticator |
| [ACCESS_REVIEW_RUNBOOK.md](ACCESS_REVIEW_RUNBOOK.md) | The quarterly review of admins, GitHub and provider dashboards; adding and removing people |
| [BREACH_RESPONSE_RUNBOOK.md](BREACH_RESPONSE_RUNBOOK.md) | Member data may have been exposed: containment, evidence, assessment, counsel's notification decisions |

## Gaps these runbooks found in the app (not built yet)

Each runbook marks these **GAP** where they matter. They are recorded here so they can be planned, not built silently.

| Gap | Effect today | Runbook |
|---|---|---|
| No support contact address (E-25a); Privacy Policy draft says "[Contact details to be added.]" | The support runbook cannot be used with members | Support |
| No admin or support tool to look up a member, delete an account or export data for someone who cannot sign in | Recovery first; otherwise an engineer follows the deletion order by hand with approval | Support, Recovery |
| No in-app email change; no member two-step sign-in (C-07 / SEC-06); no "sign out of all devices" button | Lost-email cases rely on the founder's judgement; takeovers need an engineer to end sessions in SQL | Recovery |
| No admin screen to list, add or remove admins; role changes are not written to `admin_audit_logs` | Done in the SQL editor and recorded in a private log | Access review |
| No support-only role: `profiles.role` is `user` or `admin`, and admin opens every admin page, flags included | Support people are not given admin; the founder or engineer looks up admin pages for them | Support, Access review |
| Nothing schedules `/api/maintenance/sessions` (KI-09) | The app refuses sign-ins older than `SESSION_MAX_AGE_DAYS`, but those sessions stay on the auth server | Recovery |
| The `signups` flag closes only the app's sign-up form; Supabase Auth still accepts sign-ups | Pausing sign-ups during abuse also needs the Supabase Auth setting | Recovery, Breach |
| Store refunds reaching the app through RevenueCat are untested live (Android not launched) | The engineer checks `store_subscriptions` after each store refund until a sandbox test passes | Refunds |
| No written refund policy | Every Stripe refund needs the founder's case-by-case approval | Refunds |
| No real refund, purchase or webhook has run against live providers | Behaviour is from code and local tests only | Refunds |
| Breach runbook not reviewed by counsel; alerts not wired (E-09b); no tabletop exercise | Notification duties are prompts for counsel, not decisions | Breach |

## Related documents elsewhere

`docs/security/ADMIN_MFA.md` (admin two-step sign-in and recovery), `docs/security/GITHUB_PROTECTION.md`,
`docs/security/PAYMENTS_BEFORE_LAUNCH.md`, `docs/MOBILE_BILLING.md`, `docs/MEMBERSHIPS.md`, `docs/ERROR_MONITORING.md`,
`docs/legal-remediation/LEGAL_BLOCKERS_REMAINING.md`, `docs/legal-remediation/PRIVACY_DATA_FLOW_AUDIT.md`.
