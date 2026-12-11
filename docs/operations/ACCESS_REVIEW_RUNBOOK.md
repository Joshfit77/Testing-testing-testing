# Access review runbook (E-25b)

Written 2026-12-11. A quarterly check that only the right people can reach admin tools, code, secrets, member data
and money, and how to remove someone. The database queries below were run read-only against the local development
database on this date; the dashboard paths are as each provider labels them today and may be worded slightly
differently.

## 1. Purpose

Every account with power over the app should belong to a named person who still needs it, protected by a second
sign-in step. Anything else is removed.

## 2. Roles (placeholders)

| Role | Review duties |
|---|---|
| **Founder** `<FOUNDER>` | Owns the review; signs it off; is the only person who grants or removes owner-level access |
| **Engineer** `<ENGINEER>` | Runs the database queries and the GitHub listing; removes access on the founder's instruction |
| **Support** `<SUPPORT>` | Reviewed like everyone else; holds no dashboard access unless the founder grants it |

## 3. Triggers

- **Quarterly** (proposed: the first week of January, April, July and October; the founder confirms).
- **At once** when someone leaves, changes role, loses a device that holds an authenticator or password manager, or a
  contractor's engagement ends.
- After a security incident ([breach runbook](BREACH_RESPONSE_RUNBOOK.md)).

## 4. Procedure

Work through every row. For each person, write down: still needed (yes/no), the lowest access that does the job, and
two-step sign-in on (yes/no). Any "no" is fixed the same day.

### 4.1 App administrators (database)

Admin rights come from `profiles.role = 'admin'` **and** a session verified with an authenticator code
(`is_admin()`, migration 085; `requireAdmin()` in `src/server/auth.ts`). Members cannot change their own role (no
column grant on `profiles.role`). **GAP:** there is no admin screen to list, add or remove admins; it is done in the
Supabase SQL editor of the right project.

List admins and whether each has a verified authenticator:

```sql
select p.id,
       p.display_name,
       u.email,
       u.last_sign_in_at,
       (select count(*) from auth.mfa_factors f where f.user_id = p.id and f.status = 'verified') as verified_factors
from public.profiles p
join auth.users u on u.id = p.id
where p.role = 'admin'
order by u.last_sign_in_at desc nulls last;
```

Check: every row is a named person who still needs admin; `verified_factors` is at least 1 (without one, the account
cannot use admin tools, but the role should still be removed if it is not needed); no admin has gone unused for a whole
quarter without a reason. Keep the result privately, not in this repository.

Then look at what admins did: `/admin` → **Recent admin activity** (latest 15 entries of `admin_audit_logs`), or in
the SQL editor:

```sql
select created_at, actor_id, action, entity_type from public.admin_audit_logs
where created_at > now() - interval '3 months' order by created_at desc;
```

Look for actions nobody remembers making. Feature-flag changes (`/admin/flags`) deserve a second look. What keeps AI
closed to members is two strict flags, both off by default: `ai_coach_public` (live AI for members; off means only the
accounts on the Live AI tester list reach the real provider, `src/lib/ai/live-gate.ts`, migration
`20261203000107_ai_live_testers.sql`) and `biblical_ai` (the Biblical AI study assistant, migration
`20261128000100_biblical_ai.sql`). Neither may be on without the founder's recorded approval. `ai_coach` and
`ai_plan_generation` are different: they are master switches that are **normally on**, and turning `ai_coach` off stops
every AI feature for everyone (the kill switch). Finding them on is not a finding.

### 4.2 Tester allow-lists

Both lists grant something without payment, so review them with the admins.

| List | Screen | Table | Check |
|---|---|---|---|
| Sandbox purchase testers | `/admin/subscriptions` → Sandbox testers | `sandbox_testers` (`user_id`, `note`, `added_by`, `expires_at`) | Each entry is a current tester, App Review account or QA account, with an end date where possible |
| Live AI testers | `/admin/ai-live` | `ai_live_testers` (same columns) | Founder-only testing; remove anyone not actively testing under an approved plan |

Removing an entry on the admin page writes an audit entry (`sandbox_tester.remove` or `ai_live_tester.remove`).

### 4.3 GitHub

1. Collaborators and their permission (read-only call; replace the placeholders):
   `gh api repos/<OWNER>/<REPO>/collaborators --jq '.[] | [.login, .role_name] | @tsv'`
   Also check Settings → Collaborators and teams, and any outside collaborators on the organization if one exists.
2. Everyone with write or admin access needs two-step sign-in on their GitHub account.
3. Settings → Environments: `staging`, `production`, `billing`, `testflight`, `android-release`, `demo-preview` and
   `biblical-ai-eval` (`SECRET_NAME_INVENTORY.md` section 2). Check each environment's required reviewers and
   deployment branch rules (`testflight` as in `docs/security/GITHUB_PROTECTION.md` section 3; the others as recorded
   when they were set up), and that no secret sits at repository level instead of in its environment.
