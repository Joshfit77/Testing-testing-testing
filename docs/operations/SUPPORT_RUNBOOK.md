# Support runbook (E-25b)

Written 2026-12-11. How to answer a member who writes in. Every screen, route and table named here was checked
against the code on this date; where the app has no tool for a job, the step says **GAP** and what to do instead.
Nothing here has been used with real members yet: there is no production deployment and no support inbox.

Related runbooks: [refunds](REFUND_RUNBOOK.md), [account recovery](ACCOUNT_RECOVERY_RUNBOOK.md),
[breach response](BREACH_RESPONSE_RUNBOOK.md), [access review](ACCESS_REVIEW_RUNBOOK.md).

## 1. Purpose

Give every member a prompt, kind and accurate answer, without anyone reading more member data than the question needs
and without promising something the app cannot do.

## 2. Roles (placeholders: fill in privately, never in this repository)

| Role | Who | Can do |
|---|---|---|
| **Founder** | `<FOUNDER>` | Everything below; approves refunds outside policy, goodwill access and anything touching production data |
| **Support** | `<SUPPORT>` | Reads and answers the inbox; guides members through the member-facing screens. **No** admin pages, and **no** Supabase, Stripe, RevenueCat or store-console access unless the founder grants it (see the access review). Anything that needs an admin page or a dashboard goes to the founder or engineer |
| **Engineer** | `<ENGINEER>` | Reads logs and database rows to diagnose; makes changes only through code, migrations and the documented runbooks |

One person may hold several roles today. The roles still matter: they say which hat you are wearing and what that hat
may touch.

**GAP: there is no support-only role in the app.** `profiles.role` allows only `user` or `admin`
(`supabase/migrations/20261016000001_core_schema.sql`), and every admin page checks the same thing (`requireAdmin()` in
`src/server/auth.ts`: role `admin` plus a session verified with an authenticator). So the admin pages named in this
runbook (`/admin/subscriptions`, `/admin/reports`) also open `/admin/flags`, `/admin/ai-live` and every other admin
tool. Do not make a support person an admin to give them those pages ([access review](ACCESS_REVIEW_RUNBOOK.md),
section 5); the founder or engineer looks them up instead. A narrower support role is a recommended follow-up.

## 3. The support inbox

- **GAP (E-25a): no support address exists yet.** The Privacy Policy draft shows "[Contact details to be added.]"
  (`src/app/legal/privacy/page.tsx`), and `src/app/legal/delete-account/page.tsx` notes the same. TestFlight and both
  stores require one. Until the founder sets one up, this runbook cannot be used with members.
- Placeholder in this document: `<SUPPORT_INBOX>`. Keep the real address out of this public repository until it is
  published in the app anyway.
- Aim: acknowledge within one working day, resolve or give a next date within three. These are proposals for the
  founder to confirm, not promises; do not publish them until confirmed.

## 4. Triggers

A message to `<SUPPORT_INBOX>`, a store review that describes a problem, an App Store / Google Play customer contact
forwarded by the store, or an alert in `ALERT_RULES.md` that affects members (for example B6, "paying twice").

## 5. Procedure

### 5.1 Every message

1. **Identify the topic** and open the matching section or runbook (table below).
2. **Check identity before acting.** The "From" line of an email can be forged, so a message that *appears* to come
   from the sign-in address is not proof. Prefer that the member makes the change themselves while signed in
   (cancel, delete, export, restore purchases). When we must act for them (a refund, a cancellation in the Stripe
   dashboard, a deletion by hand), first send a **new** message (not a reply) to the account's sign-in address,
   saying what was asked and asking them to confirm, and act only on a reply to that message. Answering general
   questions needs no check. Never change anything for someone who only *says* they own an account. Identity
   questions go to the [account recovery runbook](ACCOUNT_RECOVERY_RUNBOOK.md).
3. **Look up only what the question needs.** The admin pages show aggregate data by design ("Individual health,
   nutrition, journal and AI data is never shown here", `/admin`). Do not open a member's workouts, food diary,
   prayer journal, sleep, photos or AI conversations to answer a support question. There is no admin screen for them
   and none should be improvised with SQL.
4. **Answer with a template** (section 7), adjusted to the person.
5. **Record it** (section 8).

### 5.2 Where each topic goes

| Topic | Where | Notes |
|---|---|---|
| Can't sign in, forgot password, lost email access, "someone else is in my account" | [Account recovery](ACCOUNT_RECOVERY_RUNBOOK.md) | |
| Refund, charged twice, charged after cancelling | [Refunds](REFUND_RUNBOOK.md) | |
| How to cancel | Section 5.3 | |
| "I paid but I'm still on Free" | Section 5.4 | |
| Delete my account / my data | Section 5.5 | |
| Copy of my data | Section 5.6 | |
| AI coach or Bible study helper "doesn't work" | Section 5.7 | Both are switched off for members |
| Bug or crash | Section 5.8 | |
| Report of another member (Friends) | Founder or engineer reads `/admin/reports` (admin only) | Friends & Challenges is switched off (`friends_challenges` flag); reports should not arrive while it is off |
| A worry about someone's safety, self-harm or a medical emergency in a message | Reply with emergency-services guidance at once (template T9) and tell the founder | Support is not a crisis service and must not try to counsel |
| Possible data exposure ("I can see someone else's data") | [Breach response](BREACH_RESPONSE_RUNBOOK.md), **at once** | |

### 5.3 How to cancel

The member does this themselves. The app's own wording is on Profile → Plans & billing (`/profile/billing`,
"How to cancel"):

