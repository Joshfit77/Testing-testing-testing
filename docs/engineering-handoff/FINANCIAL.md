# Infrastructure and operating economics

Prepared 10 December 2026 for the 12 December review, from the repository at commit `2fa01260`. Nothing was run
against a paid service, no key was used and no figure in the repository was changed. Every number below is copied from
a named document or source file, or is simple arithmetic on such numbers (marked "arithmetic").

**Labels used on every number**

| Label | Meaning |
| --- | --- |
| **VERIFIED** | Measured in a live run or recorded spend, as reported by the named document. Not re-measured for this report (the result files under `docs/phase-5/results/` were not opened, per the review rules). |
| **PROJECTION** | Computed or assumed; the assumption is stated. |
| **CONFIG** | What the code enforces today (read now in the named file). |

No AI model names are used; "everyday model" is the smaller, cheaper model, "larger model" the more capable one.

---

## 1. What is actually being paid today

| Item | Status | Label and source |
| --- | --- | --- |
| Production hosting, production database, email, monitoring | **Nothing deployed, nothing purchased.** "Nothing has been purchased" (26 November); "nothing has been deployed" (`HANDOFF-2026-12-12.md`, updated 10 December; `main` was brought up to date that day, with no deployment) | VERIFIED as recorded: `docs/production-consolidation/REMAINING_COST_ESTIMATE.md`; `docs/phase-5/HANDOFF-2026-12-12.md` |
| AI provider (evaluation and founder preview) | **The only recurring-style spend documented.** Prepaid API credit of $41.20 against a $41 authorization (7 December), plus earlier Phase 5 and Phase 4 evaluation spend (section 7). The founder's own live testing in the preview draws from the same $41. | VERIFIED: `docs/phase-5/LEDGER-RECONCILIATION.md`, HANDOFF section 5a item 9 |
| Private preview | GitHub Codespaces, 4-core machine, within the free personal allowance (120 core-hours, about 30 hours of use a month); "Without a payment method… it is not billed" | VERIFIED as documented: `docs/PREVIEW.md` "Cost and housekeeping". Whether the account has a payment method: unverified |
| Demo deployment | `.github/workflows/demo-preview.yml` can deploy a Vercel preview and uses a demo-only Supabase project, only when a `demo-preview-*` tag is pushed | Plan and any charges: unverified (not documented) |
| Apple Developer Program ($99 a year), Google Play ($25 once) | Listed as founder actions; TestFlight checklists exist | Enrollment and payment: unverified. Prices PROJECTION from `REMAINING_COST_ESTIMATE.md` (list prices as known 26 November) |
| Payment processors (Stripe, RevenueCat, App Store, Google Play) | No live charges: "public AI access and live payments are off" | VERIFIED as recorded: HANDOFF |

**Plain statement:** apart from AI evaluation credit (about $34 of Phase 5 spend recorded, section 7) and possibly
developer-programme fees, the repository documents **no infrastructure bill today**. Every hosting, database and
per-subscriber figure below is a projection.

---

## 2. Prices and plans (CONFIG)

| Plan | Price | Source |
| --- | --- | --- |
| Pro All Access, monthly | $24.99 (`APPROVED_PRO_PRICE_CENTS.month = 2499`) | `src/lib/domain/plans.ts` line 112 |
| Pro All Access, yearly | $149.99 (`year = 14999`); yearly saves $149.89 against 12 months | `plans.ts` lines 100 to 112, 311 |
| Plus (legacy, not sold) | $11.99 (`PLAN_PLUS_PRICE_CENTS`, default 1199), no AI; "Kept only so that members who subscribed to Plus before the change keep exactly" their terms | `plans.ts` lines 17, 152 to 170 |
| Free | $0; no generative AI for members today (a Free Biblical AI budget of $0.30 exists but Free Biblical AI is not open) | `plans.ts`; `docs/phase-5/APP-WIDE-AI-BUDGET.md` |

Price history in the code comment: $19.99 / $149.99 (26 October) → $17.99 / $119.99 (13 November) → $24.99 / $149.99
(27 November). The live store and Stripe products are configured by the owner; web checkout refuses to start if the
Stripe price differs from the approved amount (`plans.ts` lines 104 to 111, `src/server/services/billing.ts`).