4. Settings → Deploy keys, GitHub Apps and personal access tokens used for this repository: remove anything unused.
5. Rulesets on `main` and the release branch are still in place (`docs/security/GITHUB_PROTECTION.md` section 1).

### 4.4 Provider dashboards

| Service | Where to look | What to check |
|---|---|---|
| **Supabase** | Organization → Team (members and roles); each project → Settings → API keys | Only named people; owner role held by the founder; two-step sign-in on; staging and production projects separate; unused API keys removed |
| **Hosting (Vercel assumed; host not decided)** | Team → Members; Account → Tokens; Project → Settings → Environment Variables | Members; tokens have an expiry and an owner; production variables match `SECRET_NAME_INVENTORY.md` |
| **Apple** (App Store Connect) | Users and Access → People; Users and Access → Integrations (API keys) | Roles are the lowest that work (Account Holder only the founder); the TestFlight API key (`TF_ASC_KEY_ID`) still needed; sandbox tester accounts still needed |
| **Google Play Console** | Users and permissions | Same; Android is not launched yet, so few or no users should exist |
| **Stripe** | Settings → Team and security; Developers → API keys; Developers → Webhooks | Team roles; restricted keys preferred; only the expected webhook endpoints; live mode only with `STRIPE_LIVE_APPROVED` and the owner's approval |
| **RevenueCat** | Project settings → Collaborators; API keys; Integrations → Webhooks | Collaborators; keys; the webhook points only at `/api/revenuecat/webhook` on the right site |
| **AI provider console** | Organization members; API keys; spending limits | Keys still needed (member AI is off); a spending limit is set |
| **Domain, DNS and email** | Registrar and email provider account settings | Owner, two-step sign-in, recovery contacts are current |
| **Password manager / shared vault** | Members and shared items | Only people who need the secrets in it |

Each person: two-step sign-in on. Shared logins are not allowed; if one exists, replace it with named accounts.

### 4.5 Removing someone

Do these in one sitting, most powerful first, and record each step:

1. **Secrets they could read:** if they ever saw a secret value (host variables, GitHub environment secrets, keys in
   the password manager), rotate it as described in `SECRET_NAME_INVENTORY.md` (column "Rotation") and redeploy.
2. **Provider dashboards** (table 4.4): remove their membership in each.
3. **GitHub:** remove them as a collaborator; remove them as a required reviewer from any environment.
4. **App admin:** in the Supabase SQL editor,
   `update public.profiles set role = 'user' where id = '<their user id>';`
   then end their sessions: `delete from auth.sessions where user_id = '<their user id>';`
   The change takes effect on their next request, because `is_admin()` reads the role every time. **GAP:** this change
   is not written to `admin_audit_logs`; record it in the private review log.
5. **Allow-lists:** remove them from Sandbox testers and Live AI testers if listed.
6. **Their own member account** stays theirs unless they ask to delete it.

### 4.6 Adding an admin

Only with the founder's approval. The person creates an ordinary account first; the engineer sets
`role = 'admin'` for that user id in the SQL editor; the new admin enrols an authenticator at `/admin/mfa` before any
admin page opens. Record who approved it and why.

## 5. Never

- Never share an admin account, a dashboard login or an authenticator between people.
- Never turn off the admin two-step requirement (migration 085) to make access easier.
- Never grant admin to fix a support problem; admins see aggregates and settings, not a member's account.
- Never give support or a contractor the Supabase service-role key or database password.
- Never write names, emails, user ids or the review result into this repository: it is public.

## 6. Evidence to record

A private review record per quarter: date, who ran it, the admin list (count and whether each has a verified factor),
each provider's member list checked (yes/no), changes made (removed, downgraded, rotated) with time and who did it,
open items, and the founder's sign-off.

## 7. Templates

**V1 Asking a person to confirm access.** "Hi <name>, as part of our quarterly access check: you currently have
<access> in <service>. Do you still need it for your work? If yes, please confirm two-step sign-in is on. If we don't
hear back by <date>, we'll remove it; you can ask for it again at any time."

**V2 Access removed.** "Hi <name>, your <access> in <service> has been removed as of <date> because <reason>. Your own
Narrow Gate member account is not affected. Thank you for your help."

## 8. Escalation

| Finding | To | When |
|---|---|---|
| An admin or dashboard member nobody recognises; an admin action nobody remembers; a key used from somewhere unexpected | Founder and engineer; treat as a possible incident ([breach runbook](BREACH_RESPONSE_RUNBOOK.md)) | At once |
| An admin without a verified authenticator who still needs admin | Founder | Same day |
| `ai_coach_public` or `biblical_ai` found on without recorded approval, or a Live AI tester (`/admin/ai-live`) nobody approved | Founder; turn the flag off at `/admin/flags`, remove the tester | At once |
