# Economics update, 9 December 2026: deep-study hold, concurrent reservations, a scalable app-wide budget, projections

No request was made to any AI provider, nothing was spent, and no key was set. No price, member budget, app-wide budget,
allowance, evaluation cap or ledger entry was changed. One server estimate changed: what is **held** while a Biblical AI
request runs on the larger model (section 1). Labels as in `ECONOMICS.md`: **MEASURED** (observed in a live run),
**ESTIMATE** (computed, with what it rests on), **ASSUMED** (a stated assumption, not observed).

## 1. The deep-study hold: $0.090 became $0.30

### 1.1 What the measurements say (checked again from the result files)

`ECONOMICS.md` section 10.1 quotes the deep study on the larger model at mean $0.1444, p90 $0.1882, max $0.2488, cold
mean $0.165 (n = 35). These were recomputed for this update from the development result files in
`docs/phase-5/results/` (Stage B `biblical-answers-development-pilot-762894c5.json`, Stage P
`…-stage-p-f9304580.json`, Stage E `…-stage-e-rm-27bb408b.json`; read only, no sealed, held-out or validation file
opened), once with a plain script over the files and once with the economics script's own loader (`live()`):

| Deep study, larger model (n = 35) | Quoted in ECONOMICS.md | Recomputed | Basis |
|---|---|---|---|
| Mean, as run | $0.1444 | $0.1444 | MEASURED |
| Median, as run | $0.1483 | $0.1483 | MEASURED |
| 90th percentile, as run | $0.1882 | $0.1882 | MEASURED |
| Maximum, as run | $0.2488 | $0.2488 (item K-138, Stage B, two requests) | MEASURED |
| Mean, cache cold | $0.1650 | $0.1650 | ESTIMATE: measured tokens, first request priced as writing the shared instructions |
| 90th percentile, cache cold | not quoted | $0.1995 | ESTIMATE, as above |
| Maximum, cache cold | not quoted | $0.2713 | ESTIMATE, as above |
| Maximum, cache cold, 1-hour cache setting on | not quoted | about $0.285 (+9,369 prefix tokens × $1.50 per million) | ESTIMATE |
| Studies that needed a second (corrective) request | 31 of 35 | 31 of 35 | MEASURED |

`STAGE-D-RESULTS.md` and `STAGE-E-RESULTS.md` give no per-request cost for deep studies (Stage E gives their waiting
time, 21.4 to 29.7 s median); the cost figures come from `ECONOMICS.md` section 10 and the result files above.

### 1.2 The change

| | Before | After |
|---|---|---|
| Hold for a Biblical AI request on the larger model (`expectedCostMicros("bible_study", "smart")`) | $0.090 (everyday figure × 20) | **$0.30** (`BIBLE_STUDY_LARGER_HOLD_MICROS`) |
| Hold on the everyday model | $0.0045 | $0.0045 (unchanged) |
| Per-request ceiling, coach chat (everyday / larger) | $0.015 / $0.40 | unchanged |
| Per-request ceiling, Biblical AI | none (bounded by output limits and two attempts; worst case $0.372, ESTIMATE) | unchanged: none; the hold stays below the worst case |
| Member monthly budget, app-wide monthly and daily budgets, allowances, evaluation caps ($41), ledger | | unchanged |

**Why $0.30.** The largest measured deep study ($0.2488 as run, $0.2713 cold) needed both a corrective second request
and, re-priced, a cold cache; that one case is the documented allowance for one corrective retry and a cold cache. With
the 1-hour cache setting (off by default) its cold write would add about $0.014 ($0.285). $0.30 is the next round
figure above both: hold ≥ measured maximum under either cache setting, about 1.8× the cold mean, about 1.6× the
measured p90. The real cost replaces the hold when the request ends, so most studies hand money back.

**Why not a per-request ceiling.** Biblical AI has none (S-3). A request is bounded by its output limits and two
attempts plus the everyday-model fallback: $0.372 at worst with the 5-minute cache (ESTIMATE, regenerated today),
$0.49 with the 1-hour cache. The new hold is below that bound, so the existing bound already sits above the hold with
room for the retry; nothing had to be raised, and no live limit was raised. Adding an enforced Biblical AI ceiling is
listed as an open decision (section 6).

