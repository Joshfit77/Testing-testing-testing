# AI cost controls and projections

2026-11-13, branch `claude/pro-premium`. These are **modelled figures, not measurements**: no API key is configured here,
so no live model call was made. Model prices are Anthropic's published first-party prices (per million tokens), as recorded in
`docs/ai-eval/COST_MODEL.md` and coded in `src/lib/domain/ai-economics.ts`. Expected request sizes come from the
same cost model (measured prompt sizes, assumed output lengths).

## What is enforced now (server side, before any provider call)

All of this is in the database function `reserve_ai_usage` (migration `20261113000066_ai_cost_controls.sql`), which the
server calls under a per-member lock and then a global lock. The app cannot skip it: members cannot call it, and the
provider is only called after it succeeds.

| Control | Default | Where | When reached |
|---|---|---|---|
| Per-member monthly AI budget (money) | $1.40 (the owner target; see below) | `AI_MEMBER_MONTHLY_BUDGET_USD` | AI requests are refused until the 1st: "You've reached this month's AI allowance… everything else in the app keeps working" (HTTP 429) |
| Global monthly AI budget (money, every member and every AI feature, including the Bible helper) | $100 | `AI_GLOBAL_MONTHLY_BUDGET_USD` | All AI is paused until the budget is raised or the month ends; message says non-AI features are unaffected (HTTP 503). `0` switches AI off |
| Global **daily** AI budget (money, the whole app, per UTC day; migration 081) | twice the month's average day ($100 × 2 / 30 ≈ $6.67), never more than the monthly budget | `AI_GLOBAL_DAILY_BUDGET_USD` | All AI is paused until midnight UTC; message says so and that non-AI features are unaffected (HTTP 503). If the app passes no daily figure, the database applies the same default, so there is always a daily limit |
| Alerts to operators | 50%, 75%, 90%, 100% of the global budget, once each per month; 80% and 100% of the daily budget, once each per day. "Used up" (100%) is also sent the first time a request is refused for lack of global budget, since requests stop just short of 100% of real spend; billed failures that cross a threshold alert too | server log `ai.budget_alert` + optional `AI_BUDGET_ALERT_WEBHOOK_URL` (Slack-style `{text}`) | Totals only, never member data |
| Requests running at once, per member | 2 | `ai-budget.ts` | "Your previous AI request is still being answered" (HTTP 409) |
| Requests running at once, whole app | 20 | `AI_MAX_CONCURRENT` | "The AI coach is busy right now. Please try again in a minute." (HTTP 503) |
| Request count allowance (unchanged) | 150 a month on Pro | `PLAN_PRO_AI_MONTHLY_LIMIT` | as before |
| Larger-model share | **10 a month (was 15)** | `PLAN_PRO_AI_SMART_MONTHLY_LIMIT` | requests run on the fast model; plan generation (which needs the larger model) stops |
| Automatic switch to the fast model | when the member's budget no longer covers a larger-model request plus a standard request for everything left in their allowance, or the app has used 90% of the global monthly budget or 90% of today's (corrected 3 December 2026: this row first said "when a member has used 75% of their budget", migration 066's rule, which migration 068 replaced) | migrations 068, 081 | chat continues on Haiku instead of Sonnet, with a line saying why; plan generation is refused rather than downgraded |
| Per-request cost ceiling (chat) | $0.015 on the fast model, $0.40 on the larger | `REQUEST_CEILING_MICROS`, `roundOutputBudget` | each round's output is limited to what is left under the ceiling (after the expected input); near it, the round is a short final answer (2,000 tokens, no tools). The most a request can go over is that one short round |
| Per-minute rate limit (unchanged) | per route | `reserve_ai_usage`, route limits | as before |
| Request length (unchanged, reviewed) | chat message ≤ 4,000 characters; history ≤ 24,000 characters; ≤ 6 tool rounds; output ≤ 12,000 tokens (chat), 16,000 (plan), 8,000 (meal plan), 2,000–2,500 (photos), 1,500 (weekly report), 1,200 (food explain), 2,000 (Bible helper, question ≤ 600 characters) | `schemas.ts`, `ai-coach.ts`, each service | the request is refused (too long) or the answer is marked "shortened" |

How the money is counted: each request holds its **expected** cost while it runs; when it finishes, the hold is replaced
by its **real** cost, computed from the provider's usage block (uncached input, cache writes, cache reads and output each at
its own price). A failed provider call gives the hold back. A request whose server died is closed after 6 minutes and
charged at its estimate, so a crash can't leak budget. The Bible helper (Pro only since the 2026-11-13 overhaul) keeps its own question limits; it checks the
global budget before each question and adds its real cost afterwards.

