# App-wide AI budget: administrative controls, hard limits, emergency stop (shipped OFF)

Founder decision 4 of 9 December 2026 (`ECONOMICS-UPDATE-2026-12-09.md` sections 3 and 7): build the scalable app-wide
AI budget with administrative controls and hard limits, **but activate no higher live spending limit**. This is that
build. With nothing changed in the deployment and nothing saved on the new admin page, every AI request is limited
exactly as before: the fixed **$100 a month** app-wide budget, its daily budget, and every per-member limit.

## 1. In one paragraph (for the founder)

There is a new admin page, **Admin → AI budget**. It shows how much the whole app may spend on AI this month, how much
has been spent, and how many paying members, non-paying members with AI and Free AI users the budget covers. It has a
red-button **emergency stop** that halts all AI for everyone within seconds. It also lets an administrator switch the
monthly budget from a fixed figure to one that grows with paying members, but only inside limits the owner sets in
the deployment: the page can never raise spending above those limits, and until the owner sets the main one (the hard
cap), the growing budget cannot be switched on at all. Every change needs a reason and a tick-box confirmation, and is
recorded permanently with who made it and when.

## 2. The formula

> **app-wide monthly budget = min( C, max( F, ⌈ u × A × P + A_free × min(N_free, N_free_cap) + A × min(T, T_cap) ⌉ ) )**
>
> (⌈ ⌉: rounded up to whole dollars.) Daily budget = twice the month's average day of that figure
> (`AI_GLOBAL_DAILY_MULTIPLIER`), or `AI_GLOBAL_DAILY_BUDGET_USD` if the owner set one.