- **Website (Stripe):** Plans & billing → **Manage billing** → Cancel subscription. Access continues to the end of the
  paid period.
- **iPhone / iPad (App Store):** Settings → their name → Subscriptions → Narrow Gate Fitness → Cancel Subscription.
- **Android (Google Play):** Google Play → profile → Payments & subscriptions → Subscriptions → Narrow Gate Fitness →
  Cancel.
- Deleting the app never cancels anything. Deleting the account cancels a **website** subscription only.

We cannot cancel an App Store or Google Play subscription for a member. The founder can cancel a Stripe subscription
in the Stripe dashboard if a member cannot reach Manage billing (record why).

### 5.4 "I paid but I'm still on Free"

The plan is read only from `user_entitlements`, which only the billing code writes (`recomputeEntitlement` /
`apply_entitlement`). Never edit it by hand.

1. Ask which store they paid through and roughly when.
2. **App Store / Google Play:** ask them to open Plans & billing and tap **Restore purchases** while signed in to the
   **same** Narrow Gate account they bought on. A purchase restored on a different Narrow Gate account moves to that
   account (RevenueCat transfer, `docs/MOBILE_BILLING.md`), so ask which account they used.
3. **Website (Stripe):** most delays clear within the next reconcile run (every ~30 minutes, `/api/billing/reconcile`, once the
   job is switched on: `billing-reconcile.yml` skips it while `BILLING_RECONCILE_URL` is unset).
   If not, the engineer checks the alert rules B1 (Stripe webhook failures) and B4/B5 (replay backlog), and the row in
   `subscriptions` for their account. Fixes go through the webhook/reconcile path, not a manual row edit.
4. **Sandbox (TestFlight / App Review) purchases** unlock nothing unless the account is on the sandbox tester list
   (`/admin/subscriptions` → Sandbox testers, admin only). That list is for testers only, never for paying members.

### 5.5 Account deletion

- **Signed-in member:** You → Privacy & data → Delete account (type DELETE, enter password). The public explanation is
  `/legal/delete-account`. The server action (`deleteAccountAction` → `deleteUserAccount`) cancels Stripe
  subscriptions first, removes stored photos, deletes the sign-in account (personal tables cascade), clears rate-limit
  counters, then asks Stripe and RevenueCat to delete their customer records.
- **If deletion stops part-way**, the member sees which step failed (`deletionFailureMessage`). Ask them to try again;
  if it keeps failing, it goes to the engineer with the time it happened (logs `account.delete.*`).
- **Store subscribers** must cancel in the App Store / Google Play themselves; deletion does not stop store billing.
- **GAP: no admin or support tool deletes an account for someone who cannot sign in.** Do not delete the user in the
  Supabase dashboard: that skips cancelling Stripe, removing photos and deleting the processor records. First try to
  restore access ([account recovery](ACCOUNT_RECOVERY_RUNBOOK.md)) so they can delete it themselves. If that is
  impossible, the engineer follows the same order as `deleteUserAccount` (`src/server/services/account-deletion.ts`)
  by hand, with the founder's written approval, the identity check in 5.1 step 2, and a record of each step:
  0. **Before anything else**, note privately the user id, the sign-in email and the Stripe customer id
     (`billing_customers.stripe_customer_id` for that user id). The `billing_customers` row is deleted together with
     the user, so read it first or the Stripe customer cannot be found afterwards.
  1. Cancel any active Stripe subscription in the Stripe dashboard. If this fails, stop: nothing else is deleted.
  2. Remove the member's folders (named by the user id) in the `avatars`, `progress-photos` and `body-scans` storage
     buckets.
  3. Delete the auth user (Supabase dashboard → Authentication → Users). Personal tables cascade.
  4. Delete the rate-limit counters keyed by the user id:
     `delete from public.rate_limit_counters where key like '%<user id>%';`
     Counters keyed by the hashed sign-in email cannot be found by hand (the hash uses a server secret); the
     limiter's own clean-up removes windows older than two days (migration `20261101000046_billing_integrity.sql`).
  5. Delete the Stripe customer (using the id from step 0) and the RevenueCat customer (the app user id is the user
     id).

  A tested admin tool for this is a recommended follow-up.
- **Leftovers** after deletion (logs, backups, the admin audit log keeping account ids, processor follow-up) are open
  item E-19a; retention periods are a counsel decision. Do not tell a member "every trace is gone".

### 5.6 A copy of their data

