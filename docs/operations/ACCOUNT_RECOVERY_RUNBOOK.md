# Account recovery runbook (E-25b)

Written 2026-12-11. How to help a member, or an administrator, back into an account, and what to do when an account
may have been taken over. Sign-in is Supabase Auth (email and password). Flows named here were checked in
`src/server/actions/auth.ts`, `src/server/auth.ts`, `src/lib/auth/` and `docs/security/ADMIN_MFA.md` on this date.
None of it has been used with a real member yet.

## 1. Purpose

Get the rightful owner back in, keep everyone else out, and never let a support conversation become the weak point
an attacker uses.

## 2. Roles (placeholders)

| Role | Recovery duties |
|---|---|
| **Founder** `<FOUNDER>` | Decides identity cases that the app's own flows cannot settle; is (or names) the **Supabase project owner**, the only person who may remove an admin's authenticator |
| **Support** `<SUPPORT>` | Guides members through the self-service flows; never changes sign-in data |
| **Engineer** `<ENGINEER>` | Ends sessions and reads auth logs on the founder's instruction; records every action |

## 3. What the app can and cannot do

| Capability | Exists? | Where |
|---|---|---|
| Reset a forgotten password by email | Yes | `/forgot-password` → email link → `/auth/confirm` (the repository's email templates in `supabase/templates`, which work in any browser) or `/auth/callback` (Supabase's default link, which only works in the browser that asked) → `/reset-password`. The new password can only be set from a link opened in the last 30 minutes (`EMAIL_LINK_WINDOW_SECONDS`). Whether the hosted project uses the repository's templates is part of E-10b |
| Resend the sign-up confirmation email | Yes | Sign-in screen, "Resend confirmation email" |
| Old sign-ins expire | Partly | The app treats a sign-in older than `SESSION_MAX_AGE_DAYS` (30 by default) as signed out (`src/server/auth.ts`, `src/lib/supabase/middleware.ts`). **GAP:** the route `/api/maintenance/sessions` (`expire_old_sessions`, migration 090) would also end those sessions at the auth server, but no scheduler calls it yet (`docs/engineering-handoff/KNOWN_ISSUES.md` KI-09; `ALERT_RULES.md` J4), so old sessions stay in `auth.sessions` until then |
| Admin two-step sign-in (authenticator) | Yes, required | `/admin/mfa`; database `is_admin()` requires `aal2` (migration 085) |
| **Member** two-step sign-in | **GAP** | Not built (C-07 / SEC-06) |
| "Sign out of all devices" for a member | **GAP** | No button; the engineer ends sessions in the database (section 5.4) |
| Change the account's email address | **GAP** | No screen in the app |
| Support tool to look up or act on an account | **GAP** | None. The admin pages show aggregates and billing status only |
| Pause new sign-ups | Partly | `/admin/flags` → `signups` closes the app's own sign-up form only (`src/server/actions/auth.ts`). Supabase Auth's sign-up setting is still on (`enable_signup` in `supabase/config.toml`), so accounts can still be created through the auth service directly; to stop that too, turn off new sign-ups in the Supabase Auth settings of the project |

## 4. Triggers

"I forgot my password", "the reset link doesn't work", "I never got the confirmation email", "I can't get into my
email any more", "someone else is in my account / changed my password", an admin who lost their authenticator, and
alerts S1, S4 and S5 in `ALERT_RULES.md`.

## 5. Procedure

### 5.1 Forgotten password

1. Point the member to **Forgot password?** on the sign-in screen (template A1).
2. The reply always says "If an account exists for that email, you'll receive a password reset link shortly", whether
   or not an account exists. Support must say the same: never confirm or deny that an address has an account.
3. If no email arrives: check spam; wait a few minutes (sending is rate limited per address and per email, log
   `auth.reset_throttled`); make sure they typed the address they signed up with.
4. "The link says it expired" or the reset page offers a new link: the new password must be set within 30 minutes of
   opening the link. With Supabase's default email links, the link also only works in the browser that asked for it
   (for example, a request made in the iPhone app and opened in Safari fails). Ask them to request a fresh link and
   open it straight away, on the same device.
5. "For your security, sign out and sign in again": the auth server wants a recent sign-in before a password change;
   use a fresh reset link.

### 5.2 Confirmation email never arrived

Sign-in screen → **Resend confirmation email**. Same rate limits and spam advice. If sign-ups are paused
(`signups` flag off), the app's sign-up form is closed: tell the person new registrations are paused and give a date
only if the founder has one.

### 5.3 Lost access to their email account

**GAP: the app has no way to change an account's email, and no other verified contact detail exists.** The safest
outcome is that the member recovers their email account with their email provider, then resets the password as usual.

1. Ask them to recover the mailbox with their email provider first (template A3).
2. If that is impossible, the founder decides. The app holds no identity documents and should not start collecting
   them. Proof such as "I know my workout history" is weak and must not be relied on alone. A store receipt shows a
   purchase, not ownership of the Narrow Gate account.