**Nothing here charges a member extra or touches non-AI features.** Reaching any limit only stops AI requests, with a
message saying so. Logging, programs, nutrition, Faith (including the 40-day challenge), GPS, sleep and the daily recovery
check-in keep working.

Changed business rule, stated plainly: the larger-model share on Pro went from 15 to 10 a month so that a member who uses
the whole allowance stays within the sustainable budget at expected costs. The 150-request allowance and the prices are
unchanged. Both are environment settings, so the owner can restore 15 without a code change.

## How the per-member budget is derived

Updated 2026-11-27 for the founder-approved prices ($24.99 a month, $149.99 a year; previously $17.99 / $119.99, and
before that $19.99 / $149.99). The AI budget, the 150 requests and the 10 larger-model requests are **unchanged**: a
higher price never raises AI spending on its own.
`revenueChannels()` and `channelEconomics()` in `src/lib/domain/ai-economics.ts` work out, for every way a member can pay,
what is left after the provider's fees (provider fees as published, checked 2026-11-13):

* **Stripe (web):** 2.9% + 30¢ per charge, plus Stripe Billing's 0.7% of billing volume. A yearly member is charged
  once a year, so the 30¢ is paid once, not twelve times.
* **Google Play:** 15% on subscriptions from the first day.
* **App Store:** 30% in a subscriber's first year of paid service, 15% after a year, or 15% from the start under the
  App Store Small Business Program.
* **RevenueCat:** free up to $2,500 of monthly tracked revenue, then 1%. Modelled at 1% throughout (conservative).
* **Other operating cost:** $1.00 per Pro member-month (hosting $0.35, database $0.30, storage $0.10, email and
  monitoring $0.10, support and other tools $0.15). These are estimates, not bills.
* **Refunds and chargebacks:** 2% of gross held back.
* Yearly prices are spread over 12 months, and the AI budget is enforced **month by month**: a yearly member gets a
  monthly allocation, can't spend the year's AI in the first month, and a refund in month 2 doesn't leave a year of AI
  already spent.

Per Pro member-month, with AI at the full $1.40 budget (the most a member can be charged in AI before being stopped):

| Channel | Gross | Net after fees | Refunds (2%) | Other costs | AI (max) | Left | AI as % of net |
|---|---|---|---|---|---|---|---|
| Web, monthly (Stripe) | $24.99 | $23.79 | $0.50 | $1.00 | $1.40 | $20.89 | 5.9% |
| Web, yearly (Stripe, charged once) | $12.50 | $12.02 | $0.25 | $1.00 | $1.40 | $9.37 | 11.6% |
| Google Play, monthly (15%) | $24.99 | $20.99 | $0.50 | $1.00 | $1.40 | $18.09 | 6.7% |
| Google Play, yearly (15%) | $12.50 | $10.50 | $0.25 | $1.00 | $1.40 | $7.85 | 13.3% |
| App Store, monthly at 15% | $24.99 | $20.99 | $0.50 | $1.00 | $1.40 | $18.09 | 6.7% |
| App Store, yearly at 15% | $12.50 | $10.50 | $0.25 | $1.00 | $1.40 | $7.85 | 13.3% |
| App Store, monthly at 30% | $24.99 | $17.24 | $0.50 | $1.00 | $1.40 | $14.34 | 8.1% |
| **App Store, yearly at 30% (lowest)** | **$12.50** | **$8.62** | $0.25 | $1.00 | $1.40 | **$5.97** | **16.2%** |

