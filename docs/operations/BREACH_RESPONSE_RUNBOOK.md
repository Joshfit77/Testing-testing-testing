# Breach response runbook (E-25b)

Written 2026-12-11. What to do when member data may have been seen, changed or taken by someone who should not have
it. It extends the first-steps table in `RELEASE_ROLLBACK_AND_INCIDENTS.md` section 5 ("Member data seen by someone it
shouldn't have been"). **This is not legal advice.** Who must be told, when and how is decided by counsel for each
incident; every such point below is marked **COUNSEL DECIDES**. Counsel has not yet reviewed this runbook (E-25b
lists counsel for breach duties).

Nothing here has been exercised: no production deployment exists, no alert is wired (E-09b) and no tabletop exercise
has been run. Running one before launch is recommended.

## 1. Purpose

Stop the exposure quickly, keep the evidence, understand exactly what happened to whose data, and give counsel what
they need to decide on notifications, without guessing, hiding or over-promising.

## 2. Roles (placeholders; names and phone numbers kept privately)

| Role | Who | Duties |
|---|---|---|
| **Incident lead** | `<FOUNDER>` | Declares the incident, makes the calls on containment that affect members, keeps counsel informed, approves every outside message |
| **Technical lead** | `<ENGINEER>` | Containment, key rotation, evidence, assessment |
| **Support** | `<SUPPORT>` | Logs member reports, sends only approved holding replies |
| **Counsel** | `<COUNSEL>` | Decides notification duties and wording; advises on law enforcement and insurers |

If one person holds several roles, they still write each decision down as it is made.

## 3. Triggers and detection sources

Any of these, or anything that makes someone think "a stranger may have this data", starts the runbook:

- **Member reports:** "I can see someone else's data", "my account did things I didn't do" (support inbox).
- **Alerts** in `ALERT_RULES.md` (once wired, E-09b): S1 and S4 (password guessing), S5 (admin MFA failures), S3
  (shared limiter down), B1 to B3 (webhook failures; a forged-webhook attempt shows as signature errors), the AI
  spending alerts in section 3 there, and database alerts D1 to D3 (an unexplained spike can be bulk reading).
- **Admin audit log:** `/admin` → Recent admin activity, or `admin_audit_logs`: changes nobody remembers.
- **Provider logs and notices:** Supabase Auth and API logs; the host's request logs; Stripe, RevenueCat, Apple, Google
  or the AI provider writing about unusual activity or a breach on their side.
- **Code and repository:** the `gitleaks` step in `.github/workflows/ci.yml` (secrets in any commit); GitHub secret
  scanning alerts, where enabled; Dependabot alerts (`.github/dependabot.yml`); a penetration test finding (E-24).
- **A secret seen where it should not be:** a screenshot, a chat, a log, a public commit, a lost laptop or phone.

## 4. First hour

1. **Declare it.** The incident lead opens a private incident log (section 9) and writes the time the team became
   aware. That time can matter for notification deadlines (section 7).
2. **Call counsel the same day** (`RELEASE_ROLLBACK_AND_INCIDENTS.md` section 5). Do not wait for certainty.
3. **Contain** (section 5) before investigating in depth, but **preserve evidence first where it costs minutes**
   (section 6).
4. **Keep it need-to-know.** Discuss it only with the roles above, counsel and the providers involved. Never in a
   public GitHub issue, pull request or commit message: this repository is public.

## 5. Containment

Choose what fits; the incident lead decides anything that affects all members.

| Situation | Action | Where |
|---|---|---|
| Bad code release exposing data | Roll back the website at once | `RELEASE_ROLLBACK_AND_INCIDENTS.md` section 3; `DEPLOY_RUNBOOK.md` section 7 |
| One or a few accounts taken over | End their sessions; member resets password | [Account recovery](ACCOUNT_RECOVERY_RUNBOOK.md) 5.4 |
| Many accounts at risk (credential stuffing, a session flaw) | End all sessions: `delete from auth.sessions;` in the Supabase SQL editor signs **everyone** out (incident lead decides); if fake or abusive accounts are part of it, pause sign-ups in **both** places: `/admin/flags` → `signups` (closes only the app's own form) **and** new sign-ups in the project's Supabase Auth settings (the auth service otherwise still accepts sign-ups sent to it directly) | Supabase SQL editor; `/admin/flags`; Supabase Auth settings |
| An admin account compromised | Remove the role, end its sessions, remove its authenticator factors, review `admin_audit_logs` and `/admin/flags` for changes it made: `ai_coach_public` and `biblical_ai` must be off (they keep both assistants closed to members), and `/admin/ai-live` must list only approved testers. `ai_coach` is the master AI switch and is normally on | [Access review](ACCESS_REVIEW_RUNBOOK.md) 4.5; `docs/security/ADMIN_MFA.md` |
| A secret leaked or may have | Rotate it where it was issued, update the host or GitHub environment, redeploy. Names, issuers and rotation notes: **`SECRET_NAME_INVENTORY.md`** | Section 5.1 below |
| AI paths involved | Turn the AI kill switch off (`/admin/flags` → `ai_coach`; it stops every AI feature) and blank `ANTHROPIC_API_KEY` on the host | `RELEASE_ROLLBACK_AND_INCIDENTS.md` section 5 |
| Data being damaged | Stop changes to the affected rows; take a fresh dump; restore only into a **new, separate** project | `BACKUP_AND_RESTORE.md`; incidents doc section 5 |
| A provider breached on their side | Follow the provider's instructions; rotate our keys held there | Provider notice |

### 5.1 Key rotation order (most damaging first)

Use `SECRET_NAME_INVENTORY.md` for every name and its "Rotation" column; do not improvise. Typical order:

1. `SUPABASE_SERVICE_ROLE_KEY` (bypasses row-level security) and the database password behind `DEPLOY_DATABASE_URL`
   and any operator `DB_URL`; the demo project's keys if exposed.
2. Payment secrets: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `REVENUECAT_SECRET_API_KEY`,
   `REVENUECAT_WEBHOOK_AUTH` (change on RevenueCat and the host together; the reconcile job repairs the gap).
3. `CRON_SECRET` (host and the GitHub `billing` environment together) and `READINESS_TOKEN`.
4. AI keys: `ANTHROPIC_API_KEY` (host and the `biblical-ai-eval` environment), `PREVIEW_ANTHROPIC_API_KEY`.
5. Build and release: `TF_ASC_KEY_P8` (revoke the key in App Store Connect), the Android upload key,
   `VERCEL_TOKEN`, `DEPLOY_HOOK_URL`, the Turnstile secret held in Supabase.
6. **`MEMORY_ENCRYPTION_KEY` is special:** there is no in-place re-key, and replacing it without re-sealing makes
   stored coach memories unreadable (`SECRET_NAME_INVENTORY.md` section 1.2). If it leaked, the technical lead and a
   professional plan the re-seal before changing it; meanwhile treat stored memories as exposed for the assessment.

A secret in a git commit stays in history after the line is deleted: rotate it, then deal with the history.

## 6. Evidence

- **Download logs now.** Host logs and Supabase logs keep only a short history on lower plans. Save the window from
  before the first sign to now, privately and encrypted, with the time downloaded.
- **Snapshot the database** with the backup script into private, encrypted storage (`BACKUP_AND_RESTORE.md` section 4)
  if the incident involves data changes. Never restore over the live project.
- Keep: admin audit log rows, provider notices and emails, screenshots of dashboards (no secrets visible), the commit
  and deployment that was live (`/api/health` shows the commit), and every action taken with times.
- Do not delete or "clean up" anything that might be evidence until counsel agrees.

## 7. Assessment

Answer these in writing; counsel needs them for every decision below.

1. **What happened**, how it was found, and the time window (first possible exposure to containment).
2. **Which data.** Map it to tables. Sensitive groups to call out separately:
   - Sign-in: `auth.users` (emails), sessions.
   - Health and body: weight, measurements, sleep (`sleep_sessions`, `sleep_stages`), steps, recovery check-ins,
     health limitation notes, progress and Body Scan photos (storage buckets `progress-photos`, `body-scans`).
   - Faith: prayer journal (`faith_journal_entries`), Bible notes and highlights. Religious belief is a special
     category of data in some laws.
   - Location: GPS runs and routes (`activities`).
   - AI: coach and Bible study conversations and coach memories (encrypted only where `MEMORY_ENCRYPTION_KEY` was
     set).
   - Billing: `subscriptions`, `store_subscriptions`, `billing_customers` (provider ids). Card numbers are never held
     by the app; Stripe holds them.
3. **Whose data and how many**, and where they live (country, US state) as far as the data shows. The app stores no
   country or address; `profiles.timezone` is at most a hint, and store or Stripe billing country may help. Say what
   is unknown rather than guess.
4. **Was it actually accessed or only exposed?** What the logs prove, and what they cannot.
5. **Was any of it protected** (encryption, row-level security still in force for the path used)?
6. **Is it still happening?** What containment confirmed it stopped.

Write facts and unknowns separately. Never estimate numbers you cannot support.

## 8. Notification decision points (COUNSEL DECIDES)

The team prepares the facts from section 7; counsel decides each line. None of the timings below is advice; each is a
prompt to ask counsel. **Confirm every deadline with counsel.**

| Who might need to be told | Prompt for counsel |
|---|---|
| **Data-protection regulator (EU/UK GDPR)** | Where GDPR applies, a personal-data breach generally has to be reported to the supervisory authority within 72 hours of becoming aware, unless unlikely to result in a risk (confirm with counsel whether GDPR applies and whether this breach meets the threshold) |
| **Affected members (GDPR)** | Where the risk is high, people may need to be told without undue delay (confirm with counsel) |
| **US state breach laws** | Each state has its own definition of personal information, triggers, deadlines and regulator notices; some cover health or account credentials (confirm with counsel which states apply and their deadlines) |
| **US health-data rules** | Whether any rule for consumer health apps (for example the FTC's Health Breach Notification Rule) or a state consumer health data law applies to this app (confirm with counsel) |
| **Apple and Google** | Whether the developer agreements or store policies require notifying them or affect the app listing (confirm with counsel; check App Store Connect and Play Console messages) |
| **Processors and partners** | Supabase, the host, Stripe, RevenueCat, the AI provider: contract terms on notice and cooperation (confirm with counsel) |
| **Payment card networks** | Only if card data is involved; the app holds none, but a Stripe key compromise must be reported to Stripe |
| **Law enforcement** | Whether and when to report (counsel and incident lead) |
| **Insurer** | If a cyber policy exists, its notice terms (founder) |

Until counsel decides: no public statement, no social media post, no message to all members.

## 9. Recovery and review

1. Fix the root cause with a regression test (`CLAUDE.md`, "Definition of done"); deploy through the normal runbook.
2. Confirm containment held: watch the alerts and logs for at least a week.
3. Within two weeks, hold a blameless review: timeline, what worked, what was slow, what to change. Update this
   runbook, `ALERT_RULES.md` and the access review.

## 10. Never

- Never hide, delay or play down an incident to avoid notifying; never decide on your own that "no one needs to know".
- Never tell members, the press or the public anything counsel has not approved, and never promise "no data was
  accessed" unless the logs prove it.
- Never delete logs, rows or files that may be evidence.
- Never restore a backup over the live project.
- Never rotate `MEMORY_ENCRYPTION_KEY` without the re-seal plan.
- Never contact, pay or negotiate with an attacker; involve counsel and law enforcement.
- Never put incident details, member data or secrets in GitHub (issues, pull requests, commits): the repository is
  public.
- Never test a suspected vulnerability against production data beyond what containment needs.

## 11. Evidence to record (incident log)

Kept privately: time aware and who found it; every decision and action with time and person; containment steps and
keys rotated (names only, never values); logs and dumps saved (where, encrypted how); the section 7 assessment; each
counsel decision and when it was made; every outside message sent (to whom, when, approved by); closure date and the
review notes.

## 12. Templates (drafts; counsel approves before any is sent)

**B1 Internal alert.** "INCIDENT <id>, <time>. What we see: <one line>. Possible data: <types>. Contained: <yes/no,
what>. Next update: <time>. Do not discuss outside this group."

**B2 Holding reply to a member who reported something.** "Hi <name>, thank you for telling us. We're looking into
this now and treating it seriously. We'll update you by <day>. In the meantime, if you use the same password
anywhere else, please change it there."

**B3 Notification to affected members (outline only; wording from counsel).** What happened, in plain words; when;
what data was involved; what we have done; what they can do (for example change a reused password, watch for phishing
emails that mention Narrow Gate Fitness); how to reach us (`<SUPPORT_INBOX>`). No speculation, no blame, no promises
we cannot keep.

## 13. Escalation and contacts

Kept privately (`RELEASE_ROLLBACK_AND_INCIDENTS.md` section 6): counsel; Supabase project owner and Supabase support;
host support; Stripe and RevenueCat support; App Store Connect and Play Console account holders; AI provider support;
insurer if any. The incident lead calls counsel the same day; every provider involved is contacted once containment
starts.