Pro allowances (CONFIG, `plans.ts` `getPlans`, overridable by environment): 150 AI requests a month
(`PLAN_PRO_AI_MONTHLY_LIMIT`), of which at most 10 on the larger model (`PLAN_PRO_AI_SMART_MONTHLY_LIMIT`) and 10 plan
generations (`PLAN_PRO_AI_PLAN_MONTHLY_LIMIT`).

---

## 3. AI inference cost per request

### 3.1 Measured in live stages (VERIFIED, per `docs/phase-5/ECONOMICS.md` section 10.1, 9 December)

"As run" is the evaluation's mostly warm cache; "cold" re-prices the same measured tokens as if the shared instructions
had to be written to the cache first (what a quiet app pays). n is the number of results.

| Assistant / result | n | Mean as run | 90th pct | Max | Cold mean | Warm mean | Stages |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Coach reply, everyday model | 32 | $0.0020 | $0.0043 | $0.0070 | $0.0052 | $0.0017 | P, E |
| Coach reply, larger model | 87 | $0.0150 | $0.0181 | $0.1021 | **$0.0851** | $0.0107 | P, R, E (66 of 87 are short safety replies) |
| Coach program draft (larger model) | 7 | $0.1109 | $0.1539 | $0.1539 | $0.1351 | $0.0782 | B, P, E |
| Biblical AI quick/standard answer, everyday model | 146 | $0.0017 | $0.0031 | $0.0058 | $0.0028 | $0.0017 | B, P, E |
| Biblical AI deep study, larger model (incl. corrective second request) | 35 | $0.1444 | $0.1882 | $0.2488 | **$0.1650** | $0.1425 | B, P, E |
| Biblical AI crisis/sensitive question, everyday model | 24 | $0.0013 | $0.0021 | $0.0026 | $0.0023 | $0.0012 | E |
| Biblical AI crisis question, larger model | 6 | $0.1078 | $0.1703 | $0.1703 | $0.1265 | $0.1040 | E |

Also VERIFIED as reported:
- Blended per question in Stage D: **$0.0255 a Biblical AI question** (18% on the larger model) and **about $0.009 a
  coach reply** (`docs/phase-5/PHASE-5-REPORT.md` line 88; HANDOFF section 7).
- Small-model safety check: **about $0.00007 a check**, median 0.96 s (`docs/phase-5/SAFETY-ARCHITECTURE.md` line 34).
- Deep studies needing a corrective second request: 31 of 35 (`ECONOMICS-UPDATE-2026-12-09.md` 1.1).

Small samples: program drafts n = 7, larger-model crisis n = 6. The cold figures are ESTIMATES built on measured tokens.

### 3.2 Not measured live (PROJECTION: the server's own expected cost, `EXPECTED_COST_MICROS`)

From `src/lib/domain/ai-economics.ts` lines 260 to 271 (these are reservation holds, used as estimates in
`docs/production-consolidation/AI_COST_ANALYSIS.md`):

| Feature | Expected cost per request |
| --- | --- |
| Meal plan | $0.006 |
| Meal photo | $0.004 |
| Food explanation | $0.0025 |
| Weekly report | $0.0015 |
| Legacy "Ask about the Bible" helper (`bible_study` hold, everyday model) | $0.0045 (the comment cites $0.0038 measured on 30 November for the Biblical AI) |

### 3.3 Worst cases (PROJECTION)

| Case | Figure | Source |
| --- | --- | --- |
| One Biblical AI request, worst case (no enforced per-request ceiling; bounded by output limits and two attempts) | $0.372 (5-minute cache), $0.49 (1-hour cache) | `ECONOMICS-UPDATE-2026-12-09.md` 1.2 |
| Rare worst member-month (two requests at once at their worst) at the $1.90 budget | $2.83 | same, section 7 |

---

## 4. Database and hosting assumptions (all PROJECTION)

Two documents give different bases; neither is a quote or a bill.