**No channel is flagged any more.** At the earlier $119.99 yearly price, App Store yearly in the first year was at
20.3% of net (just over the 20% guideline). At $149.99 it is 16.2%, and 20% of its $8.62 net would be $1.72, above the
$1.40 target. Every channel leaves at least $5.97 a member-month after AI at the full budget, fees, refunds and other
costs. The $1.40 target was **kept** (not raised to $1.72): raising AI spending is a separate owner decision. At typical
use ($0.37–0.70 a member-month) AI is 2–8% of net on every channel.

What this means at a typical member ($0.70 of AI): $21.59 left on web monthly, $6.67 on the lowest channel.
These figures come from `channelEconomics()` and are checked by `tests/unit/ai-economics.test.ts`.

## What a request costs (expected, cold cache)

> Phase 4 (2026-12-03): the coach's requests are larger, and the estimates are higher ($0.0044 Haiku chat, $0.099
> Sonnet chat, $0.145 program draft, cold). See `docs/phase-4/COST-ESTIMATES.md`, including the decision it raises
> about the heavy cold-cache case. The figures below are the amounts the server holds and were not changed.

| Request | Model | Expected cost | Held while running |
|---|---|---|---|
| Chat, fast | Haiku 5.5 | $0.0034 | $0.0034 |
| Chat, larger model | Sonnet 5.5 | $0.080 | $0.080 |
| Plan generation | Sonnet 5.5 | $0.10 | $0.10 |
| Meal plan | Haiku 5.5 | $0.006 | $0.006 |
| Food photo / label | Haiku 5.5 | $0.004 | $0.004 |
| Food explanation | Haiku 5.5 | $0.0025 | $0.0025 |
| Weekly report | Haiku 5.5 | $0.0015 | $0.0015 |
| Bible helper question | Haiku 5.5 | ≤ $0.002 | not held (checked, then settled) |

Routine requests use Haiku; the router (`src/lib/coach/routing.ts`) sends a chat to Sonnet only for plan generation and
complex questions, within the member's larger-model share and only while the budgets have room.

## Projections per Pro member-month

| Member | Expected AI cost | Share of the lowest net ($8.62) | Margin on the lowest net after AI, $1.00 other costs and 2% refunds |
|---|---|---|---|
| Light (≈20 fast chats) | $0.07–0.24 | 1–3% | $7.13–7.30 |
| Typical (≈60 fast chats, 3 larger-model) | $0.37–0.70 | 4–8% | $6.67–7.00 |
| Heavy (all 150 requests, 10 larger-model) | about $1.28 at expected sizes | 15% | $6.09 |
| Most a member can be charged in AI before being stopped | $1.40 budget, plus at most the overshoot of the requests already running (≤ $0.04 each on Haiku; ≤ about $0.58 each on Sonnet) | ≤ about 26% in the rare worst case (about $2.21) | ≥ about $5.15 |
| Correction, 3 December 2026 | The row above first said Sonnet "stops being used at 75% of the budget". It does not: see the switch rule above. With Phase 4's request ceilings the rare worst case is about $2.32 (`docs/phase-4/COST-ESTIMATES.md`) | about 27% | about $5.06 |

Before this change the worst case (every request at the output cap) was about $22 a member-month, more than the price.
It is now bounded by the money budget.

Higher-net channels have more headroom: on web monthly ($23.79 net) a heavy member leaves about $21.01.