**What the hold does.** It is not a spending limit. It is what the database counts against the member, the month and
the day while the request runs (`reserve_ai_usage`), and it is the figure the larger-model rule uses: a request runs on
the larger model only while *spending + its hold + a standard hold for every request left* fits the member's budget.
At $0.09 that rule granted deep studies the budget could not carry (finding E-3). The change makes reservations
stricter, never looser.

### 1.3 Effect on a member's month (ESTIMATE: measured costs, assumed usage, the server's rules)

From `scripts/eval/phase5-economics.ts` (cold cache unless stated):

| Profile, budget | Before (hold $0.09) | After (hold $0.30) |
|---|---|---|
| Heavy Biblical AI only, $1.40 | 150 served, 5 on the larger model, $1.40 | 150 served, 4 on the larger model, $1.24 |
| **Heavy Biblical AI only, $1.90** | **104 served**, 239 refused by the budget, $1.90 | **150 served**, 7 on the larger model, $1.71 |
| Typical member, $1.40 | 104 served, 7 on the larger model, $1.24 | 104 served, 6 on the larger model, $1.08 |
| Heavy member of both assistants, $1.40 | 133 served | 133 served (unchanged) |
| Heavy Fitness only, $1.40 | 113 served | 113 served (unchanged) |

Finding E-3 is resolved: the $1.90 recommendation (ECONOMICS.md section 9 item 1) now holds for the Biblical
AI-heavy member too. The cost of the fix: near the end of a tight month, one deep study in a few runs on the everyday
model instead of the larger one, and the member is told why (`deepStudyDowngradeNote`). Finding E-1 (the heavy member of
both assistants refused before 150 at $1.40 with a cold cache) is not changed by this.

Subscriber scenarios (ECONOMICS.md section 10.3) move only where the cache is cold: expected AI at 100 members $77 → $72,
at 500 $332 → $305; from 1,000 up the change is under $1 a month.

### 1.4 Everything that uses the figure, checked

- `src/server/services/ai-coach.ts` `reserveUsage` (via `withAiRequest`, used by Biblical AI questions): passes it as
  `p_estimate_micros`. This is the intended change.
- `ai-coach.ts` `withAiRequest` error path: a request cut off after it was sent, or with an unreadable answer, is
  recorded in the **app's** spend figures at what was billed plus the expected cost. For a cut-off deep study that is now
  billed + $0.30 (was + $0.09): a more conservative figure in the app's own accounting, never charged to the member.
- `src/server/services/biblical-ai.ts` `freeQuestionsLeft`: uses the everyday hold only (unchanged).
- `label-photo.ts`, `food-photo.ts`: their own kinds, unchanged.
- `scripts/eval/phase5-economics.ts`: `HOLD.bible_deep` and the worst-case rows now read `expectedCostMicros("bible_study",
  "smart")` instead of `bible_study × 20`.
- `scripts/ai-eval/cost-model.ts`: chat and draft holds only, unchanged.
- Crisis questions the route sends to the larger model at quick or standard depth (founder decision of 9 December) are
  held at $0.30 too. They cost less ($0.054 cold mean, $0.085 p90, MEASURED on the comparison set), so their hold is
  generous; near the end of a tight month such a question may be answered on the everyday model. The crisis guidance
  itself is deterministic and is shown either way.

Tests changed (each asserted the old figure, or a result computed from it, as a fact that is now wrong):
- `tests/unit/biblical-ai-limits-messages.test.ts`: `expectedCostMicros("bible_study", "smart")` 90,000 → 300,000; new
  test that the hold covers the measured maximum (also with the 1-hour write), fits the member's budget with a standard
  hold for every other request, stays below the worst case, and leaves the everyday hold within the Free budget.
- `tests/unit/phase5-economics.test.ts`: the modelled months above ([144, 10] → [150, 7]; typical [104, 7, 0] $1.2415 →
  [104, 6, 0] $1.084; Biblical-heavy [150, 5] → [150, 4]); the E-3 assertion "measured cost > 1.5 × hold" becomes
  "hold ≥ measured cold mean" and "the Biblical-heavy member reaches 150 at $1.90".
