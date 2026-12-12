# Billing go-live runbook (App Store subscriptions)

Use this to switch iPhone subscriptions from sandbox to real money. Read `docs/MOBILE_BILLING.md` first: it explains
how purchases become plans.

Prices are fixed by the owner:
- Pro All Access is $24.99 a month and $149.99 a year;
- Plus is not sold.

Nothing here changes prices, and no step may add a trial, discount or offer without the owner's written approval.
Web billing (Stripe) stays off: `STRIPE_LIVE_APPROVED=false`.

**Approvals.** `<FOUNDER>` approves each "go" step. `<ENGINEER>` checks the database results **(pro)**.

## 1. Preconditions (all must be true)

- [ ] Production is set up (`PRODUCTION_SETUP_RUNBOOK.md`) and passes its checks.
- [ ] The sandbox purchase matrix passed on a TestFlight build against staging (`MOBILE_BILLING.md`, "Sandbox test
      plan"; `docs/device-testing/PAYMENTS_SANDBOX_VS_PRODUCTION.md`). Covered: buy, renew, cancel, upgrade from
      Plus, restore, transfer to another account, refund.
- [ ] Local purchase-sheet checks done in Xcode with the StoreKit file (`docs/device-testing/IOS_BACKUP_AND_STOREKIT.md`).
- [ ] The Terms, Privacy Policy and subscription wording have been reviewed by counsel. The legal texts are placeholders
      until then.
- [ ] The refund and support runbooks have real contact routes (`REFUND_RUNBOOK.md`, `SUPPORT_RUNBOOK.md`).

## 2. Store side

1. App Store Connect: the subscription group "Pro All Access" holds `ngf_pro_monthly` ($24.99) and
   `ngf_pro_yearly` ($149.99), submitted with the app version. Paid Apps agreement, tax and banking are complete.
2. RevenueCat production project:
   - App Store app with the real bundle id;
   - entitlement `pro` attached to both products;
   - webhook to `https://<domain>/api/revenuecat/webhook` with its own Authorization value.
3. On the production host, set `REVENUECAT_SECRET_API_KEY`, `REVENUECAT_PUBLIC_KEY_IOS` and `REVENUECAT_WEBHOOK_AUTH`
   (production values, never staging). `REVENUECAT_ALLOW_SANDBOX` stays `false`.

## 3. Reconciliation must run before the first real purchase

1. In the GitHub `billing` environment, set `CRON_SECRET` (the same as the host's) and `BILLING_RECONCILE_URL`.
   Enable the "Billing reconciliation" workflow (`docs/ERROR_MONITORING.md`) **(pro)**.
2. Add `billing-reconcile:75m` to `READINESS_JOBS` on the host. A stale or failing run then shows in readiness
   (`ALERT_RULES.md` J2, J3, J4).
3. Wait for two runs, then check that both logged `billing.reconcile` and wrote a `job_runs` row.

## 4. First real purchase (owner's own account)

1. With TestFlight against production, buy the monthly plan with the owner's own Apple ID (this is a real charge).
2. Within a minute, the account shows Pro. A `store_subscriptions` row for the account has `is_sandbox = false`
   **(pro)**.
3. Cancel in iPhone Settings, Subscriptions. The plan stays until the period ends.
4. Request the refund through Apple (`REFUND_RUNBOOK.md`). When Apple confirms it, Pro ends and the next reconcile
   agrees.

## 5. Go

`<FOUNDER>` records the date and the commit in the readiness report. Watch the J and B alert rules daily for the first
two weeks.

## Rolling back

Remove the products from sale in App Store Connect. Existing subscribers keep what they paid for, and the app keeps
honouring it. Do not delete RevenueCat products or entitlements. To stop new purchases, use the store side, not code.