Free members: **no billable AI at all** since the 2026-11-13 overhaul (the Bible study helper moved to Pro; Bible
reading, prayer, journeys and the 40-day challenge stay free). `tests/integration/ai-access.test.ts` calls every AI entry
point as a Free member and checks that the provider receives nothing and nothing is reserved. Pro members' Bible
questions go through the same pipeline and count against their monthly allowance (`docs/pro/AI_COACH_OVERHAUL.md`).

## Measuring actual cost (migration 081)

The per-member budget ($1.40) is a **ceiling the server enforces, not an average expense**. Actual cost is measured per
request and reported separately:

* Every request records its model and tier, all input tokens with the cache-read and cache-write share, output tokens, its
  real cost, what the same tokens would have cost with no caching (so the cache saving is measured), why the tier was
  chosen (`route_reason`: quick, complex, plan, smart_budget_used, feature) and why it was lowered (`downgrade_reason`).
* **Admin → AI costs** (`/admin/ai-costs`) and `scripts/ops/ai-cost-report.ts` show, for this month, the last 7 or 30 days or
  today: spend, requests, average cost per request, the Haiku/Sonnet split by requests and by cost, cache savings and hit
  rate, cost by model, feature, routing reason and day, the daily and monthly budget figures, and what members actually
  cost (average, median, 90th percentile and highest member among members who used AI, and spend divided by current Pro
  members). Aggregates only: the database function (`admin_ai_cost_report`) returns no member ids and is refused to
  members and anonymous callers.
* Requests recorded before migration 081 have no cache split and no routing reason; the report says so.

## Setting the global budget

The $100 default suits internal testing and a small beta. Set the daily budget with it: by default it is twice the average
day, so a single bad day (a bug, a burst, abuse) can use at most about 7% of the month. For a paid launch, a reasonable
starting point is:

    global budget ≈ Pro members × $0.70 (typical cold-cache) × 1.5

For example 1,000 Pro members: about **$1,050 a month** (Free members cost nothing). The hard ceiling is Pro members ×
$1.40 ($1,400 for 1,000). The alerts at 50/75/90% say when it needs raising. Also set a workspace spend limit in the
Anthropic Console as an independent backstop.

## Not verified

* No live model call: real output lengths, cache hit rates and costs are modelled. Run the evaluation harness with a real
  key and a low Console spend limit, then compare `ai_usage_events.cost_micros` with the Anthropic usage page.
* The alert webhook is tested against a stub, not a real Slack channel.
* Store commission (15% vs 30%) depends on Small Business Program enrolment and on how long each subscriber has paid; the table shows both.
* Provider fees were checked against published pages on 2026-11-13; none of the store or Stripe accounts was inspected.

## Tests

* `tests/unit/ai-spend-controls.test.ts`: the daily budget default and overrides, daily alert text, the per-round output
  budget, uncached-equivalent cost, the cost report summary.
* `tests/integration/ai-daily-budget.test.ts` (local Supabase): the daily limit with running requests counted, other days
  not counted, the database default, finalize and release settling the day, alerts once per day at 80/100%, the downgrade
  and the plan refusal at 90%, simultaneous requests can't overshoot, members locked out, and the cost report (refused to
  members and anonymous callers, aggregates without member ids, measured cache saving).
* `tests/integration/coach-scenarios.test.ts` 16–18: cache split, uncached cost and route reason recorded on a real coach
  turn; the daily limit refusing before the provider is called; the per-round ceiling shrinking the final round.

* `tests/unit/ai-economics.test.ts`: prices, rounding, unknown models priced high, channel nets, budget derivation, the Pro
  allowance fitting the budget, thresholds.
* `tests/unit/ai-budget.test.ts`: env overrides, alert text, webhook delivery, alerts never break a request.
* `tests/integration/ai-budget.test.ts` (local Supabase): member cap with running requests counted, real cost replacing the
  hold exactly once, release, global cap and raising it, alerts once per threshold per month, downgrade to the fast model,
  per-member and app-wide concurrency, crash recovery, the Bible helper counted against the same budget, members locked out.