No safety assertion was weakened: every "ceiling ≥ hold", "worst case under its bound", budget and limit check is
unchanged.

The live evaluation workflow refuses a stage request pushed together with changes under `src/` or to
`scripts/eval/phase5-*.ts` (BUDGET-CALCULATOR.md). This change touches both, so it must be pushed and reviewed on its
own before the next stage request.

## 2. Concurrent requests cannot pass a limit

**How the database enforces it.** `reserve_ai_usage` (migration 108, as in 081) takes the member's transaction lock
(`pg_advisory_xact_lock('ai_usage:<member>')`), runs the member's checks (in flight, per minute, allowance, photos),
then takes the app-wide lock (`'ai_budget:global'`) and, under both, reads spending plus everything reserved for the
member, the month and the day, applies the larger-model rule, checks the three budgets and the app-wide in-flight
limit, inserts the hold and adds it to the month's and the day's reserved totals, all in one transaction. The locks are
always taken in the same order, so two requests cannot deadlock, and no two reservations can read the same "room left".

**What was missing.** The existing suites checked each limit one request at a time (`ai-budget.test.ts`) and the
app-wide daily limit with six requests at once (`ai-daily-budget.test.ts`). Nothing sent a burst against a member's
monthly budget, the app-wide monthly budget, the larger-model rule or the in-flight limits.

**Added: `tests/integration/ai-concurrent-reservations.test.ts`** (local test database; every request of a burst sent at
once with `Promise.all`; what the database holds is read back afterwards):

| Burst | Limit | Result |
|---|---|---|
| 40 requests from one member at $0.03, $0.30 of a $1.40 budget left | member monthly budget | exactly 10 granted, 30 refused `ai_budget_user`; spent + held = $1.40 exactly |
| 20 deep studies at the new $0.30 hold, member at $0.70 of $1.40, allowance of 12 | larger-model rule, allowance, budget | exactly 2 on the larger model, 9 moved to the everyday model, 9 refused `ai_quota`; total held $1.3306 ≤ $1.40, matching the rule applied one at a time |
| 48 requests (8 members × 6) at $0.025, $0.40 of a $1.00 app-wide month left | app-wide monthly budget | exactly 16 granted, 32 refused `ai_budget_global`; the month's reserved total equals the members' holds |
| 20 requests from one member, limit 2 in flight | member in-flight limit | exactly 2 started, 18 refused `ai_in_flight` |
| 8 members at once, room for 3 more app-wide | app-wide in-flight limit | exactly 3 started, 5 refused `ai_busy` |

All 5 pass; run three times together with `ai-budget.test.ts` and `ai-daily-budget.test.ts` (32 tests each time), and
once with `biblical-ai.test.ts`, `ai-policy-audit.test.ts`, `ai-budget-scaled.test.ts` and `ai-billed-failures.test.ts`
(55 tests), all passing.

**What this does not cover.** Limits are enforced on **holds**; the real cost replaces the hold afterwards and can be
higher. A member's month can therefore end above the budget by what their (at most two) running requests cost beyond
their holds: the rare worst month of ECONOMICS.md section 2.4 ($2.33 at $1.40, ESTIMATE). Raising the deep-study hold
narrows that gap for deep studies (the measured maximum is now below its hold). Billed failures given back to members
are bounded by the per-minute, photo and app-wide daily limits only (section 8.2 of ECONOMICS.md, a founder decision).

## 3. A scalable app-wide budget

### 3.1 What exists (built, off by default; ECONOMICS.md section 6.1)

With `AI_GLOBAL_BUDGET_MODE=scaled` and `AI_GLOBAL_HARD_CAP_USD` set, `resolveAiBudget` (`src/server/services/ai-budget.ts`)
works the app-wide monthly budget out from the members it must cover:

