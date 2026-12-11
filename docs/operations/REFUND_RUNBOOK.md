# Refund runbook (E-25b)

Written 2026-12-11. How refunds, disputes and double charges are handled for Pro All Access ($24.99 a month or
$149.99 a year). The app behaviour described here was read from the code on this date
(`src/server/services/billing.ts`, `src/lib/billing/revenuecat.ts`, `src/server/services/billing-reconcile.ts`) and is
covered by integration tests against local stand-ins. **No real refund has ever been processed**: billing has never
run against live Stripe, RevenueCat, App Store or Google Play (`docs/MOBILE_BILLING.md`, "Not tested").

## 1. Purpose

Refund the right amount through the right channel, and let the app update the member's plan by itself, so nobody
ever edits billing data by hand.

## 2. Roles (placeholders)

| Role | Refund duties |
|---|---|
| **Founder** `<FOUNDER>` | Sets the refund policy (with counsel), approves every Stripe refund, holds the Stripe dashboard |
| **Support** `<SUPPORT>` | Talks to the member, gathers facts, points store customers to Apple or Google, requests the founder's approval |
| **Engineer** `<ENGINEER>` | Checks that the app reflected a refund (rows and logs), investigates when it did not |

## 3. Who can refund what

| Where the member paid | Who issues the refund | Our part |
|---|---|---|
| **Website (Stripe)** | **We do**, in the Stripe dashboard (Payments → the payment → Refund; wording may differ) | Decide, refund, record; the app's webhook updates the plan |
| **iPhone / iPad (App Store)** | **Apple only.** The member asks Apple (Apple's "Report a Problem" page or their purchase history). We cannot issue, approve or reverse an App Store refund | Explain how to ask Apple; the app reflects Apple's decision through RevenueCat |
| **Android (Google Play)** | Google, or us from the **Play Console** (Order management → the order → Refund; confirm the current wording). Android billing is not launched yet | Founder decides; the app reflects it through RevenueCat |

## 4. Triggers

A member asks for a refund; a member was charged twice; a charge after cancelling; alert **B6** "Paying twice"
(`billing.reconcile.duplicate_paid_sources`, `ALERT_RULES.md`); a dispute (chargeback) notice from Stripe.

## 5. Policy (founder and counsel decide; not set yet)

No refund policy is written down yet. Before the first paying member, the founder decides, with counsel, at least:
whether unused time on a yearly plan is refunded (and how much), how to treat a charge just after a renewal the member
forgot, and goodwill refunds. Auto-renewal and refund disclosures must be checked against federal and state law
(`docs/legal-remediation/LEGAL_BLOCKERS_REMAINING.md`, S3). Until then, every Stripe refund needs the founder's case by
case approval. Do not quote a policy to members that has not been approved.

## 6. Procedure

### 6.1 Website (Stripe) refund

1. **Confirm the account and the charge.** The "From" line of an email can be forged, so a request that appears to
   come from the sign-in address is not enough on its own. Send a **new** message (not a reply) to the account's
   sign-in address describing the refund and any cancellation asked for, and act only on a reply to that message
   (`SUPPORT_RUNBOOK.md` 5.1, step 2). If the member only wants to stop future charges, they can cancel themselves
   while signed in (Plans & billing → Manage billing). Find the payment in the Stripe dashboard by the member's email
   or the amount and date. Record the payment id in the private log, not in any shared tool.
2. **Get the founder's approval** for the amount (full or partial) and whether the subscription should also stop.
3. **Issue the refund** in the Stripe dashboard.
4. **Decide about the subscription.** A refund does **not** cancel the Stripe subscription; the app leaves that to
   the owner on purpose (`revokeForCharge`). If the member is leaving, also cancel the subscription in the Stripe
   dashboard, otherwise it renews at the next period and charges again.
5. **Check the app reflected it** (engineer, within about an hour):
   - A **full** refund of the payment for the **current** period ends access for that period: the member's row in
     `subscriptions` gets `access_revoked_at` and `access_revoked_reason = 'refund'`, and the plan is recomputed (the
     member sees Free on `/profile/billing`).
   - A **partial** refund leaves access unchanged (log line `billing.partial_refund`). This is the intended
     behaviour for goodwill refunds.
   - A refund of an **earlier** period's payment does not touch the current period (log line
     `billing.revoke_skipped_earlier_period`).
   - A later payment for a **newer** period restores access automatically.
   - If the `charge.refunded` webhook was lost, the reconcile job replays Stripe's event log (up to Stripe's 30-day
     retention) every ~30 minutes, once the job is switched on (`BILLING_RECONCILE_URL`; reconcile is dormant today).
     Alerts B1, B4 and B5 cover failures.
6. **Tell the member** (template R1) and record the case (section 8).

### 6.2 App Store refund

1. Explain kindly that Apple handles App Store refunds and we cannot see or decide them (template R2).
2. Do not promise an outcome. Apple decides.
3. **Expected, not yet verified live:** if Apple refunds, RevenueCat reports it; the app re-reads the member from
   RevenueCat on the webhook (`POST /api/revenuecat/webhook`) and stores `refunded_at` in `store_subscriptions`. A
   refund of the current purchase ends access at the refund time (`docs/MOBILE_BILLING.md`, "Refund";
   `src/lib/billing/revenuecat.ts`). This is from the code and local stand-in tests only; the real RevenueCat API and
   webhooks have never been exercised (`docs/MOBILE_BILLING.md`, "Not tested"). The engineer checks the member's
   `store_subscriptions` row after the first real refunds.