| Symbol | Meaning | Where it comes from | Default | Hard limit (deployment) |
|---|---|---|---|---|
| P | paying members with AI | `count_ai_budget_members_by_source()` (migration 112), the month's highest | counted | — |
| T | members given AI without paying: admin grants, Stripe and store free trials, sandbox purchases, legacy terms on a trialing subscription, live AI testers | same function | counted | — |
| N_free | other members who used AI this month (Free members' Biblical AI) | same function | counted | — |
| A | a Pro member's monthly AI budget | `AI_MEMBER_MONTHLY_BUDGET_USD` | $1.90 | — |
| A_free | a Free member's Biblical AI budget | `FREE_MEMBER_BUDGET_MICROS` | $0.30 | — |
| F | floor: the fixed budget | `AI_GLOBAL_MONTHLY_BUDGET_USD` | $100 | — |
| C | hard cap: the most the app may spend on AI in a month | admin page, else `AI_GLOBAL_HARD_CAP_USD` | none (scaled mode off) | **`AI_GLOBAL_HARD_CAP_USD`**; the admin value is used only up to it |
| u | utilisation factor on paying members | admin page, else `AI_GLOBAL_BUDGET_HEADROOM` | 1.2 | 1 to `AI_GLOBAL_BUDGET_MAX_UTILISATION` (default 2; never above 10) |
| T_cap | most non-paying members budgeted for | admin page | 0 | `AI_GLOBAL_BUDGET_MAX_GRANTED_CAP` (default 100) |
| N_free_cap | most Free AI users budgeted for | admin page | 1,000 | `AI_GLOBAL_BUDGET_MAX_FREE_CAP` (default 2,000) |

Code: `appWideMonthlyBudget` (`src/lib/domain/ai-economics.ts`), the settings rules (`src/lib/domain/ai-budget-settings.ts`),
`resolveAiBudget` (`src/server/services/ai-budget.ts`). u applies to paying members only, as in the approved design; the
earlier scaled mode multiplied the Free term by u as well (one existing test expectation changed from $2,352 to $2,340
because of this).

**Who counts as paying (P).** A Pro entitlement in force backed by a payment: a Stripe Pro subscription that is
`active` or `past_due` (not `trialing`, not revoked), or a production App Store / Google Play Pro purchase in force that
is not a free trial (`period_type` `trial`), not a sandbox purchase and not refunded; plus kept legacy AI terms on a
Stripe subscription that is `active` or `past_due`. It counts the payment, not the label on the entitlement row: a
member who pays and also has an admin grant counts as paying. Everyone else who has AI without paying is in T.
Free members who used AI are in N_free; nobody is counted twice. Each count is the month's highest, so members
leaving mid-month never shrink the budget. Counts only: no member is identified, and only the server can call the
function or read the table.

## 3. Two keys: what an administrator can and cannot do

| | Administrator (admin page, with authenticator) | Deployment owner (environment variables) |
|---|---|---|
| Turn scaled mode on | yes, **only if** the owner has set `AI_GLOBAL_HARD_CAP_USD` | sets the hard cap that makes it possible |
| C | any figure from $0 up to `AI_GLOBAL_HARD_CAP_USD` | sets that ceiling |
| u, T_cap, N_free_cap | within the deployment's maxima | sets the maxima |
| Raise anything above a ceiling | **no**: refused on the page, and held at the ceiling by every server even if the database said otherwise | a deployment change, by design |
| Emergency stop | yes, always | — |

Every value is checked three times: by the admin form (numbers only; no NaN, negatives, exponents or infinity; within
the ceilings; a reason of 5 to 500 characters; a ticked confirmation), by the database (CHECK constraints: C $0 to
$1,000,000, u 1 to 10, caps non-negative), and on every request by the server, which holds each stored value at its
deployment ceiling (the ceiling may have been lowered since it was saved).

## 4. Safe by default, and when something fails

| Situation | What happens | Why |
|---|---|---|
| No settings saved, no environment change | Exactly today's fixed $100 budget; the settings are not even read | the byte-for-byte default |
| No `AI_GLOBAL_HARD_CAP_USD` | Fixed budget whatever the admin page says; the settings are not read | the owner's key is missing |
| Settings cannot be read (database error, unexpected value) | Fixed budget; logged once (`ai.budget_settings`) until a read works again; an older read is never used | the fixed budget is the most conservative existing behaviour |
| Member count cannot be read | Last count this month on that server, else the fixed budget (unchanged) | as before |
| A sudden jump in accounts | Paying members raise the budget only up to C; non-paying and Free AI users only up to their caps (then C) | C bounds everything |
| C = 0 | No AI for anyone (budget $0) | an emergency control, as before |
| A new month | Counts and spend start again for the new month; a previous month's count is never used | unchanged |
| Always in force, in both modes | each member's monthly budget and request limits, the per-request ceilings, the daily budget, 2 requests at once per member, the app-wide in-flight limit, the AI kill switches, the 50/75/90/100% and 80/100% alerts | unchanged |

## 5. The emergency stop and how fast it acts

The stop is stored in the settings row and enforced **in the database**: a trigger on `ai_usage_events` refuses every
new AI reservation while it is on (`ai_emergency_stop`), in the same transaction as the reservation. There is no cache
in between, so it takes effect for the **next request on every server, immediately (0 seconds of caching)**. Requests
that had already been reserved before the stop finish normally; they are bounded by the in-flight window, **at most
180 seconds** (the coach's own deadline is 165 seconds). Members see "AI features are paused for everyone right now.
Everything else in the app keeps working as usual."

**Fail-closed choice.** The existing AI kill switches (`src/server/flags.ts`) treat a *missing* flag as on and an
*unreadable* flag table as off. The stop follows the same rule: no settings row means "not stopped", and because the
check runs inside the reservation itself, the stop can never be skipped because it could not be read: if the database
cannot read it, it cannot make the reservation either, so no AI runs. The other settings (mode, C, u, caps) fail to the
fixed budget rather than stopping AI, because a failed read is far more likely to be a passing database error than an
intended stop, and the stop does not depend on that read.

Other latency bounds: a change to the mode, C, u or the caps reaches every server within **15 seconds**
(`SETTINGS_TTL_MS`; the server that saved it at once); member counts are re-read at most every **5 minutes**.

## 6. Using the admin page (plain words)

Open **Admin → AI budget** (you must be signed in as an administrator with your authenticator code).

- **Emergency stop.** Type why, tick the box, press **Stop all AI now**. AI stops for everyone straight away; the rest of
  the app keeps working. To undo it, type why, tick, press **Resume AI**.
- **Right now** tells you which budget is in force (fixed or scaled), the month's and today's budget, and how much has
  been spent.
- **Who the budget covers** shows the three counts: paying members, members with AI who don't pay (grants, trials,
  testers), and Free members who used AI.
- **Settings and where each comes from** shows every value in force and whether it was set on this page, by the
  deployment, or is the built-in default, and the deployment's limit for it. If a saved value is above the limit, the
  page says it is being held at the limit.
- **The formula, worked out** shows the sum with today's numbers, even while scaled mode is off ("this is what it would
  give").
- **Change the settings.** Leave a box blank to use the default. Type why, tick the box, press **Save settings**. If
  someone else changed the settings since you opened the page, nothing is saved and you are asked to reload.
- **Recent changes** lists the last 20 changes, with who made them, when and why. Nobody can edit or delete them.

## 7. Turning it on later (not done) and what that would authorise

Turning the growing budget on is two deliberate steps by two people (or the founder acting as both):

1. **The owner** sets `AI_GLOBAL_HARD_CAP_USD` in the production deployment (and redeploys). This alone changes nothing:
   with no settings saved and `AI_GLOBAL_BUDGET_MODE` unset, the fixed budget stays.
2. **An administrator** chooses **Scaled** on the admin page, sets C (at most the deployment's cap), u, T_cap and
   N_free_cap, gives a reason and confirms.

What that authorises, with the founder's $1.90 member budget and u = 1.2: up to **$2.28 a paying member a month**
(1.2 × $1.90), plus $1.90 for each non-paying member up to T_cap and $0.30 for each Free AI user up to N_free_cap,
never more than C. Suggested C = $2.28 × paying members (plus the extras the founder wants covered). For example, with
1,000 paying members, T_cap 25 and N_free_cap 300 (and at least that many of each):

> 1.2 × $1.90 × 1,000 + $0.30 × 300 + $1.90 × 25 = $2,280 + $90 + $47.50 → **$2,418 a month** (daily about $161 in a
> 30-day month), if C is at least $2,418; with C = $2,280 the budget is held at $2,280.

That is a ceiling sized to the worst case (every member using their whole allowance); expected spend is a third to a
half of it (`ECONOMICS-UPDATE-2026-12-09.md` section 3.2). C must be reviewed as members grow: it is the one figure
that bounds spending whatever the counts say. Before raising the deployment cap, check the AI provider account's own
spending and rate limits.

## 8. What was deliberately NOT activated

- No settings row exists; scaled mode is off; C is not set anywhere; `AI_GLOBAL_HARD_CAP_USD` is not set in
  `.env.local`, the preview or any deployment.
- The fixed budget ($100 a month, its daily budget), the member limits, the per-request ceilings, the in-flight limits,
  the kill switches, the evaluation caps and public AI access (`ai_coach_public`, off) are unchanged.
- The preview (Codespaces) start-up writes `AI_GLOBAL_BUDGET_MODE=fixed` and no hard cap (`scripts/preview/lib.sh`,
  `write_app_env`), and `.devcontainer/devcontainer.json` sets no AI budget variable, so scaled mode cannot turn on
  there whatever its database says. The emergency stop works there as everywhere.
- The new migration was applied only to the isolated local test database.

## 9. Files, tests, roll back

- Migration `supabase/migrations/20261209000112_ai_budget_admin_controls.sql` (additive; roll-back steps in its header).
  Migration 110's `count_ai_budget_members()` is unchanged and no longer used by the server.
- `src/lib/domain/ai-budget-settings.ts` (ceilings, effective values, input validation), `src/lib/domain/ai-economics.ts`
  (`appWideMonthlyBudget`), `src/server/services/ai-budget.ts` (`resolveAiBudget`), `src/server/services/ai-budget-admin.ts`,
  `src/server/actions/admin-ai-budget.ts`, `src/app/(app)/admin/ai-budget/page.tsx`, the coach's message for the stop
  (`src/server/services/ai-coach.ts`).
- Tests: `tests/unit/ai-budget-admin-controls.test.ts` (formula and bounds, hand-computed; ceilings; validation;
  fail-safe resolution), `tests/integration/ai-budget-admin-controls.test.ts` (access rules, audit, concurrency,
  paid-only counting by source, the stop end to end, reservations held to the resolved budget), and the existing
  `ai-budget-scaled` suites.
- Account deletion: the administrator IDs in the settings row (`updated_by`) and the audit (`changed_by`) are set to
  null when that administrator's account is deleted, as in the other staff audit tables; the audit's append-only rule
  allows that one change and nothing else (`tests/integration/account-deletion-closure.test.ts`).
- Known limits: viewing the admin page refreshes the month's counts (as a request would); audit rows are permanent by
  design; the stop does not interrupt requests already running (at most 180 s); there is no scripted (service-role)
  path to change the settings: an administrator's session is required, or the owner can use SQL directly.
