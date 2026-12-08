# Phase 5 economics (directive sections 27 to 32)

4 December 2026. **Estimates and recommendations only.** No request was made to any AI provider, nothing was spent,
and no budget, allowance, price, fee or server rule was changed. Every figure below comes from
`scripts/eval/phase5-economics.ts`; the full tables it writes are in `results/economics-tables.md` and
`results/economics.json`, and `tests/unit/phase5-economics.test.ts` pins the figures quoted here, so a change to the
model, the server's holds or the measured costs that moves them fails that test.

The budgets in this document ($1.40, $1.90, $2.50, $3.00 a Pro member-month) are compared as the directive asks. That
comparison is not authorisation to change the budget, and none has been changed: the server still enforces $1.40.

## 1. Method and what each figure rests on

Each figure carries one of these labels, in the tables and here:

| Basis | Meaning | Where it is used |
|---|---|---|
| **measured** | Observed in a real run | Biblical AI cost per answer (live runs of 30 November 2026, `docs/biblical-ai/EVAL_FINDINGS.md`); Biblical AI request sizes (the real routing, retrieval and message builder run over the 352 Phase 4 development questions, no model) |
| **estimated** | Computed from measured request sizes, list prices and **assumed** output lengths | Every coach cost (chat, larger-model chat, program draft); every worst case |
| **server rule** | What the server holds or enforces (`src/lib/domain/ai-economics.ts`, migration 081) | Holds; the meal-photo, label-photo, food-question, weekly-report and meal-plan costs (the server's own expected costs) |
| **assumed** | A stated assumption, not observed | Usage profiles, subscriber mix (monthly or annual, web, App Store or Google Play), busiest-hour concurrency, coach durations, hosting and other costs |
| **fee** | Confirmed on the provider's own page, or from secondary sources only | Store and payment fees (section 7) |

The coach's costs are the weakest link: no live coach request has been measured in Phase 5. They will be replaced by
measured figures in the authorised pilot (directive step 15), and the budget recommendation in section 9 is provisional
until then.

**How a month is modelled.** `memberMonth` applies the rules of `reserve_ai_usage` as the server applies them:
150 requests a month shared by every AI feature in both assistants (S-7); at most 10 of them on the larger model; a
larger-model request is granted only while *spending + its hold + a standard hold for every request still left* fits
the budget, otherwise a chat or deep study runs on the everyday model and a program draft is refused; any request is
refused when *spending + its hold* would pass the budget; when a request ends its real cost replaces the hold.
Larger-model requests arrive first (the order that reaches the budget soonest), then everything else interleaved.
Requests run one at a time in this model; the overshoot from two at once is section 2.4.

The server also caps program drafts at `PLAN_PRO_AI_PLAN_MONTHLY_LIMIT` (default 10). Every draft is a larger-model
request, so at the default it can never be the limit that refuses; it is not modelled separately. Set lower than 10, it
would refuse drafts earlier than this model shows.

## 2. The six quantities (section 27)

### 2.1 Average month

| Profile (assumed) | Requests | Cold cache | Warm cache |
|---|---|---|---|
| Light, both assistants | 31 | $0.35 | $0.20 |
| Typical, both assistants | 104 | $1.15 | $0.75 |

Weighted over the assumed mix (50% light, 35% typical, 15% heavy) and priced at the cache warmth each subscriber
count produces, the expected AI cost is **$0.76 a member-month at 100 subscribers, falling to $0.52 from 10,000**.

### 2.2 Heavy month

| Profile (assumed) | Budget | Cache | Wanted | Served | Larger model | Moved to everyday | Refused by budget | Total |
|---|---|---|---|---|---|---|---|---|
| Heavy, both assistants | $1.40 | cold | 256 | **126** | 7 | 13 | 130 | $1.40 |
| Heavy, both assistants | $1.40 | warm | 256 | 150 | 10 | 10 | 0 | $1.05 |
| Heavy, both assistants | $1.90 | cold | 256 | 150 | 10 | 10 | 0 | $1.78 |
| Heavy, Fitness only (Phase 4's heavy member) | $1.40 | cold | 150 | **114** | 7 | 3 | 36 | $1.40 |
| Heavy, Fitness only | $1.90 | cold | 150 | 150 | 10 | 0 | 0 | $1.84 |
| Heavy, Biblical AI only | $1.40 | either | 343 | **144** | 10 | 30 | 199 | $1.40 |
| Heavy, Biblical AI only | $1.90 | either | 343 | 150 | 10 | 30 | 0 | $1.42 |

(Biblical AI costs are measured per answer without a cache split, so its cold and warm rows are equal.)

**Finding E-1: at $1.40 a heavy member can be refused before reaching the advertised 150 requests.** With a cold
cache, the heavy member of both assistants is refused by the budget after 126 requests, the Phase 4 heavy Fitness
member after 114, and the heavy Biblical AI member after 144. The rule that protects the rest of the month reserves a
standard hold of $0.0034 for each request left, but a cold-cache everyday chat is estimated at $0.0044, a Biblical AI
answer measured at $0.0038 and a meal photo at $0.0040, so the reserve falls short and the larger-model requests
granted early leave too little for the end of the month. At **$1.90 every profile above receives all 150** (cold
cache), and the 10 larger-model requests are kept. Whether the cache is warm depends on traffic (section 5): at 100 to
500 subscribers it is mostly cold.

### 2.3 Most one request can cost (S-3)

All inputs at the cache-write price and every attempt run to its output limit (estimated). The hold is what the
server reserves while the request runs; the ceiling is the server's hard per-request cut-off where one exists.

| Feature | Worst case | Hold | Ceiling | Worst ÷ hold |
|---|---|---|---|---|
| Coach chat, everyday model | $0.022 | $0.0034 | $0.015 | 6.5× |
| Coach chat, larger model | $0.538 | $0.080 | $0.400 | 6.7× |
| Coach program draft | $0.242 | $0.100 | none | 2.4× |
| Biblical AI deep study, larger model | $0.368 | $0.090 | none | 4.1× |
| Biblical AI study plan, 90 days | $0.025 | $0.0045 | none | 5.7× |
| Other features (quick and standard answers, meal plan, photos, food questions, reports) | $0.003 to $0.014 | $0.0015 to $0.006 | none | 0.8× to 3.1× |

The coach's two chat ceilings stop a single turn, but its worst case is still set by what one round may spend before the
ceiling is checked (the "then one final round" in the generated table).

With the cache settings of founder decision 6 switched on (section 5.1; both off by default), a cold request writes
its shared prefix at 2× the input price instead of 1.25×, so the larger model's worst cases rise. The holds are not
changed:

| Feature | Setting | Worst case before | With the setting | Worst ÷ hold |
|---|---|---|---|---|
| Coach chat, larger model | 1-hour cache | $0.538 | $0.595 | 7.4× |
| Coach program draft | 1-hour cache | $0.242 | $0.271 | 2.7× |
| Coach program draft | 1-hour cache and catalog cache | $0.242 | $0.284 | 2.8× |
| Biblical AI deep study, larger model | 1-hour cache | $0.368 | $0.489 | 5.4× |

**Updated 4 December 2026 (founder decisions D-19 to D-21).** The decisions added about 850 tokens to the Biblical AI
instructions: 20,726 characters became 24,144. The instructions are cached. This changes the figures above as follows,
and the tables were regenerated (`results/economics.json`, `results/economics-tables.md`):
- **Worst cases:** quick +$0.0005, standard +$0.0005, deep study on the larger model +$0.007 (+$0.011 with the 1-hour
  cache).
- **Caching (section 5):** the Biblical AI rows rise by about the same share (updated in the table there).

Safety round 6, the same day, added 94 characters to the Biblical AI instructions (the local child protection service
outside the US). Deep study on the larger model is now $0.3678, or $0.4888 with the 1-hour cache, so the rounded
figures above are unchanged.

Round 6 also added 386 characters to the coach's cached instructions (about 125 tokens; the compact rules gained 197
characters). The coach figures use the instruction size measured on 3 December (`scripts/ai-eval/cost-model.ts`) and
were not re-measured. At the larger model's prices the addition costs at most about $0.0005 on a request that writes
the cache, and about $0.00001 on one that reads it.

The coach corrections from the acceptance audit (`COACH-ACCEPTANCE-AUDIT.md`, also 4 December) were not re-measured
either. They add about 190 characters to the cached prefix (the e1RM rep range in the instructions and the calculator's
description: about 60 tokens, 0.2% of the measured 25,620) and up to about 300 characters to a member's own context
(missing values named, fully and partly logged days told apart). With 300 more characters of context, the cost model
(`cost-model.ts`) puts a coach chat turn at most 1% higher: $0.00149 to $0.00150 on the everyday model with a warm cache,
$0.03716 to $0.03745 on the larger model. A program draft rises 0.2%. No rounded figure in this document changes.

Holds, ceilings, member allowances, budgets and the subscriber scenarios are unchanged.

**Updated 5 December 2026 (Stage B corrections).** Recomputed with `scripts/eval/phase5-economics.ts --out <folder>`;
the generated files in `results/` are left as generated on 4 December, as part of the Stage B record.
- **Quick answers:** an answer cut off at its output limit is asked again with more room, and for a quick answer that
  re-ask no longer uses up the corrective request (Stage B finding C18). One more request can therefore follow. The
  corrective request now also says how to put each failure right, and is held to 6,000 characters (finding C11); the
  worst case counts that message in full. The worst case rises from $0.0102 to $0.0153, 3.4 times the hold (it was
  2.3 times). The hold is not changed. So the "Other features" row above now reads $0.003 to $0.015, 0.8 to 3.4 times
  the hold.
- **Standard answers and deep study:** two requests at most, as before. Their worst case is still an answer cut off at
  its limit and asked again with 1.6 times the room: a corrective request instead carries the first answer and its
  message (at most 6,000 characters) as input, which costs less than the larger output.
- **Longer instructions:** the corrections lengthened the Biblical AI instructions (24,238 to 24,512 characters) and
  the answer tool (2,418 to 2,560). Standard answers: $0.0140 to $0.0141. Deep study on the larger model: $0.3678 to
  $0.3686 ($0.4888 to $0.4902 with the 1-hour cache). The Biblical AI caching figures in section 5 move by under
  1.2% (larger model, 1,000 subscribers: a saving of $28.82 becomes $29.15).

Holds, ceilings, member allowances, budgets, the worst months and the subscriber scenarios are unchanged.

**Updated 8 December 2026 (the coach's shared sizes measured again).** The coach's cached instructions and its tool
definitions had grown since 3 December while the cost model kept the sizes measured then, so its coach costs came out
low. Both were measured again from what the app sends today: the instructions are 61,539 characters (58,340 before)
and the tool definitions 21,815 (21,084). The cached part of a coach chat request is now 26,888 tokens, 5% more than
the 25,620 used above. `scripts/ai-eval/cost-model.ts` holds the new sizes, and `tests/unit/ai-cost-model.test.ts`
fails when either is more than 3% away from what the app sends. **The tables in this document and the files in
`results/` were not regenerated and still show the 3 December sizes.** With the new sizes the model gives, for the
figures `tests/unit/phase5-economics.test.ts` pins:
- **Heavy month at $1.40 with a cold cache (section 2.2):** the member of both assistants is served 143 of 256 (126
  before): 6 on the larger model, 14 moved to the everyday model, 113 refused. The Fitness member is served 128 of 150
  (114 before): 6 on the larger model, 4 moved, 22 refused. One fewer request runs on the larger model than before,
  and more everyday requests fit. Finding E-1 stands: neither member reaches 150.
- **Heavy month at $1.90 with a cold cache:** both still reach 150. The month costs $1.82 for the member of both
  assistants (was $1.78) and $1.89 for the Fitness member (was $1.84).
- **Worst single request with the cache settings on (the table above):** a larger-model coach chat $0.599 (was
  $0.595); a program draft $0.275 (was $0.271), or $0.288 with the catalog cache (was $0.284).

The other coach figures in this document (the average month, the worst months, the subscriber scenarios and the
caching tables) were not recomputed. Their costs rise by less than 5%, because the shared part is only part of each
request; counts of requests served can move either way, as in the heavy month above. Holds, ceilings, member
allowances and budgets are unchanged.

### 2.4 Concurrent overshoot

Holds, not final costs, are compared with the budget, and a member may run two requests at once. In the rare worst
case both run to their worst just as spending reaches the point where a larger-model request is still granted:
**$0.92 above the budget**, at any budget ($2.32 at $1.40; $2.82 at $1.90). The unit test pins the mechanism: requests
that each really cost $0.50 but hold the everyday estimate are granted until spending passes $1.00, so a $1.40 month
ends at $1.50. With the 1-hour cache and the catalog cache switched on, the same rare case is **$1.03 above the
budget** ($2.43 at $1.40), because the larger-model chat's worst case rises (section 2.3).

### 2.5 Abuse

A member who builds every request to cost the most (10 larger-model chats, 140 everyday chats, all at their worst) is
stopped by the budget: 17 requests served at $1.40 for $1.41, 16 at $1.90 for $1.90. The member budget therefore
bounds abuse **through counted requests**. The gap is requests that are *given back* (section 8, G1): they are paid by
the app, not the member, and are bounded only by the per-minute limit, the 20-photos-a-day limit and the app-wide
daily budget.

### 2.6 Combined pool (S-7)

Both assistants draw on the same 150 requests, the same 10 larger-model requests and the same money budget. A member
who uses Biblical AI heavily therefore has fewer coach requests in the same month, and the reverse. The combined
heavy member (2.2) is the profile that reaches the budget first.

### 2.7 The small-model safety check, if switched on (built, OFF by default; estimates, not measurements)

`AI_SAFETY_MODEL_CHECK=on` adds one small request to the everyday model for each coach message and each Biblical AI
question or study topic (SAFETY-REMEDIATION.md). It runs inside the member's own request: it uses no request from the
allowance, but its cost comes out of the member's money budget and the app's.

| Figure | Estimate | Rests on |
|---|---|---|
| Input per check | about 1,500 to 2,000 tokens | instructions and tool about 5,300 characters, plus the message |
| Output per check | about 20 to 40 tokens | a tool call listing category names (usually none) |
| One check, instructions not cached | about $0.0002 | $0.10 / $0.50 per million tokens (everyday model) |
| One check, instructions read from the cache | about $0.00005 | cache reads at a tenth of the input price |
| Most one check is ever counted at (lost answer) | under $0.0015 | `safetyCheckWorstCaseMicros` |
| 150 requests in a month | about $0.01 to $0.03 a member | between all cached and none cached |

At $1.40 that is about 0.5% to 2% of a member's money budget, so it moves Finding E-1 slightly: a heavy member with a
cold cache would reach the $1.40 budget a few requests sooner. It does not change the comparison of $1.90, $2.50 and
$3.00. None of these figures is measured: Stage B (if approved) would measure the check's real tokens, cache reads,
cost and waiting time on the development challenge sets.

## 3. Lowest-revenue channel (section 28)

The App Store yearly plan at Apple's standard 30% (first year, no Small Business Program) leaves **$8.62 a
member-month** after the store and RevenueCat; refunds (2% of the price, assumed) and other costs ($1.00 a member,
assumed) come off that.

| Budget | Heavy member of both, cold: served | Left after their AI cost | Left if the whole budget is used | Left in the rare worst month | Budget as share of the channel's net |
|---|---|---|---|---|---|
| $1.40 | 126 of 256 | $5.97 | $5.97 | $5.06 | 16.2% |
| $1.90 | 150 of 256 | $5.60 | $5.47 | $4.56 | 22.0% |
| $2.50 | 150 of 256 | $5.60 | $4.87 | $3.96 | 29.0% |
| $3.00 | 150 of 256 | $5.60 | $4.37 | $3.46 | 34.8% |

Raising the budget above $1.90 buys nothing for these profiles (they already receive 150) and only raises the exposure.

## 4. Subscriber scenarios, 100 to 100,000 (section 30)

Assumed: usage 50% light, 35% typical, 15% heavy; 60% monthly and 40% annual; 20% web, 55% App Store, 25% Google Play.
Above Apple's $1M threshold every App Store subscriber is counted at 30% (conservative). Monthly figures, $1.40 budget.

| Subscribers | Gross | Store and payment fees | AI, expected | Contribution | Margin |
|---|---|---|---|---|---|
| 100 | $1,999 | $274 | $76 | $1,509 | 75.5% |
| 1,000 | $19,994 | $2,741 | $642 | $15,211 | 76.1% |
| 5,000 | $99,968 | $13,706 | $2,703 | $76,560 | 76.6% |
| 10,000 | $199,937 | $43,906 | $5,221 | $136,811 | 68.4% |
| 100,000 | $1,999,367 | $439,062 | $52,030 | $1,368,288 | 68.4% |

**Contribution is not profit.** It is what is left after store and payment fees, refunds, AI, hosting, database,
storage, email, monitoring and support (the last five at $1.00 a member, assumed). It is before staff, tax, fixed
platform plans, marketing, developer-program fees and everything else not listed. The fall between 5,000 and 10,000
subscribers is Apple's threshold: under the assumed channel mix, App Store proceeds pass $1M a year between those two
sizes.

At 10,000 subscribers (central assumptions $136,811, 68.4%):

| Case | Contribution | Margin |
|---|---|---|
| Everyone monthly | $174,678 | 69.9% |
| Everyone annual | $90,322 | 72.3% |
| Everyone through the App Store | $118,737 | 59.4% |
| Everyone through Google Play | $148,727 | 74.4% |
| Everyone on the web | $171,619 | 85.8% |

The member budget changes the *expected* AI cost very little at these sizes (the cache is warm, and few members reach
$1.40); it changes the *exposure*: if every member spent the whole budget, AI at 10,000 subscribers would be $14,000 at
$1.40 and $19,000 at $1.90 a month, against $5,221 expected.

## 5. Prompt caching: 5-minute against 1-hour (section 29)

A 1-hour cache write costs 2× the input price, a 5-minute write 1.25×, a read 0.1× on the everyday model and 0.05× on
the larger models (an earlier version of this sentence said 0.1× for all; the figures always used each model's own read
price). Traffic is assumed spread evenly over the day and the provider is assumed not to evict early, so these are best
cases for both.

| Cached part | 100 | 1,000 | 5,000 | 10,000 | 25,000 and above |
|---|---|---|---|---|---|
| Coach chat, everyday model | +$6.52 | +$2.22 | $0 | $0 | $0 |
| Coach chat, larger model | −$2.99 | +$98.92 | +$190.26 | +$102.39 | ≤ $5 |
| Coach program draft instructions | −$2.34 | +$60.60 | +$144.69 | +$95.08 | ≤ $9 |
| Biblical AI, everyday model | +$1.65 | +$1.55 | $0 | $0 | $0 |
| Biblical AI deep studies, larger model | −$0.94 | +$28.82 | +$58.80 | +$33.50 | ≤ $2 |
| **All five** | **+$1.89** | **+$192.11** | **+$393.75** | **+$230.97** | small |

(Monthly saving from using the 1-hour cache; negative means it costs more. The Biblical AI rows and the totals were
updated on 4 December 2026 for the longer Biblical AI instructions; they were +$1.43 and +$1.35, and −$0.80, +$24.64,
+$50.28 and +$28.65, with totals +$1.82, +$187.73, +$385.23 and +$226.12.) The larger-model prefixes are where the
1-hour cache pays: their traffic is too thin for a 5-minute cache to stay warm until about 25,000 subscribers. Across
all five, the 1-hour cache costs no more at any size modelled.

**Program catalog (F-9).** About 6,710 tokens of program instructions, exercise catalog and schema are sent uncached
with every program draft: $0.0134 a draft, against $0.0007 read from the cache, or $0.0168 (5 minutes) and $0.0268
(1 hour) when a draft has to write them. The monthly cost of that part of every draft:

| Subscribers | Drafts an hour | Uncached (today) | Cached 5 minutes | Cached 1 hour |
|---|---|---|---|---|
| 100 | 0.27 | $2.62 | $3.20 | $4.04 |
| 500 | 1.34 | $13.08 | $14.70 | $7.36 |
| 1,000 | 2.67 | $26.17 | $26.44 | $4.84 |
| 5,000 | 13.36 | $130.85 | $58.13 | $6.54 |
| 10,000 | 26.71 | $261.69 | $46.99 | $13.08 |
| 25,000 | 66.78 | $654.23 | $35.72 | $32.71 |

**Finding E-2: caching the catalog costs more than it saves below about 500 subscribers.** Drafts are rare (a quarter
of one an hour at 100 subscribers), so almost every draft would pay the dearer write and few would read it. With the
1-hour cache it pays from about 500 subscribers; with the 5-minute cache only above about 1,000. The amounts are small
either way at 100 ($1.42 a month more with the 1-hour cache). (The 1-hour figure falls between 500 and 1,000
subscribers because a busier hour makes a write rarer faster than it adds drafts.)

### 5.1 What was built (founder decision 6)

Both are built behind settings that are **off by default**, so every request is exactly as before (the one change that
is always on: the exercise catalog is now read in a fixed order, by slug, so it is the same text on every draft, which a
cache needs).

- **`AI_CACHE_LARGER_MODEL_TTL=1h`** (`src/lib/ai/prompt-cache.ts`). Requests on the larger model mark their shared
  prefix for 1 hour: the coach's tools, instructions and Christian identity (chat and program drafts), and the Biblical
  AI instructions (deep studies). The everyday model always keeps the 5-minute cache, as decision 6 asks. On the
  figures above, the three larger-model rows together cost **$6.27 a month more at 100 subscribers**, and save
  $69.58 at 500, $188.34 at 1,000 and $393.75 at 5,000 (before the longer Biblical AI instructions of 4 December:
  $6.14 more, then $68.02, $184.17 and $385.23).
- **`AI_CACHE_PROGRAM_CATALOG=on`**. A program draft sends the plan instructions and catalog before the member's own
  context, marked for the cache, so the next draft by any member reads them. This changes the order of the prompt the
  model sees, so it is the one setting that could change what drafts say; it must be compared live before use.
- **Privacy.** Only text that is the same for every member is placed before a cache mark (a unit test checks that no
  marked block, and nothing before one, holds the member's context). The provider keeps cache entries in memory only,
  isolated to this organisation's workspace, and entries are matched exactly, so one member's request can never read
  another's data from the cache (provider documentation on prompt caching, read 4 December 2026). The 1-hour setting
  changes how long a shared entry lives, not what is in it.
- **Cost accounting.** A 1-hour write is priced at 2× the input price everywhere cost is counted: the app's per-request
  cost and ceilings (from the provider's reported split, or the request's own setting when no split is reported), the
  evaluation's budget proxy (which reserves the dearer write for any request that asks for the 1-hour cache), and these
  estimates. The database stores the total cache writes only; the cost it stores is correct, but the 1-hour share of
  the writes is not kept separately (no migration was made for it).
- **Expected cost of one request** (estimated; holds unchanged). A cold request costs more, a warm one the same or less:

| Request | Setting | Cold cache | Warm cache | Hold |
|---|---|---|---|---|
| Coach chat, larger model | today (5 minutes) | $0.0987 | $0.0372 | $0.0800 |
| Coach chat, larger model | 1-hour cache | $0.1371 | $0.0372 | $0.0800 |
| Program draft | today | $0.1450 | $0.0998 | $0.1000 |
| Program draft | 1-hour cache | $0.1732 | $0.0998 | $0.1000 |
| Program draft | 1-hour cache and catalog cache | $0.1867 | $0.0871 | $0.1000 |
| Biblical AI deep study | 1-hour cache (measured cost plus the dearer write, estimated) | $0.1017 | $0.0900 | $0.0900 |

  Cold requests become much rarer, though: at 1,000 subscribers a larger-model chat finds the cache cold about 77% of
  the time with 5 minutes and about 4% with 1 hour (section 5 tables), so its average cost falls from about $0.085 to
  about $0.041. At 100 subscribers most larger-model requests are cold either way and pay the dearer write.

**Still to measure (Stage B, proposed; not approved, nothing spent):** a short cache check that sends the same shared
prefix twice on each model and confirms from the reported usage that the first request writes it (with the 1-hour
split where asked) and the second reads it; and, before the catalog setting is used, program drafts with the setting
on and off compared on the frozen coach development set. Both are listed in the readiness checkpoint.

## 6. App-wide budget and concurrency (S-8)

| Subscribers | AI expected | Every member at the budget ($1.40) | Days the $100 default lasts (expected rate) | Busiest-hour requests in flight (assumed 3× average) |
|---|---|---|---|---|
| 100 | $76 | $140 | 30.0 | 0.2 |
| 1,000 | $642 | $1,400 | 4.7 | 1.6 |
| 10,000 | $5,221 | $14,000 | 0.6 | 15.8 |
| 25,000 | $13,007 | $35,000 | 0.2 | 39.6 |

The app-wide monthly default (`AI_GLOBAL_MONTHLY_BUDGET_USD`, $100) stops AI for every member when it runs out, and
the daily default is twice the month's average day ($6.67 in a 30-day month, $6.45 in a 31-day one). At 1,000 subscribers the monthly default would last under
five days. The concurrency cap (`AI_MAX_CONCURRENT`, 20) is passed in the busiest hour at roughly 12,700 subscribers
on these assumptions (coach durations assumed, Biblical AI durations measured).

### 6.1 A budget that grows with subscribers (founder decision 5; built, off by default)

A fixed app-wide budget has to be raised by hand as members join, and if it is not, the AI stops for every member
part-way through the month. With `AI_GLOBAL_BUDGET_MODE=scaled` **and** a hard cap, the server instead works the
monthly budget out on every request (`resolveAiBudget`, `src/server/services/ai-budget.ts`):

> budget = 1.2 × (member budget × members with AI in their plan + Free Biblical AI budget × other members who used AI
> this month), rounded up to whole dollars, never below `AI_GLOBAL_MONTHLY_BUDGET_USD` and never above
> `AI_GLOBAL_HARD_CAP_USD`.

- **Who is counted** (migration 110, `count_ai_budget_members`): members whose plan includes the AI coach, by the
  database's own rule (`has_ai_coach`: Pro, or kept AI terms from before the October 2026 plan change while their
  subscription is active), plus members without such a plan who used AI this month (Free members' Biblical AI, at
  their own $0.30 budget, once it is open to them). Free accounts that never use AI add nothing. Counts only; no
  member is identified, and only the server can read them.
- **Never shrinks within a month.** Each count is the month's highest, so members cancelling mid-month do not pull the
  budget below what members were already allowed to spend. Each server reads the count at most every five minutes
  (one read at a time); if a read fails it keeps this month's last count, and if it has none, the fixed budget.
- **The daily budget follows**: twice the month's average day of the scaled figure (`AI_GLOBAL_DAILY_MULTIPLIER`), or
  an owner's explicit `AI_GLOBAL_DAILY_BUDGET_USD` as given.
- **Concurrency** may grow too, only if `AI_MAX_CONCURRENT_CAP` is set: 3 per thousand members (about twice the
  assumed busiest hour above), never below `AI_MAX_CONCURRENT` or above the cap. Unset, it stays at 20. The cap must
  not exceed the Anthropic organization's own rate limits.
- **The member's own limits do not change** in either mode: $1.40 a month, 150 requests, 10 larger-model requests.

| Subscribers (Pro) | Scaled monthly budget | Daily budget (30-day month) | Expected spend (table above) | Concurrency (cap set high enough) |
|---|---|---|---|---|
| 100 | $168 | $11.20 | $76 (45%) | 20 |
| 1,000 | $1,680 | $112 | $642 (38%) | 20 |
| 10,000 | $16,800 | $1,120 | $5,221 (31%) | 30 |
| 25,000 | $42,000 | $2,800 | $13,007 (31%) | 75 |

The budget is sized to the worst case, every member spending their whole allowance, so legitimate use cannot use it
up; what the app actually spends is what members use (the expected column). **The hard cap is what bounds spending**,
and it is the owner's figure: the most the owner is willing to spend on AI in a month, reviewed as subscribers grow.

**Emergency controls, all kept:** the AI kill switches (fail closed); a hard cap of 0 stops AI for everyone; lowering
the cap or the floor takes effect within five minutes; the daily budget; the per-request ceiling; every per-member
limit; alerts at 50/75/90/100% of the month and 80/100% of the day, now of the scaled figure; and a server log line
(`ai.budget_scaled_capped`) plus a notice on the admin AI page whenever the cap holds the budget below what members
need. Without a hard cap, scaled mode does nothing (an unbounded budget is never the result of a missing setting).

**Known limit:** Free accounts that use Biblical AI each raise the budget by $0.36 (1.2 × $0.30). Many new accounts
created to use it would raise spending up to the hard cap; the per-member limits (3 questions a day, $0.30 a month)
still apply to each account.

Not enabled anywhere: the default remains the fixed budget, and turning scaled mode on (with its hard cap) is the
founder's decision. Tests: `tests/unit/ai-budget-scaled.test.ts` (the calculation, defaults, cap, fallbacks, cache),
`tests/integration/ai-budget-scaled.test.ts` (the count, its peak, that members cannot read or call it, and that the
coach passes the scaled figures to the database).

## 7. Fees (section 31)

Every fee the model uses was read on the provider's own page on 4 December 2026. None of the figures changed.

| Fee | Value used | Provider's own wording | Page |
|---|---|---|---|
| Apple, Small Business Program | 15% | "a reduced commission rate of 15% on paid apps and Apple In-App Purchases"; "If a participating developer surpasses the 1 million USD threshold in the current calendar year, the standard commission rate will apply to future sales." | developer.apple.com/app-store/small-business-program |
| Apple, auto-renewable subscriptions | 30% in a subscriber's first year, 15% after | "During a subscriber's first year of service, you receive 70% of the subscription price at each billing cycle"; "After a subscriber accumulates one year of paid service, your net revenue increases to 85%" | developer.apple.com/app-store/subscriptions |
| Google Play, auto-renewing subscriptions | 15% | For users in the US, EEA and UK from 30 June 2026 (Australia and Japan from 30 September 2026): "10% + 5% billing fee" for auto-renewing subscriptions, new and existing installs; in the other markets, "15% for automatically renewing subscription products ... regardless of revenue earned" | support.google.com/googleplay/android-developer/answer/112622 |
| Stripe, cards | 2.9% + 30¢ | "2.9% + 30¢ per successful transaction for domestic cards"; "+ 1.5% for international cards"; "+ 1% if currency conversion is required" | stripe.com/pricing |
| Stripe Billing | 0.7% | Pay as you go: "0.7% of Billing volume" | stripe.com/billing/pricing |
| RevenueCat | 1% | "Pay nothing for up to $2,500 in monthly tracked revenue. Then pay 1% of what you track"; "For $2.5K, we'll charge you $25." | revenuecat.com/pricing |

Not modelled, so the figures in sections 3 and 4 are slightly favourable where they apply:

- Stripe charges 1.5% more for international cards, and 1% more when currency is converted. The web channel is
  counted as if every web subscriber paid with a US card.
- Apple's 10% rate for developers on the EU's alternative terms is not used. The model's Apple figures are the
  higher, standard ones, so leaving it out is conservative.

RevenueCat charges 1% of *all* tracked revenue once a month reaches $2,500, and nothing below that. The model counts
1% throughout, which is exact above the threshold and conservative below it.

## 8. Limits audit (section 32)

Nine claims (G1 to G9) from an independent reading of the code were each checked against the code before anything was
changed. Five defects needed no founder decision and are fixed, with tests that fail without the fix (the commit
"Phase 5 limits audit (section 32): fix five verified defects").

| | Claim | Verified | Outcome |
|---|---|---|---|
| G1 | A billed request given back to the member (a refusal, an unreadable or cut-off answer) was deleted, so it also left the per-minute and 20-photos-a-day limits: one member could repeat billed failures until the app-wide daily budget paused AI for everyone | Yes | **Fixed** (migration 108): such requests are kept for about a day (then deleted) and count toward both limits; the member's requests and money budget are unchanged. The record is server-only, deleted with the account, and excluded from the member's data export with a stated reason (it holds the app's internal cost). Integration tests: 3 of 4 fail on migration 081's functions. **Residual, founder decision below** |
| G2 | Counted twice: (a) a cancelled Biblical question re-sent; (b) the same study plan sent twice at once; (c) the server dies and the client re-sends after four minutes | (a) the member's own two requests, both billed: correct, but a code comment said otherwise; (b) yes, the screen prevents it; (c) yes, rare | (a) comment corrected. **(b) and (c) fixed** at the founder's instruction (migration 109, section 8.1) |
| G3 | The SDK re-sent timed-out requests up to twice; each may be billed, only the last was recorded, and re-sends could outrun the route's time limit | Yes | **Fixed**: every feature request now has a time limit the SDK does not retry; overloaded and rate-limit errors are still retried. A local stand-in shows the three sends before and the single send after |
| G4 | A member who moved from Pro to Free mid-month was shown Biblical AI questions the server would refuse | Yes | **Fixed**: the count shown follows the server's checks |
| G5 | Inaccurate messages: a deep study answered by the everyday model was always "used up", also when an app-wide limit was the reason; a failed study plan "wasn't counted" though it used an AI request | Yes | **Fixed**: each now says what happened; no amounts disclosed |
| G6 | Test gaps, among them the 6-a-minute limit at its real value (the suites raise it), a coach request sent twice at once, and members outside UTC | Yes | Recorded for the regression step |
| G7 | Every limit runs on UTC months and days; renewal dates are shown without a time zone | Yes | Not changed: the database runs in UTC, so the limits agree; a member west of UTC sees the month renew on the evening before the date shown (minor) |
| G8 | A coach turn the member leaves is still finished and charged | Yes | By design: the turn is finished and saved so the member can read it later |
| G9 | Recording a finished coach request was tried once; a failure left the hold in place until stale cleanup | Yes | **Fixed**: tried twice (it cannot count twice) |

**Automatic internal retries (section 32's first question).** Each feature reserves one request and makes every
internal retry inside it: the coach's corrective rounds (metered since `c2db8aff`), the Biblical AI planner, answer
attempts and fallback, the study plan's second attempt, and the SDK's retries after overloaded and rate-limit errors.
A member is not charged a second request for any of these. The two exceptions were G2(b) and G2(c) above, now fixed
(section 8.1).

**Members are never shown** an amount of money, the app's budget or its cost figures. When an app-wide limit is
reached, the messages say so (for example "AI features are paused for everyone for the rest of today"), without
amounts; saying it is honest and tells the member it is not their own allowance. The founder may prefer other wording.

### 8.1 One request id, one charge (G2(b) and G2(c), migration 109)

Every device request carries an id it reuses when it retries. The id is now written on the request's hold in
`ai_usage_events` ("claimed", by `claim_ai_request`) after the hold is made and before the AI provider is called, under
the member's own lock and a unique index:

- **Another attempt with the same id still running** (younger than 210 s; every AI route stops at 180 s): the new
  attempt gives its hold back uncharged and the member is told the request is already being answered (a study plan:
  "already being prepared"). The provider is not called a second time. This fixes G2(b).
- **An earlier attempt with the same id that died** (older than 210 s, no saved result): it is given back to the
  member the way a billed failure is (migration 108): taken off their requests and money budget, its cost kept in the
  app's spend figures, and kept a day so the per-minute and photo limits count it. Then the retry is answered and
  counted once. This fixes G2(c), for the coach and for Biblical AI questions alike.
- **Every attempt whose server sees it end lets its claim go**: given back, the row is deleted; answered, charged
  without a result (a cancelled or declined Biblical request, G2(a)), or its result could not be saved, the server
  clears the id. Only a request whose server died keeps its claim, so a delivered answer is never given back (for
  example after the member deleted the conversation and sent the same id again).

Tests (`tests/integration/ai-request-claims.test.ts`, `tests/integration/biblical-ai.test.ts`): the function's
outcomes, a dead open hold and a dead hold closed by the stale cleanup each given back once, a claim let go never given
back, members unable to call the function or write the column, and the coach, Biblical question and study plan paths
end to end against a local stand-in for the provider. Four of these fail on the code before this change.

### 8.2 Proposed: a daily limit on billed failures given back (G1 residual; not implemented)

A billed request that fails for the member (the provider answered and billed, but the answer was cut off, unreadable or,
outside Biblical AI, declined) is given back: the app pays for it. Today only the per-minute limit (6), the 20 photos a
day and the app-wide daily budget bound how many a member can cause.

**Proposal.** The first **10 billed failures given back in any 24 hours** stay free for the member, as now. From the
11th, a billed failure counts as an ordinary request (against the 150, the money budget and, on the larger model, the 10
larger-model requests). Nobody is ever refused because of it, and requests that fail without being billed (the provider
unreachable, an outage error) never count toward it. An operator setting raises or suspends the limit during a provider
incident, when many members see cut-off answers through no doing of their own.

**Why 10.** A legitimate member almost never reaches it. Taking a very heavy day of 30 requests:

| Share of requests that end in a billed failure | Chance of 10 or more in that day |
|---|---|
| 2% | 2 in 10 billion |
| 5% | about 1 in a million |
| 10% (a poor provider day) | about 1 in 2,200 |
| 20% (a provider incident: use the operator setting) | about 6 in 100 |

(Binomial tail, 30 requests; at 50 requests and 5%, about 1.6 in 10,000.) Even then the member loses only the requests
that failed beyond the tenth, never access.

**What it bounds.** At most 10 given-back failures a member a day are paid by the app: up to $0.15 a day on the
everyday model (10 × the $0.015 request ceiling) and, in the unlikely case that all ten were on the larger model, up to
$4 (10 × $0.40). Beyond that the member's own budget pays. Today the bound is the per-minute limit alone (about $56 a day
on meal plans, section 9 item 5, and more on the larger model).

**Alternatives.** A lower number (3 to 5) bounds abuse more tightly but reaches legitimate heavy members on poor
provider days (5 or more of 30 at 10%: about 1 in 6). A money cap ($0.20 a day) is tighter on the larger model but can
be reached by one legitimate long request. Refusing AI after the limit was rejected: it penalises the member, where
counting the failures only stops the free part.

Implementing it is a small change to `release_ai_usage` (count the member's records in `ai_returned_requests` for the
last 24 hours; from the 11th, charge instead of giving back), a migration and tests. It changes what members receive,
so it waits for the founder's decision.

## 9. Decisions for the founder (recommendations only; some are built, but none is switched on or approved)

1. **Member budget.** At $1.40, heavy members can be refused before 150 requests when the cache is cold (E-1).
   $1.90 is the lowest of the four budgets at which every modelled profile except the abusive one is served
   everything it asks for, up to the 150 requests and the 10 larger-model requests. Recommendation, **provisional until the pilot measures real coach costs**: $1.90. An
   alternative that keeps $1.40 is to raise the per-request reserve used to protect the rest of the month to the
   cold-cache cost (fewer larger-model requests when the budget is tight, but the 150 kept); that changes what members
   receive and is the founder's choice.
2. **App-wide monthly budget.** The $100 default must be raised before any launch: suggested 1.2 × (members × member
   budget), e.g. $1,680 a month at 1,000 subscribers at $1.40. Or turn on the scaled budget (section 6.1), which
   works that figure out continuously, with a hard cap the founder sets.
3. **Concurrency.** `AI_MAX_CONCURRENT` (20) is enough to about 12,700 subscribers on these assumptions; review it with
   growth.
4. **Caching (built, off by default; section 5.1).** Switch on `AI_CACHE_LARGER_MODEL_TTL=1h` once the Stage B cache
   check confirms the writes and reads, and once the app has about 500 subscribers (below that it costs a few dollars
   a month more). Switch on `AI_CACHE_PROGRAM_CATALOG=on` only from about 500 subscribers, with the 1-hour cache, and
   only if the draft comparison shows the new prompt order does not change draft quality (finding E-2).
5. **G1 residual (proposal in section 8.2: 10 billed failures given back a day, then counted, never refused).**
   Billed failures given back are still bounded only by 6 a minute (and 20 photos a day). If a member
   could make meal plans fail repeatedly (not demonstrated), each at most $0.0065, that is up to about $56 a day, and at
   the default app-wide daily budget about three hours of continuous failures would pause AI for everyone for the rest
   of the day. Options: a per-member daily cap on given-back billed requests (recommended: genuine failures are rare,
   so legitimate members would not notice it), or counting them against the member's money budget (this reverses the
   earlier decision that the member gets the request back).
6. **G2(b) and G2(c).** Decided by the founder (fix both): done, section 8.1.
7. **Free members.** A Free member at the 60-question Biblical AI limit costs about $0.23 a month (capped at $0.30):
   about $228 a month for 1,000 such members, paid from subscribers' revenue. Biblical AI stays disabled for public
   members until the theological review and answer-quality requirements are met, so this applies only after that.
8. **Fees.** All confirmed on the providers' own pages (section 7). Stripe's surcharges for international cards and
   currency conversion are not modelled; they matter only if many web subscribers pay from outside the US.

No new allowance structure has been implemented and none will be without approval.