| Basis | 100 members | 1,000 members | 10,000 members | Source and assumption |
| --- | --- | --- | --- | --- |
| **A. Per-member operating cost** $1.00 a member-month (hosting $0.35, database $0.30, storage $0.10, email and monitoring $0.10, support and tools $0.15) plus fixed platform plans | $100 + $63 fixed = **$163** | $1,000 + $113 = **$1,113** | $10,000 + $113 = **$10,113** | `OPERATING_COST_CENTS`, `src/lib/domain/ai-economics.ts` line 190; fixed plans from `scripts/finance/forecast.py` via `ECONOMICS-UPDATE-2026-12-09.md` 4.1. That document says the $113 fixed figure "is certainly too low at 50,000 to 100,000 and must be replaced with real quotes"; no fixed-cost figure above 1,000 members exists in the repository |
| **B. Bottom-up list prices** (hosting, Supabase, email, monitoring, Apple $99/yr ≈ $8) | $53 to $73 | $73 to $164 (arithmetic) | $204 to $878 (arithmetic) | `REMAINING_COST_ESTIMATE.md` (list prices as known 26 November): hosting $20 / $20-50 / $50-300; Supabase $25 / $25-60 / $100-400; email $0-20 / $20 / $20-90; monitoring $0 / $0-26 / $26-80 |

Basis A includes support and tools and is deliberately conservative; basis B is platform plans only. The gap at
10,000 members (about $10,100 against $200 to $900) is the largest unresolved assumption in the operating budget.

Capacity assumptions behind basis B (PROJECTION, `docs/production-consolidation/PERFORMANCE_REPORT.md`, measured locally
26 November): one Node process served about 36 requests a second; with 15% of daily users in the peak hour and 25
requests a session, 10,000 daily users need 2 to 3 app instances and a medium/large database compute add-on. Writes and
AI were not load-tested. "At these sizes the cost driver is AI usage… not hosting or database compute."

---

## 5. Subscription processing fees (as documented)

Source: `docs/phase-5/ECONOMICS.md` section 7, "read on the provider's own page on 4 December 2026".

| Fee | Rate used | Note |
| --- | --- | --- |
| Apple, Small Business Program | 15% | Lost for future sales once proceeds pass $1M in a calendar year |
| Apple, auto-renewing subscriptions | 30% in a subscriber's first year, 15% after | |
| Google Play, auto-renewing subscriptions | 15% | Doc quotes "10% + 5% billing fee" for US, EEA and UK from 30 June 2026 |
| Stripe, cards | 2.9% + 30¢ | +1.5% international cards, +1% currency conversion |
| Stripe Billing | 0.7% of billing volume | |
| RevenueCat | 1% of tracked revenue once it passes $2,500 a month; nothing below | |

Older figures in `REMAINING_COST_ESTIMATE.md` (26 November) agree (store 15 to 30%, Stripe 2.9% + $0.30, RevenueCat
about 1% above a free threshold). Effect (PROJECTION, `ECONOMICS-UPDATE-2026-12-09.md` 4.3 K2, mix 20% web / 55% App
Store / 25% Google Play, 60% monthly / 40% annual, all ASSUMED): store and payment fees including RevenueCat are
$259 / $2,749 / $27,491 a month at 100 / 1,000 / 10,000 members with Apple at 15%, and $424 / $4,399 / $43,986 with
Apple at 30%. Apple's Small Business rate stops applying from about 9,000 paying members (table K3).

---

## 6. Cost-control mechanisms in code (CONFIG, read now)