> budget = headroom × (member budget × members with AI in their plan + Free budget × other members who used AI this month),
> never below `AI_GLOBAL_MONTHLY_BUDGET_USD` (floor), never above `AI_GLOBAL_HARD_CAP_USD` (the founder's absolute ceiling).

Headroom defaults to 1.2 and cannot go below 1. The daily budget follows (twice the average day), the count is the
month's peak (cancellations do not shrink it), a missing hard cap or an unreadable count falls back to the fixed
budget, and a hard cap of 0 stops AI for everyone. The kill switches, the member limits, the per-request ceilings, the
in-flight limits and the alerts all stay in force. The live configuration is still the fixed $100 default; nothing here
changes it.

### 3.2 Design: paid members × allowance × an authorised utilisation factor, under an absolute ceiling

The requested design is the scaled mode with two refinements. Proposed formula:

> app-wide monthly budget = min( **C**, max( **F**, ⌈ **u** × A × P + A_free × N_free ⌉ ) )

| Symbol | Meaning | Today | Proposed |
|---|---|---|---|
| P | active **paid** memberships with AI | `count_ai_budget_members`: Pro entitlements in force (any source, including admin grants and trials) plus legacy AI terms | count only entitlements from a payment (`stripe`, `app_store`, `play_store`) or legacy AI terms; admin grants and testers counted separately, at most a fixed number the founder sets. Founder decision; needs a migration |
| A | per-member monthly allowance | $1.40 (`AI_MEMBER_MONTHLY_BUDGET_USD`) | unchanged |
| u | authorised utilisation factor | `AI_GLOBAL_BUDGET_HEADROOM`, 1.2, allowed 1 to 10 | the same setting; the founder authorises the value. Keep **u ≥ 1** (every member can use their whole allowance) unless the founder explicitly accepts that the app-wide budget may bind first |
| A_free, N_free | Free members' Biblical AI budget and the Free members who used AI this month | $0.30 each | unchanged; consider a fixed cap on N_free (known limit: many new free accounts raise the budget up to C) |
| F | floor | `AI_GLOBAL_MONTHLY_BUDGET_USD` ($100) | unchanged |
| C | founder-authorised absolute ceiling | `AI_GLOBAL_HARD_CAP_USD`, required | unchanged; review against revenue (below) |

**What u means in money** (ESTIMATE; expected = central usage mix with measured costs plus the 10% retry allowance of
section 4):

| Paying members | Every member at the allowance | u = 1.2 (today's default) | Expected spend + 10% | Expected as share of u = 1.2 | u = 0.8 | u = 0.6 |
|---|---|---|---|---|---|---|
| 100 | $140 | $168 | $79 | 47% | $112 | $84 |
| 1,000 | $1,400 | $1,680 | $665 | 40% | $1,120 | $840 |
| 10,000 | $14,000 | $16,800 | $4,601 | 27% | $11,200 | $8,400 |
| 100,000 | $140,000 | $168,000 | $45,626 | 27% | $112,000 | $84,000 |

A factor below 1 lowers the exposure but lets the app-wide budget stop the AI for **every** member in a month when
many members use more than usual (for example every member heavy with a cold cache: about 110% of the allowance with
the allowance above). Recommendation: keep u = 1.2 and let C bound the money; consider u < 1 only above about 5,000
members, where expected use is a steady quarter to a third of the allowance, and only with the daily budget and the
alerts watched.

**Choosing C.** C is the most the founder is willing to spend on AI in a month. A rule of thumb from the existing
guideline (AI at most 20% of the lowest channel's net, `ECONOMICS_DEFAULTS.aiShareOfNet`): at $1.40 a member the
allowance is 16% of the lowest channel's net ($8.62), and 1.2 × $1.40 = $1.68 is 19.5%, so C = $1.68 × paying members
stays within the guideline. C must be raised by hand as members grow (it is not derived), which is deliberate: it is the
one figure that bounds spending whatever the count says.

**Hard limits and kill switches preserved:** the AI kill switches (fail closed), C = 0 stops AI for everyone, the floor,
the daily budget, every member limit (150 requests, 10 on the larger model, $1.40, 2 at once, 6 a minute), the
per-request ceilings, the in-flight limits, and the alerts (50/75/90/100% of the month, 80/100% of the day).

**Code.** No code was changed for this section: the existing scaled mode already implements the formula with u =
headroom. The proposed refinement of P (paid sources only) changes who is counted and is a migration plus tests; it
waits for the founder's decision.

## 4. Financial projections, 100 to 100,000 paying members

Printed by `python3 -I scripts/finance/forecast.py --update-2026-12-09` (section K, added today; sections A to J are the
earlier forecast and are unchanged). Its AI inputs are in `scripts/finance/measured-ai-2026-12-09.json`, extracted from
`scripts/eval/phase5-economics.ts` with the new hold (`--extract`, commands in the script).

### 4.1 Inputs and their basis

| Input | Value | Basis and source |
|---|---|---|
| Prices | $24.99 a month, $149.99 a year (Pro), unchanged | approved prices (`APPROVED_PRO_PRICE_CENTS`) |
| Billing mix | 60% monthly, 40% annual | ASSUMED (ECONOMICS.md section 4) |
| Channels | 20% web, 55% App Store, 25% Google Play | ASSUMED (ECONOMICS.md section 4) |
| Apple | 15% (Small Business Program, or a subscriber past their first year) and 30% (standard, first year), shown as two scenarios | fee, provider's own page (ECONOMICS.md section 7) |
| Google Play | 15% on auto-renewing subscriptions | fee, provider's own page (section 7) |
| Stripe (web) | 2.9% + 30¢ a payment, plus Stripe Billing 0.7%; +1.5% international on 10% and +1% conversion on 5% of web payments | fees from section 7; the two shares are ASSUMPTIONS from `forecast.py` |
| RevenueCat | 1% of store revenue once it passes $2,500 a month, nothing below | fee, provider's own page (section 7) |
| Refunds | 2% of gross | ASSUMED |
| AI per member-month | four cases, table K1 below | MEASURED per-request costs × ASSUMED usage, under the server's rules (member budget $1.40) |
| Cache misses | the chance each size gives (traffic spread evenly, 5-minute cache); and an all-cold case | ESTIMATE (ECONOMICS.md section 5) |
| Retry and failure allowance | +10% of AI cost | ASSUMPTION: measured costs already include the corrective retries and re-asks observed; this covers SDK re-sends and billed failures given back, which were not measured |
| Variable infrastructure | $1.00 a member-month (hosting $0.35, database $0.30, storage $0.10, email and monitoring $0.10, support and tools $0.15) | ESTIMATE (`OPERATING_COST_CENTS`); not bills |
| Fixed platform plans | $63 a month (database plan $25, hosting plan $20 a seat, Apple developer $99 a year, domain/email $10), $78 from 500, $113 from 1,000 | ESTIMATE from `forecast.py` `hosting_fixed`. **Above 1,000 members no fixed-cost figure is documented in the repository; the table keeps $113, which is certainly too low at 50,000 to 100,000 and must be replaced with real quotes** (the $1.00 a member is assumed to carry growth) |
| Replacing churn | 8% monthly churn, 60% annual renewal, $40 acquisition cost | ASSUMPTIONS from `forecast.py` |
| Staff, legal, accounting, insurance, marketing beyond replacement, taxes, sales tax/VAT handling | **not included** | no staff or fixed operating budget is documented in the repository |

### 4.2 Headline (per month)

Contribution margin = revenue − store and payment fees − refunds − AI (with the 10% allowance) − variable
infrastructure. Profit before staff = contribution − the fixed platform plans above. Neither is business profit: staff
and the other costs in the last row of 4.1 are not in it.

| Paying members | Gross (MRR) | Contribution, Apple 15%, expected AI | Contribution, Apple 30%, expected AI | Contribution, Apple 30%, heavy and cold (stress) | Profit before staff, Apple 15%, expected | Profit before staff, Apple 30%, stress |
|---|---|---|---|---|---|---|
| 100 | $1,999 | $1,522 (76.1%) | $1,357 (67.9%) | $1,282 (64.1%) | $1,458 | $1,218 |
| 500 | $9,997 | $7,587 (75.9%) | $6,762 (67.6%) | $6,328 (63.3%) | $7,509 | $6,250 |
| 1,000 | $19,994 | $15,179 (75.9%) | $13,530 (67.7%) | $12,656 (63.3%) | $15,066 | $12,542 |
| 5,000 | $99,968 | $76,780 (76.8%) | $68,533 (68.6%) | $63,278 (63.3%) | $76,667 | $63,165 |
| 10,000 | $199,937 | $153,845 (76.9%)* | $137,350 (68.7%) | $126,556 (63.3%) | $153,732* | $126,443 |
| 50,000 | $999,683 | $769,419 (77.0%)* | $686,945 (68.7%) | $632,781 (63.3%) | $769,305* | $632,667 |
| 100,000 | $1,999,367 | $1,538,837 (77.0%)* | $1,373,889 (68.7%) | $1,265,561 (63.3%) | $1,538,724* | $1,265,448 |

\* From about 9,000 paying members App Store proceeds pass $1M a year (table K3), so the Small Business Program no
longer applies; 15% then applies only to subscribers past their first year. Read the 15% column at those sizes as a
mature subscriber base, the 30% column as a launch-year base. The heavy-and-cold case is a stress case, not a forecast:
every member heavy and every request a cache miss, so each member reaches the $1.40 budget.

After replacing churn at $40 a subscriber (ASSUMPTION), subtract about $2.45 a member-month: e.g. at 1,000 members
$12,613 (Apple 15%, expected) and $10,089 (Apple 30%, stress) are left for staff, marketing, tax and everything else.

### 4.3 Full script output

#### K1. AI cost per member-month (before the 10% allowance)

| Paying members | Expected | Typical | Heavy | Heavy, cache cold | Cache miss, larger model: coach / deep study |
|---|---|---|---|---|---|
| 100 | $0.717 | $1.009 | $1.399 | $1.400 | 95% / 98% |
| 500 | $0.610 | $0.844 | $1.260 | $1.400 | 78% / 88% |
| 1,000 | $0.605 | $0.911 | $1.175 | $1.400 | 62% / 78% |
| 5,000 | $0.444 | $0.705 | $0.821 | $1.400 | 9% / 28% |
| 10,000 | $0.418 | $0.669 | $0.768 | $1.400 | 1% / 8% |
| 50,000 | $0.415 | $0.662 | $0.763 | $1.400 | 0% / 0% |
| 100,000 | $0.415 | $0.662 | $0.763 | $1.400 | 0% / 0% |

Expected: central usage mix (50% light, 35% typical, 15% heavy; ASSUMED) at each size's cache warmth. Typical: every
member typical (104 requests). Heavy: every member heavy (256 wanted, at most 150 served). Heavy, cache cold: every
request a cache miss, so the $1.40 budget binds. Hard bounds: the $1.40 budget caps counted requests; the rare worst
month (two requests at once at their worst) is $2.33 (ESTIMATE). The typical member costs more than the expected mix
because half the mix is light users.

#### K2. Apple 15%

| AI case (+10%) | Line | 100 | 500 | 1,000 | 5,000 | 10,000 | 50,000 | 100,000 |
|---|---|---|---|---|---|---|---|---|
| | Gross revenue (MRR) | $1,999 | $9,997 | $19,994 | $99,968 | $199,937 | $999,683 | $1,999,367 |
| | Store and payment fees (incl. RevenueCat) | −$259 | −$1,375 | −$2,749 | −$13,746 | −$27,491 | −$137,457 | −$274,914 |
| | Refunds (2%) | −$40 | −$200 | −$400 | −$1,999 | −$3,999 | −$19,994 | −$39,987 |
| | Variable infrastructure | −$100 | −$500 | −$1,000 | −$5,000 | −$10,000 | −$50,000 | −$100,000 |
| | Fixed platform plans | −$63 | −$78 | −$113 | −$113 | −$113 | −$113 | −$113 |
| Expected | AI | −$79 | −$336 | −$666 | −$2,443 | −$4,601 | −$22,814 | −$45,628 |
| Expected | **Contribution** | $1,522 | $7,587 | $15,179 | $76,780 | $153,845 | $769,419 | $1,538,837 |
| Expected | **Profit before staff** | $1,458 | $7,509 | $15,066 | $76,667 | $153,732 | $769,305 | $1,538,724 |
| Heavy | AI | −$154 | −$693 | −$1,293 | −$4,513 | −$8,445 | −$41,943 | −$83,886 |
| Heavy | **Contribution** | $1,447 | $7,229 | $14,552 | $74,711 | $150,002 | $750,290 | $1,500,579 |
| Heavy | **Profit before staff** | $1,383 | $7,151 | $14,438 | $74,597 | $149,889 | $750,176 | $1,500,466 |
| Heavy, cold | AI | −$154 | −$770 | −$1,540 | −$7,698 | −$15,396 | −$76,978 | −$153,956 |
| Heavy, cold | **Contribution** | $1,447 | $7,153 | $14,305 | $71,525 | $143,051 | $715,255 | $1,430,509 |
| Heavy, cold | **Profit before staff** | $1,383 | $7,074 | $14,192 | $71,412 | $142,938 | $715,141 | $1,430,396 |

#### K2. Apple 30%

| AI case (+10%) | Line | 100 | 500 | 1,000 | 5,000 | 10,000 | 50,000 | 100,000 |
|---|---|---|---|---|---|---|---|---|
| | Store and payment fees (incl. RevenueCat) | −$424 | −$2,199 | −$4,399 | −$21,993 | −$43,986 | −$219,931 | −$439,862 |
| Expected | **Contribution** | $1,357 | $6,762 | $13,530 | $68,533 | $137,350 | $686,945 | $1,373,889 |
| Expected | **Profit before staff** | $1,293 | $6,684 | $13,416 | $68,420 | $137,237 | $686,831 | $1,373,776 |
| Heavy | **Contribution** | $1,282 | $6,404 | $12,902 | $66,463 | $133,507 | $667,816 | $1,335,631 |
| Heavy | **Profit before staff** | $1,218 | $6,326 | $12,789 | $66,350 | $133,394 | $667,702 | $1,335,518 |
| Heavy, cold | **Contribution** | $1,282 | $6,328 | $12,656 | $63,278 | $126,556 | $632,781 | $1,265,561 |
| Heavy, cold | **Profit before staff** | $1,218 | $6,250 | $12,542 | $63,165 | $126,443 | $632,667 | $1,265,448 |

(Gross, refunds, AI, variable infrastructure and fixed plans as in the 15% table.)

#### K3. Where Apple's 15% can apply

| Paying members | App Store proceeds a year at 15% | Small Business Program possible |
|---|---|---|
| 100 | $11,216 | yes |
| 500 | $56,082 | yes |
| 1,000 | $112,164 | yes |
| 5,000 | $560,822 | yes |
| 10,000 | $1,121,645 | no: 15% only for subscribers past year one |
| 50,000 | $5,608,224 | no |
| 100,000 | $11,216,447 | no |

### 4.4 How this differs from ECONOMICS.md sections 4 and 10.3

- RevenueCat is charged only above $2,500 of monthly store revenue (its own terms), not 1% throughout; at 100 members
  this lowers fees by about $16.
- Web payments include the international-card and conversion surcharges on assumed shares (ECONOMICS.md leaves them
  out); about 5¢ a web member-month.
- AI carries a 10% allowance and is shown for typical, heavy and all-cold cases, not only the central mix.
- Apple is shown at 15% and 30% at every size instead of switching at the $1M threshold.
- Fixed platform plans are subtracted to give profit before staff.
Contribution margins agree with section 10.3 to within about a point where the assumptions coincide (e.g. 1,000
members at Apple 15%, expected AI: 75.9% here, 76.3% there before the allowance).

## 5. Files

- `src/lib/domain/ai-economics.ts`: `BIBLE_STUDY_LARGER_HOLD_MICROS` ($0.30) and its use in `expectedCostMicros`.
- `scripts/eval/phase5-economics.ts`: the deep-study hold read from `expectedCostMicros`.
- `tests/unit/biblical-ai-limits-messages.test.ts`, `tests/unit/phase5-economics.test.ts`: as in section 1.4.
- `tests/integration/ai-concurrent-reservations.test.ts`: section 2.
- `scripts/finance/forecast.py` (section K, `--extract`, `--update-2026-12-09`) and
  `scripts/finance/measured-ai-2026-12-09.json`: section 4.
- `docs/phase-5/results/` was not regenerated or modified.

## 6. Open decisions for the founder

1. **Confirm the $0.30 deep-study hold** (section 1). It changes how many deep studies run on the larger model when a
   member's month is tight (fewer, but every question served). Alternative: $0.20 (≥ measured p90 cold, below the
   measured maximum), which would leave a little of E-3 for the heaviest Biblical AI users.
2. **An enforced per-request ceiling for Biblical AI** (S-3): today none; a request is bounded only by output limits and
   attempts ($0.372 worst). A ceiling between the hold and the worst case (e.g. $0.35) would skip the corrective request
   once spent, at some cost to answer quality; not recommended on the measured costs, where the maximum is $0.27.
3. **Member budget $1.40 or $1.90** (ECONOMICS.md section 9 item 1): with the new hold, $1.90 serves all 150 requests to
   every modelled profile except the abusive one.
4. **Scaled app-wide budget** (section 3): turn on with a hard cap C (suggested $1.68 × paying members, reviewed
   monthly), keep u = 1.2; decide whether to count only paid sources (admin grants and trials separately).
5. **Fixed operating costs above 1,000 members and staff**: no figures exist in the repository; real quotes for the
   database and hosting plans at 5,000+ members and a staff budget are needed before the projections can show business
   profit.
6. **Given-back billed failures** (ECONOMICS.md section 8.2): the 10% allowance in section 4 stands in for them until
   they are bounded.

## 7. Founder decisions of 9 December 2026 (evening) and what changed

Decided: the $0.30 deep-study hold (decision 1) and a **$1.90 monthly AI budget per Pro member** (decision 3), and the
scalable app-wide budget is to be built with administrative controls and hard limits (decision 4) **but no higher live
spending limit is to be activated yet**.

**Changed in code.** `ECONOMICS_DEFAULTS.aiTargetMicros` 1,400,000 → 1,900,000 (`src/lib/domain/ai-economics.ts`), the
cost model's member budget (`scripts/ai-eval/cost-model.ts`) and the forecast input (`scripts/finance/forecast.py`,
snapshot regenerated from `scripts/eval/phase5-economics.ts`; no provider was called). Tests that assert the policy
now assert $1.90; the two cost-model tests that worked an example at $1.40 keep it at $1.40 explicitly, and a
hand-computed $1.90 case was added.

**Not changed (no higher live limit is active).** The app-wide budget stays the fixed $100 a month
(`AI_GLOBAL_MONTHLY_BUDGET_USD`) with its daily budget; scaled mode stays off; the request limits (150, 10 on the larger
model, 2 at once, 6 a minute), the per-request ceilings, the kill switches and the in-flight limits are unchanged; the
evaluation caps and the $41 ledger cap are unchanged. Public AI access stays off, so no member can reach the higher
per-member ceiling today. At $1.90 the fixed $100 covers about 52 members at the full allowance (71 at $1.40): the
admin cost page already warns when Pro members outnumber that.

**Guideline note.** $1.90 is 22% of the lowest-net channel (App Store yearly at 30%, $8.62 net): above the 20% guideline
(`aiShareOfNet`), which the channel table now flags for that channel only. Every channel still has more than $5 a month
left after AI and other costs. This is the founder's decision; the guideline figure ($1.72) is still reported.

**Effect on the projections (ESTIMATE, script output, `python3 -I scripts/finance/forecast.py --update-2026-12-09`).**
Expected cost rises only where the cache is cold enough for typical members to reach $1.40: per member-month $0.717 →
$0.800 at 100 members, $0.610 → $0.674 at 500, unchanged from 1,000 up. The stress case (every member heavy, every
request a cache miss) rises from $1.40 to $1.71, and the rare worst month from $2.33 to $2.83.

| Paying members | Contribution, Apple 15%, expected ($1.40 → $1.90) | Contribution, Apple 30%, stress ($1.40 → $1.90) |
|---|---|---|
| 100 | $1,522 → $1,512 | $1,282 → $1,247 |
| 500 | $7,587 → $7,551 | $6,328 → $6,157 |
| 1,000 | $15,179 (unchanged) | $12,656 → $12,313 |
| 10,000 | $153,845 (unchanged) | $126,556 → $123,134 |
| 100,000 | $1,538,837 (unchanged) | $1,265,561 → $1,231,340 |

With u = 1.2 the suggested hard cap becomes C = 1.2 × $1.90 = **$2.28 × paying members** (was $1.68). It is not set:
setting C and turning scaled mode on are the "higher live limits" the founder has not yet authorised. The app-wide
architecture built for decision 4 is described in `APP-WIDE-AI-BUDGET.md` (shipped off).