Signed in: You → Privacy & data → **Download my data** (`GET /api/account/export`, a JSON file, limited to 3 an hour).
What the export does and does not include is open item E-19a; do not promise completeness beyond what the screen says.
**GAP:** no tool exports data for someone who cannot sign in; restore access first.

### 5.7 AI features

Both assistants (the AI coach and the Bible study helper) are closed to members: the strict flags `ai_coach_public`
and `biblical_ai` are off, so only accounts on the founder's Live AI tester list reach the real provider
(`src/lib/ai/live-gate.ts`). Members are told "The AI Coach isn't open to members yet. Everything else in the app
works normally." (`LIVE_AI_NOT_OPEN`). Do not promise a date. Flags are changed only by an admin at `/admin/flags`,
and turning either of those two on needs the founder's explicit approval; it is outside support's role. (`ai_coach`
itself is the master switch and is normally on; see the [access review](ACCESS_REVIEW_RUNBOOK.md), 4.1.)

### 5.8 Bugs and crashes

1. Ask for: device and app version (or browser), what they tapped, what they expected, what happened, the time.
2. Never ask for a password, a one-time code or a screenshot that shows one.
3. The engineer looks for the time in the host logs (`scope` names in `docs/ERROR_MONITORING.md` and
   `ALERT_RULES.md`). Server error lines contain no personal data by design.
4. If many members are affected, it is an incident: `RELEASE_ROLLBACK_AND_INCIDENTS.md` section 5.

## 6. Never

- Never edit `user_entitlements`, `subscriptions`, `store_subscriptions`, `billing_customers`, `stripe_events` or
  `revenuecat_events` by hand in production. Billing state changes only through the providers and the app's webhook and
  reconcile code.
- Never read a member's health, nutrition, journal, prayer, sleep, photo or AI-conversation data to answer a support
  question.
- Never ask for or accept a password, one-time code, card number or recovery code. If a member sends one, tell them to
  change it and delete the message from the inbox.
- Never change an account's email, password or sign-in settings for someone whose identity you have not confirmed.
- Never promise a refund for an App Store or Google Play purchase: Apple and Google decide those.
- Never promise a feature, a date or a legal outcome. Never give medical, legal or pastoral counselling by email.
- Never paste member messages, emails or ids into public places (GitHub issues, this repository, chat tools without a
  data agreement).

## 7. Message templates

Plain and kind; adjust names and details. Placeholders are in angle brackets.

**T1 Acknowledgement.** "Hi <name>, thank you for writing to us. We've received your message and will come back to you
by <day>. If anything changes in the meantime, just reply here."

**T2 How to cancel (store).** "You can cancel at any time. Because you subscribed through <the App Store / Google
Play>, the cancellation happens there: <path from 5.3>. You keep Pro until the end of the period you've paid for. We
can't cancel store subscriptions for you, but we're glad to help if anything is unclear."

**T3 How to cancel (website).** "You can cancel at any time from Profile → Plans & billing → Manage billing → Cancel
subscription. You keep Pro until the end of the period you've paid for, and you won't be charged again."

**T4 Purchase not showing.** "Sorry for the trouble. Please open Profile → Plans & billing while signed in to the
Narrow Gate account you bought on, and tap Restore purchases. If Pro still doesn't appear, reply with roughly when you
bought it and through which store, and we'll look into it."

**T5 Deletion.** "You can delete your account and its data from You → Privacy & data → Delete account. If you'd like a
copy first, use Download my data on the same screen. Deleting the account does not cancel a subscription billed by
Apple or Google, so please cancel that in your store account too. More detail: <site>/legal/delete-account."

**T6 AI features.** "The AI features are switched off for now while we finish reviewing them. Everything else in the
app works as normal. We'll let members know in the app when that changes."

**T7 Bug report.** "Thank you for telling us. So we can find it, could you send: the device and app version (or
browser), what you tapped, and roughly when it happened? Please don't send passwords or codes."

**T8 Closing.** "Glad that's sorted. If anything else comes up, just reply to this email."

**T9 Safety concern.** "Thank you for telling us. We're not able to provide emergency help by email. If you or anyone
else is in danger, please contact your local emergency number now. In the US you can call or text 988 to reach the
Suicide & Crisis Lifeline." (The founder should confirm the wording and the lines for other countries before launch.)

## 8. Evidence to record

In a private support log (not in this repository): date and time received and answered, topic, the account's user id
(not health or content data), what was done and by whom, the template used, and any follow-up date. Refunds, deletions
done by hand and identity decisions also need the founder's approval recorded.

## 9. Escalation

| Situation | To | When |
|---|---|---|
| Anything outside these steps, or a member who is unhappy with an answer | Founder | Same working day |
| Bug affecting more than one member, failed deletion, purchase not reflected after reconcile | Engineer | Same working day |
| Possible data exposure or account takeover | Founder and engineer, then the [breach runbook](BREACH_RESPONSE_RUNBOOK.md) | At once |
| Legal threat, regulator contact, request from law enforcement, data-protection request you cannot complete in the app | Founder, who involves counsel | At once; do not reply on substance first |