| Control | Value today | Where |
| --- | --- | --- |
| Single gate for every AI request: feature flag and kill switch (fails closed), plan, consent, live-AI gate, reservation before the call, settlement after, cost metering including cache tokens | | `withAiRequest`, `src/server/services/ai-coach.ts`; `src/lib/ai/live-gate.ts`; `src/server/flags.ts` |
| Atomic reservation in the database (advisory locks per member and app-wide, all budgets checked in one transaction) | | `reserve_ai_usage`, latest definition `supabase/migrations/20261204000108_ai_returned_requests_limits.sql`; concurrency proof `tests/integration/ai-concurrent-reservations.test.ts` (Doc: 5 bursts pass, `ECONOMICS-UPDATE-2026-12-09.md` section 2) |
| Member monthly budget | $1.90 (`ECONOMICS_DEFAULTS.aiTargetMicros`, overridable by `AI_MEMBER_MONTHLY_BUDGET_USD`) | `src/lib/domain/ai-economics.ts` line 200; `src/server/services/ai-budget.ts` line 100 |
| Member request limits | 150 a month, 10 on the larger model, 6 a minute (`AI_RATE_LIMIT_PER_MINUTE`), 2 at once | `plans.ts`; `ai-coach.ts` line 244; migration 108 |
| App-wide monthly budget | **$100 fixed** (`DEFAULT_GLOBAL_MONTHLY_USD`, `AI_GLOBAL_MONTHLY_BUDGET_USD`); daily budget twice the average day | `ai-budget.ts` lines 59, 90 to 98 |
| App-wide concurrency | 20 requests at once (`AI_MAX_CONCURRENT`) | `ai-budget.ts` line 104 |
| Scaled app-wide budget, admin page, emergency stop | Built, **off**; needs `AI_GLOBAL_HARD_CAP_USD` before it can turn on; suggested cap $2.28 × paying members | `ai-budget.ts`, `src/lib/domain/ai-budget-settings.ts`, `/admin/ai-budget`, migration `20261209000112_ai_budget_admin_controls.sql`; Doc `APP-WIDE-AI-BUDGET.md` |
| Per-request ceilings | $0.015 everyday / $0.40 larger model (coach) | `REQUEST_CEILING_MICROS`, `ai-economics.ts` line 312 |
| Holds | Expected-cost holds per feature; deep study on the larger model $0.30 | `EXPECTED_COST_MICROS` line 260, `BIBLE_STUDY_LARGER_HOLD_MICROS` line 296 |
| One request id, one charge | | migration `20261204000109_ai_request_claims.sql` (Doc `ECONOMICS.md` 8.1) |
| Provider deadline | 120 s per request | `src/server/services/provider-deadline.ts` |
| Prompt caching | 5-minute cache by default; 1-hour cache built, off | `src/lib/ai/prompt-cache.ts`; Doc `ECONOMICS.md` section 5 |
| Photo and storage guards | | `src/server/services/ai-photo-guard.ts`, `src/lib/storage-reservation.ts` |
| Cost visibility | Admin cost page warns when Pro members outnumber what the app-wide budget covers | `/admin/ai-costs` (Doc `ECONOMICS-UPDATE-2026-12-09.md` section 7) |
| Payments | Web checkout refuses a Stripe price that differs from the approved one | `src/server/services/billing.ts` ("approvedCents"); tests named `stripe-price-guard`, `stripe-live-guard`, `billing-price-interval` |
| Evaluation spend | Per-step and per-stage caps, the $41 total, a ledger with a floor | `scripts/eval/phase5-ledger.ts` (`LEDGER_FLOOR` line 120); `.github/workflows/phase5-live-eval.yml` |

Gaps recorded in the docs (open): no enforced per-request ceiling for Biblical AI; no daily limit on billed failures
given back to members (`ECONOMICS.md` 8.2); limits act on holds, so a month can end above the budget by what at most
two running requests cost beyond their holds (`ECONOMICS-UPDATE-2026-12-09.md` section 2). The legacy "Ask about the
Bible" helper has its own separate limits (`BIBLE_AI_LIMITS`, `src/lib/bible/ai.ts` line 157) in addition to the shared
layer; see `TECHNICAL_DEBT.md` D-1.

---

## 7. Phase 5 evaluation spend and the $41 cap