4. Remind the member that a refund does not necessarily cancel future renewals: they cancel in Settings → their name →
   Subscriptions.

### 6.3 Google Play refund (once Android billing launches)

1. Founder decides. The member can also ask Google directly.
2. Refund from the Play Console. A refund on its own may leave the subscription and access running. When access should
   end, choose the option that also **revokes** the subscription (removes access) there, and cancel it if the member
   is leaving; confirm the current wording in the Play Console.
3. **Expected; unverified until an Android sandbox test:** the app should reflect the refund or revocation through
   RevenueCat as for Apple (`store_subscriptions.refunded_at`). Android billing is not launched and the real
   RevenueCat webhooks have never run (`docs/MOBILE_BILLING.md`, "Not tested"), so the engineer checks the member's
   `store_subscriptions` row and `/profile/billing` after each Google Play refund until that test has passed.

### 6.4 Charged twice

Two kinds:

- **Website and a store at the same time** (alert B6). The app already gives the member the higher plan once, with no
  double grant (`recomputeEntitlement`). The member is still paying twice. Usually the simplest fix is to refund and
  cancel the **Stripe** side, because we control it; the founder decides. Explain that the store subscription stays
  and how to cancel it if they prefer to keep the website one instead.
- **Two charges in Stripe.** Check whether one is a renewal and one a new checkout (two subscriptions). The founder
  refunds the duplicate and cancels the extra subscription in the Stripe dashboard. The engineer then confirms in
  `subscriptions` that the member keeps exactly one active row.

### 6.5 Disputes (chargebacks), Stripe

- A new dispute ends access for the disputed period (`charge.dispute.created` → `access_revoked_reason = 'dispute'`),
  unless Stripe already shows it as won.
- If the dispute is later **won**, access for that period comes back by itself (`charge.dispute.closed`).
- Respond to the dispute in the Stripe dashboard with factual evidence only (sign-up date, plan, renewal terms shown,
  usage counts). Never include health, journal or prayer content as evidence.

## 7. Never

- Never edit `subscriptions`, `store_subscriptions`, `user_entitlements`, `billing_customers`, `stripe_events` or
  `revenuecat_events` by hand in production to "give back" or "take away" access. The plan follows the providers. If
  the app did not reflect a refund, find out why (logs, reconcile report) and fix the cause.
- Never tell a member we have refunded or will refund an App Store purchase. Only Apple does that.
- Never refund in Stripe without the founder's approval while no policy exists.
- Never move money outside the provider (bank transfer, gift card) as a "refund".
- Never write card details, payment ids or member emails into this repository, an issue or a chat log.
- Never change a price to settle a complaint. Prices are fixed in code (`APPROVED_PRO_PRICE_CENTS`) and need the
  owner's written approval.

## 8. Evidence to record

Private refund log: date, member user id, channel (Stripe / App Store / Google Play), amount and currency, the
provider's payment or order id, reason, who approved, whether the subscription was also cancelled, and the date the
engineer confirmed the app reflected it. Keep Stripe's own refund record as the source of truth.

## 9. Templates

**R1 Website refund issued.** "Hi <name>, we've refunded <amount> to the card you paid with. Banks usually show it
within 5 to 10 working days. <Your subscription has also been cancelled, so you won't be charged again. / Your
subscription continues, and your next renewal is on <date>.> Thank you for your patience."

**R2 App Store purchase.** "Hi <name>, because you subscribed through the App Store, Apple handles refunds and we
aren't able to issue or approve them ourselves. You can ask Apple from your purchase history (Apple's 'Report a
Problem' page). If you also want to stop future renewals, cancel in Settings → your name → Subscriptions. We're sorry
for the trouble."

**R3 Google Play purchase.** "Hi <name>, thanks for letting us know. <We've refunded <amount> through Google Play;
how long it takes to reach you depends on how you paid. / You can also ask Google directly from your Google Play order
history.> To stop future renewals, cancel in Google Play → Payments & subscriptions → Subscriptions."

**R4 Charged twice.** "Hi <name>, you're right, you were paying for Pro twice: once <on our website / through the App
Store> and once <...>. You only ever need one. We've refunded <amount> and cancelled the website subscription, so your
<store> subscription continues as normal. Sorry for the mix-up."

**R5 Refund declined.** "Hi <name>, thank you for explaining. We aren't able to refund this charge because <reason
under the approved policy>. Your subscription is <cancelled and Pro stays until <date> / still active>. If something
isn't working as it should, please tell us and we'll help."

## 10. Escalation

| Situation | To |
|---|---|
| Any refund while no policy exists; any refund over one period's price; any dispute | Founder |
| Refund not reflected in the app after two reconcile runs (~1 hour); alerts B1/B3/B4/B5 firing | Engineer |
| Member threatens legal action or mentions a regulator or consumer agency | Founder, who involves counsel; acknowledge only |
| Many refund requests about the same problem | Founder and engineer; may be an incident (`RELEASE_ROLLBACK_AND_INCIDENTS.md` section 5) |