3. If the founder is satisfied, the engineer may change the email in the Supabase dashboard (Authentication → Users →
   the user), with the founder's written approval and a record of the evidence relied on. If not, offer a new account;
   the old one can be deleted later if they regain the mailbox.
4. A recommended follow-up: a written identity policy (counsel to review) and an in-app email change flow that
   confirms both the old and the new address.

### 5.4 Possible account takeover

Treat as urgent. If more than one account is involved, or an admin account, go to the
[breach runbook](BREACH_RESPONSE_RUNBOOK.md) as well.

1. **Reply only to the account's sign-in email address**, even if the report came from somewhere else.
2. **End every session** (engineer, on the founder's instruction), from the Supabase SQL editor on the right project:
   `delete from auth.sessions where user_id = '<their user id>';`
   This revokes refresh tokens. An access token already issued can keep working until it expires (up to about an hour
   on the default settings), so the next step matters.
3. **The member resets the password** from a fresh reset link (section 5.1). Resetting needs access to the email, so if
   the attacker also controls the email, stop and follow 5.3; do not change anything on the attacker's say-so.
4. **Look for what changed.** The engineer checks the Supabase Auth logs for the account (sign-ins, password changes,
   the times) and the host logs for unusual activity. Do not browse the member's content.
5. **Billing:** if the attacker could reach Manage billing, check in the Stripe dashboard whether anything changed
   (plan, cancellation, payment method). Never fix it by editing billing tables.
6. **Tell the member what happened and what was done** (template A4). If personal data may have been viewed by the
   attacker, record it in the incident log; whether anyone else must be told is a counsel decision
   (breach runbook, section 7).

### 5.5 Administrator lost their authenticator

Follow `docs/security/ADMIN_MFA.md` ("If an admin's authenticator is lost"). In short:

1. **Verify the admin through a channel you already trust** (in person or a known phone number). An email saying "I
   lost my phone" is not enough: this is exactly what an attacker would send.
2. The **Supabase project owner** removes the factor: Authentication → Users → the admin → remove MFA factors, or in
   the SQL editor `delete from auth.mfa_factors where user_id = '<admin user id>';`
3. The admin signs in with the password and enrols a new authenticator at `/admin/mfa`.
4. Record who asked, how they were verified, who removed the factor and when. Check the admin audit log
   (`admin_audit_logs`, `/admin` → Recent admin activity) for actions in the gap.

If the Supabase owner account itself is locked out, only Supabase's own account recovery applies (its two-step recovery
codes, kept privately; `RELEASE_ROLLBACK_AND_INCIDENTS.md` section 6).

## 6. Never

- Never confirm or deny that an email address has an account.
- Never ask for, accept or store a password, a one-time code, a reset link or an authenticator recovery code.
- Never set a member's password for them, and never send a password by email.
- Never change an account's email, or remove an authenticator, on the strength of an email or a chat message alone.
- Never remove an admin's authenticator requirement (migration 085) to "unlock" someone; use the recovery procedure.
- Never "fix" a takeover by deleting the account in the Supabase dashboard: that skips Stripe cancellation and photo
  removal (`SUPPORT_RUNBOOK.md` 5.5).
- Never browse a member's health, journal, prayer, sleep, photo or AI data while investigating.

## 7. Evidence to record

Private log: date and time; user id; what was reported and by which channel; identity checks made and their result;
each action (sessions ended, factor removed, email changed) with who did it, who approved it and the time; what the
auth logs showed; the message sent to the member. Keep downloaded auth logs privately; the hosted log history is short
on lower plans.

## 8. Templates

**A1 Forgot password.** "Hi <name>, on the sign-in screen tap 'Forgot password?' and enter the email you signed up
with. You'll get a link; open it straight away, ideally on the same device, and choose a new password within 30 minutes. If it doesn't arrive
in a few minutes, please check your spam folder."

**A2 Link expired.** "Sorry about that. For your security, reset links only work for a short time. Please request a
new one from 'Forgot password?' and open it straight away on the same device you asked from."

**A3 Lost access to email.** "Thanks for explaining. Your Narrow Gate account is tied to your email address, and we
can only send reset links there. The quickest way back in is to recover that email account with your email provider;
then 'Forgot password?' will work as normal. If that isn't possible, reply and we'll talk through the options. We
can't change sign-in details on the strength of an email alone, which also protects your account."

**A4 After a suspected takeover.** "Hi <name>, thank you for telling us quickly. We've signed your account out on every
device. Please choose a new password now using 'Forgot password?', and use one you don't use anywhere else. If you
use the same password elsewhere, change it there too. <What we found / We'll let you know what we find.> If anything
else looks wrong in your account, please reply here."

## 9. Escalation

| Situation | To | When |
|---|---|---|
| Lost email access with no other route; any email change request | Founder | Before any change |
| Suspected takeover | Founder and engineer | At once |
| More than one account affected, an admin account affected, or alerts S1/S4/S5 firing | Founder and engineer; [breach runbook](BREACH_RESPONSE_RUNBOOK.md) | At once |
| Admin authenticator lost | Supabase project owner | Same day, after verification |