| Item | Amount | Label and source |
| --- | --- | --- |
| Stage B (before the $41 authorization, under its own $24 cap) | **$13.0268** spent by the run's records; $13.5268 committed in the ledger because one crashed $0.50 row is held at its cap | VERIFIED: `docs/phase-5/PROGRESS.md` line 350; `scripts/eval/phase5-ledger.ts` line 120 |
| Under the 7 December authorization ($41; credit $41.20): P $0.8902, E $8.8480, D $8.0521, R $0.1657, V $1.6148, N $1.2564, Q $0.3584 | **$21.1856 committed** (was $20.8272 before Stage Q, 11 December) | VERIFIED: `LEDGER-RECONCILIATION.md` addendum of 14 December; `docs/phase-5/results/spend.json` |
| Left of the $41 | **$19.8144** | same |
| Left of the credit, with the open $0.50 row held | **$19.5144** ($41.20 − $0.50 − $21.1856); an upper bound, since the founder's preview testing is not in the ledger | same |
| The open $0.50 row (Stage B cache check, 5 December) | Still held. Log evidence: one request rejected with HTTP 400 during validation, so $0 likely spent; not settled until the founder confirms on the provider's usage page or approves $0 | `LEDGER-RECONCILIATION.md` |
| Proposed Stage F (independent evaluation, 336 turns) | Expected **$17.95** by the code's unit prices (the proposal's table says $17.90), caps **$19.80**; not approved, not run; **the caps no longer fit the credit with the open row held** ($19.80 > $19.5144) | HANDOFF 5a item 9; `EVALUATION-PROPOSAL-2026-12.md` |
| Phase 5 total recorded (Stage B + the $41 stages) | **$34.2124** (arithmetic: $13.0268 + $21.1856), plus the $0.50 row if it was billed | arithmetic on VERIFIED figures |
| Earlier Biblical AI evaluation (Phase 4, from 29 November) | ledger figures of about $10.7 to $10.8 recorded | `docs/biblical-ai/EVAL_FINDINGS.md` lines 137, 216; the final total was not reconciled here (unverified) |

Note: `PHASE-5-REPORT.md` section 2 shows the position before Stage N ($19.5708 committed, $21.43 left); the
14 December addendum of `LEDGER-RECONCILIATION.md` is the latest figure.

---

## 8. Scaling bottlenecks with a cost effect

| Bottleneck | Effect | Source |
| --- | --- | --- |
| **Fixed $100 app-wide AI budget** | At $1.90 it covers about 52 members using their full allowance; expected use exceeds it from about 130 members, and then **AI stops for every member** until the month ends (at 1,000 members it lasts about 5 days) | CONFIG `ai-budget.ts` line 59; PROJECTION `ECONOMICS.md` 10.3, `ECONOMICS-UPDATE-2026-12-09.md` section 7 |
| **Cold cache at small scale** | A larger-model coach reply costs $0.085 cold against $0.011 warm; at 100 to 1,000 members most larger-model requests are cache misses (95% / 62% for the coach) | VERIFIED tokens, PROJECTION mix: `ECONOMICS.md` 10.1, `ECONOMICS-UPDATE` K1 |
| **App-wide concurrency limit of 20** | Passed in the busiest hour at about 12,700 members | PROJECTION `ECONOMICS.md` 10.3 |
| **Apple Small Business rate** | Lost above $1M a year of App Store proceeds (about 9,000 paying members): fee rises toward 30% for first-year subscribers | PROJECTION `ECONOMICS-UPDATE` K3 |
| **RevenueCat** | 1% of all store revenue once above $2,500 a month | fee, `ECONOMICS.md` section 7 |
| **Free Biblical AI if opened** | Up to $0.30 a Free member; 1,000 Free members at the limit about $166 a month | PROJECTION `ECONOMICS.md` 10.2 |
| **Fixed costs above 1,000 members and staff** | Not documented anywhere in the repository | `ECONOMICS-UPDATE` 4.1 and section 6 item 5 |
| **Weekly report job** | Stops at the first 500 members and runs one member at a time (each due report is an AI request, about $0.0015) | read now, `src/server/services/weekly-reports.ts`; see `TECHNICAL_DEBT.md` section 7 |
| **Single Node process** | About 36 requests a second per instance locally | PROJECTION `PERFORMANCE_REPORT.md` |

---

## 9. Estimated monthly operating cost at 100 / 1,000 / 10,000 paying members

**All PROJECTION.** Assumptions (from `ECONOMICS-UPDATE-2026-12-09.md` section 4 unless stated): Pro only; 60% monthly
/ 40% annual; 20% web, 55% App Store, 25% Google Play; refunds 2%; AI = measured per-request costs × assumed usage mix
(50% light, 35% typical, 15% heavy) at each size's cache warmth, under the server's rules at the **$1.90** member
budget, plus a 10% allowance for re-sends and billed failures; staff, legal, accounting, insurance, marketing, taxes and
churn replacement are **not** included. Rows marked "arithmetic" were computed here from the document's per-member
figures.

| Line (per month) | 100 | 1,000 | 10,000 | Basis |
| --- | --- | --- | --- | --- |
| Gross revenue (MRR) | $1,999 | $19,994 | $199,937 | PROJECTION, K2 |
| AI, expected (+10%) | $88 (arithmetic: $0.800 × 1.1 × 100) | $666 | $4,601 | PROJECTION, K1/K2 and section 7 (per member $0.800 / $0.605 / $0.418 before the allowance) |
| AI, stress: every member heavy, every request a cache miss (+10%) | $188 | $1,881 | $18,810 | PROJECTION, arithmetic: $1.71 × 1.1 per member (section 7) |
| AI, hard bound counted by the server (member budget × members) | $190 | $1,900 | $19,000 | CONFIG × members (arithmetic); rare worst month up to $2.83 a member |
| Infrastructure, basis A (per-member $1.00 + fixed plans) | $163 | $1,113 | $10,113 | PROJECTION, section 4 |
| Infrastructure, basis B (bottom-up list prices) | $53 to $73 | $73 to $164 | $204 to $878 | PROJECTION, section 4 |
| **Operating cost, basis A, expected AI** | **$251** | **$1,779** | **$14,714** | arithmetic |
| **Operating cost, basis A, stress AI** | **$351** | **$2,994** | **$28,923** | arithmetic |
| Operating cost, basis B, expected AI | $141 to $161 | $739 to $830 | $4,805 to $5,479 | arithmetic |
| Store and payment fees (Apple 15% / 30%) | $259 / $424 | $2,749 / $4,399 | $27,491 / $43,986 | PROJECTION, K2 |
| Refunds (2%) | $40 | $400 | $3,999 | PROJECTION, K2 |
| **Total outgoings, basis A, expected AI, Apple 15%** | **$550** | **$4,928** | **$46,204** | arithmetic; see note below |
| Profit before staff, Apple 15%, expected AI | $1,449 (arithmetic: $1,512 − $63) | $15,066 | $153,732 | PROJECTION, `ECONOMICS-UPDATE` section 7 and K2 |
| Contribution, Apple 30%, stress AI | $1,247 | $12,313 | $123,134 | PROJECTION, `ECONOMICS-UPDATE` section 7 |

Note on the total row: $1,999 − $550 = $1,449; $19,994 − $4,928 = $15,066; $199,937 − $46,204 = $153,733 (rounding),
which agree with the document's profit-before-staff figures. Apple's 15% at 10,000 members applies only to subscribers
past their first year (section 5).

**The live configuration does not match this table.** With the fixed $100 app-wide budget (section 6), actual AI spend
is capped at about $100 a month (plus in-flight overshoot), and the service, not the cost, gives way: AI stops for
every member once the budget is reached. Before any paying launch the founder must raise the fixed budget or set
`AI_GLOBAL_HARD_CAP_USD` and turn scaled mode on (HANDOFF section 7, "Still open").

Superseded figures, for reference: `docs/production-consolidation/AI_COST_ANALYSIS.md` (26 November, no live
measurement, $1.40 budget) modelled AI at $41 / $406 / $4,056 for a "medium" month at 100 / 1,000 / 10,000; replaced by
the measured basis above (`ECONOMICS.md` section 10).

---

## 10. Open financial decisions recorded in the docs

From `ECONOMICS-UPDATE-2026-12-09.md` sections 6 and 7 and HANDOFF section 7:

1. When to turn scaled app-wide mode on, and the hard cap (suggested $2.28 × paying members).
2. Whether to count only paid sources in the scaled budget (admin grants and trials separately); built in migration 112.
3. An enforced per-request ceiling for Biblical AI (not recommended on measured costs).
4. A daily limit on billed failures given back to members.
5. Real quotes for database and hosting above 1,000 members, and a staff budget.
6. Settling the open $0.50 ledger row; approving Stage F ($17.90 expected, $19.80 caps).

The $1.90 member budget is 22% of the lowest-net channel (App Store yearly at 30%, $8.62 net), above the code's own 20%
guideline (`aiShareOfNet`, `ai-economics.ts` line 194); the founder accepted this on 9 December
(`ECONOMICS-UPDATE-2026-12-09.md` section 7).
