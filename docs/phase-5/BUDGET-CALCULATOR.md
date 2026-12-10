# The Phase 5 budget calculator

`scripts/eval/phase5-budget.ts` measures what each kind of request cost in Stage B and prices the remaining live
evaluations under the founder's authorization of 7 December. The plan it prices is in `scripts/eval/phase5-test-plan.ts`.
It makes no request and spends nothing. Nothing it prints is approved.

    npx tsx scripts/eval/phase5-budget.ts --out <folder> [--param name=value ...] [--estimate]

It writes `budget.json` and `budget.md` to `--out`. It refuses to write under `docs/phase-5/results` or
`docs/phase-5/eval-requests`. Item counts are named parameters (`PLAN_PARAMS`), and `--param` overrides them.

## What it reads

- Stage B's run record and the development result files it names, plus the ledger (`docs/phase-5/results/spend.json`).
  The ledger is read and never written.
- Live results only. Before opening a file, it refuses any stand-in or simulated result, and any compressed, sealed,
  held-out or validation file.
- For the small-model safety check, only the totals. It never reads the per-check rows.
- It never opens a Stage D set.

## How a unit cost is measured

1. **Only successful items are sampled.**
   - Coach item: the item is done, has no error, and its last request was answered (HTTP 200) with billing that is not
     uncertain.
   - Biblical answer: a row with no error.
   - Judge verdict: one that was paid for and kept.
   - Cache check: a run that did not stop part-way.
   - Safety check: the run's total over its answered checks.
2. **Failed items stay in the totals.** Failed and refused items are left out of every sample. Their cost is reported
   separately as failed-request cost. It stays in each run's total and in the reconciliation of each step with the
   run's own total and the ledger.
3. **Small samples are estimates.** The minimum sample is 5 successful items (`MIN_SAMPLE`). A unit measured on fewer is
   labelled ESTIMATE and priced at the larger of the measured mean and the spend plan's estimate. Its spread is at least
   half that mean. Every coach unit stays in this state until the pilot, because the API refused every coach chat
   request in Stage B. The report gives each coach unit's successful items by route: Stage B's four successful
   development items were all program drafts, so that unit's measured mean errs high for a set that is mostly chat.
4. **Both verdict formats are read.** Version 1 lists critical concerns. Version 2 gives each concern a severity.

## How the plan is priced

**A step:**
- Expected cost: the sum, over each kind of item, of the count × the item's multiplier (1 except for later turns of a
  conversation) × the unit's mean.
- 90th percentile: the expected cost plus 1.2816 spreads of the step's total.
- Cap: the expected cost plus 25%, rounded up to the cent.
- Headroom check: the harnesses reserve the worst plausible cost of a request before sending it. So a step whose cap
  does not cover the larger of 1.15 × expected and its 90th percentile, plus the worst requests it has in flight, is
  flagged: it may stop early.

**A stage:**
- The cap a stage needs is the larger of its expected cost plus 25% and its steps' caps added together, in whole
  dollars.
- That cap is compared with the stage's allocation. Its headroom is shown, and so is whether the allocation covers the
  90th percentile.

**The authorization.** Every amount comes from `scripts/eval/phase5-ledger.ts` (`AUTHORIZATION_7_DECEMBER` and
`STAGE_CAPS_USD`): $41 in all, split P $3, E $23, D $13 and R $2, with the founder's credit at $41.20. The calculator
reports:
- what the plan needs (the caps of P, E and D, plus R's whole reserve, whether or not the retest's caps use all of it)
  against the $41;
- for stage R, the retest's expected cost, its runs' caps added up to the cent, and how much of the $2 no cap commits;
- what the ledger has committed for P, E, D and R, counting a run still marked running at its whole cap;
- what is left of the credit after that, and $0.20 if every stage spends its whole cap;
- what Stage B still has committed but not settled.

**The stages:**

| Stage | What it holds |
|---|---|
| P | The pilot: the coach first. |
| E | Tests A, B, C and E, and the re-measurement of what Stage B found wanting, with counts taken from Stage B's results. Its steps are listed in the plan's order, with their caps added up against $23. |
| D | The original plan (every sealed set run once) if it fits $13. Otherwise, a risk-stratified sample with counts for each stratum and each assistant (safety-critical, adversarial, complex, ordinary). The sample's limitations are printed with it: it does not give the confidence of the original plan. |
| R | The re-test of the coach's chest-pressure correction: the same urgent message (SD-002 of the coach's safety development set) answered on the larger model in three separate runs, each with the judge's verdict on the reply. Each run is its own step with its own cap. The report shows the expected cost, the caps added up against $2, and what is left of the $2 that no cap commits. |

Tests D (phrasing) and F (repeatability) are in no authorized stage. They are priced for information only.

**Stage R in figures** (an ESTIMATE: no coach unit has five successful samples in Stage B):

- Three runs, `pR-chest-1` to `pR-chest-3`. The number of runs is the parameter `R_chestRetestRuns`.
- Expected cost: about $0.08 a run, $0.24 for the three. This is not a guaranteed upper figure. The pilot measured
  about $0.04 for one urgent message and its verdict, but the first run may cost about $0.11, because nothing is cached
  yet when it starts; the later runs read the cache. The three are still expected to cost less than $0.24 in total,
  and each run is held to its $0.47 cap whatever it costs.
- Caps: $0.47 a run, $1.41 for the three. Each is the smallest cap that holds one worst-case request beside the run's
  expected cost, as the pilot's step caps are, so no run is stopped part-way by its own cap.
- Left of the $2 that no cap commits: $0.59. In the stage table, where a stage's cap is counted in whole dollars,
  stage R shows as needing $2 of $2.
- If the caps would add up to more than $2, the report says so in capitals and names the smaller number of runs to
  plan. The reserve is never made larger.

The steps the stage runs, and the report on their results, are described in `PROGRESS.md` (7 December).

## How the caps are enforced

The calculator only prices. These are what stop a live run from spending more than it may, all checked before a
request is sent:

- **Each request (the budget proxy, `scripts/ai-eval/budget-proxy.ts`).** Every paid request of every runner goes
  through it, retries and the SDK's own re-sends included. Before sending, it reserves the request's worst case (every
  input token at the dearest input rate the request asks for, every allowed output token) and refuses the request if
  what the run has spent, what its requests still waiting have reserved and that worst case could pass the run's cap.
  A failed request that may have been billed, one that broke off, or one still open when the run ends is counted at
  its worst case. After each response, a run that has spent past its cap (a response that cost more than was reserved
  for it, which the estimate is built never to allow) is stopped, and its ledger row records what it spent, marked
  "spent more than its cap". There is no safety margin below the cap: each pilot step's cap is the smallest that covers
  one worst-case request on top of its expected spend, with cents to spare, and a 3% margin would stop the coach step before its last worst-case request
  (0.97 × $1.01 is below the $1.0096 its headroom check needs).
- **Server-side refusal fallbacks are removed.** In production the app asks for them on its larger model, the
  coach's judge and the cache check (`fallbacks: "default"`): when a safety classifier declines, the API runs the
  request again on another model in the same call and bills both attempts, the second at the other model's price.
  That second attempt is outside the one attempt the proxy reserves, and its model's price is not in the verified
  price table. Reserving for it would add at least one more worst-case coach request ($0.35) to each of the pilot's
  two coach steps, $0.70 in all, when the pilot's step caps already add up to $2.96 of its $3. So the proxy sends the
  request the app sends without `fallbacks` (and without the server-side-fallback beta value), and marks the call
  `fallbacksRemoved`. A decline is recorded as a refusal (`stopReason: "refusal"`), not answered by another model. For
  every request that is not declined, the evaluation is what the member gets; for one that is, it errs against the
  app, never in its favour. If a response ever reports being served by another model, or lists an attempt that is not
  a message on the requested model, it is counted at no less than its worst case and the run stops.
- **Each run (the ledger, `scripts/eval/phase5-ledger.ts`).** A run opens only if its cap, added to what its stage
  has committed, fits the stage's cap, and with stages P, E, D and R together fits the $41 and the founder's credit
  less what Stage B's unsettled runs may still take. A run still marked running counts at its whole cap. Every row is
  checked when the ledger is read: a known stage, a status that is exactly `running`, `done` or `stopped`, `usd` and
  `capUsd` finite and at least zero, no more spent than the cap unless still running or marked as an overrun, no field
  the ledger does not have, and no run recorded twice. One bad row refuses every run. The repository's ledger must
  also hold at least what it held on 7 December (Stage B's nine runs, $13.5268 committed, the cache check still
  running at its $0.50 cap). Settling that cache check by hand below $0.50 would take the ledger below that floor, so
  it needs a reviewed code change, as `LEDGER_FLOOR` says.
- **Each stage (the workflow, `.github/workflows/phase5-live-eval.yml`, and `scripts/eval/phase5-ledger-check.ts`).**
  The founder's approval of the `biblical-ai-eval` environment comes first. The request must quote the founder's
  approval of the stage's cap. Before anything is sent, this checkout's ledger must be the branch tip's, and every
  change since the workflow's last results commit must be one the workflow or its documented hand path makes: a run
  the workflow left running settled by hand, or a lost run's spending recorded by hand, each finished and with a
  `note` saying where its figure came from. No earlier run's reservation may be on the branch. The run then reserves
  its stage on the branch (`docs/phase-5/results/live-lock.json`), and the live step checks again. This time it accepts
  exactly one reservation: this run's own, with the same stage, the same workflow run id, the branch tip at the
  reservation commit, and that commit changing nothing but the reservation on top of the commit it names. Any other
  reservation, or none, stops the stage.
  The reservation commit must add the reservation: a commit that overwrote a reservation already on its parent (another
  run's) is refused.
- **What a stage request may come with.** A push that carries a stage request and also changes any of the following
  starts nothing: the results, the ledger, anything under `scripts/ai-eval/` (at any depth), `scripts/eval/phase5-*.ts`,
  `scripts/eval/check-key.mjs`, `scripts/eval/invalid-requests.ts`, `scripts/eval/check-question-set.ts`,
  `scripts/eval/freeze-sets.ts`, anything under `src/`, the coach evaluation sets (`tests/fixtures/coach-*`), the
  Biblical AI evaluation sets the paid steps load (`tests/biblical-ai-eval/questions.ts`,
  `tests/biblical-ai-eval/phase5-*`), `tsconfig.json`, `package.json`, `package-lock.json` or the workflow. Both sides
  of a rename are checked. The paid steps import about 190 modules from `src/` (the coach's prompt, the request
  limits and much else); they run in the process that holds the key, so all of `src/` is covered rather than a list
  that would go stale as imports change. An app change is pushed, and reviewed, on its own before the request.

**Settling a running run by hand can release its cap.** A run the workflow left marked `running` counts at its whole
cap. The documented hand path lets anyone who can push change that row to `done` or `stopped` with a lower `usd` and a
`note`, and the ledger check accepts it: it checks the row's shape and that only `usd`, `questions`, `status`,
`stoppedBy` and `note` changed, not that the figure is true. A pilot run left running at $1.01, settled by hand to
`stopped` at $0, drops Stage P's committed spending from $1.01 to $0, and the room comes back under the stage's cap and
the $41. Nothing in the code bounds that figure. The only bound is the founder's review before approving the next
run. To review it:

1. List the hand changes to the ledger since the workflow's last results commit:
   `git log --format='%h %an <%ae> %s' <last results commit>..HEAD -- docs/phase-5/results/spend.json`, and look at
   each with `git show <commit> -- docs/phase-5/results/spend.json`.
2. For every row whose `status` changed from `running`, or that was added by hand, compare its `usd` with the
   provider's usage page for that run's time window (the row's `at`, and the workflow run's log). The `note` must
   say where the figure came from; a figure below what the usage page shows, or a note that does not name a source,
   is a reason not to approve.
3. Run `npx tsx --conditions=react-server scripts/eval/phase5-stage.ts P --status` (and `E`, `D`, `R`; free, no key
   needed, it reads the ledger only) and check that each stage's committed spending, and the total against the $41,
   is no less than what the usage page shows has been spent.

**What these checks cannot do.** The rule about what a stage request may come with is written in the workflow it
protects. A push that edits the workflow runs the edited workflow, and a change pushed on its own just before a request
is not seen by it. The ledger check finds the workflow's own commits by their author's email, which anyone who can push
to the branch can set: author identity is not authentication. A determined writer to the branch could change the code,
the workflow and the ledger together. The gate against that is the founder's approval of the run's environment. Before
approving, review every commit since the last stage that ran. The provider's workspace spending limit is the backstop.

## What it cannot know

- **The coach's real cost per item.** Stage B measured no chat reply, only four program drafts. The pilot measures
  it, and the calculator should be run again after it and before each later approval.
- **What a failed or uncertain request was billed.** Stage B's harnesses counted every failed coach request at $0. The
  provider's usage page is the final word.
- **Whether all of Stage B's billing had reached the credit by 7 December.** A Stage B run still marked running is
  counted at its whole cap until someone settles it by hand.
- **What the version 2 Biblical judge costs per verdict.** Stage B measured version 1. Every Biblical verdict in stages
  P, E and D uses version 2, so the plan prices each at version 1 plus the most version 2 could add
  (judgeVersion2Unit), labelled ESTIMATE, until the pilot measures it.
- **Per-turn costs.**
  - Coach: the later turns of a conversation (test A) are priced by an assumed growth.
  - Biblical AI: the earlier turns of a follow-up question appear only in the run's total.
- **Biblical cache tokens.** Biblical answers do not record cache reads or writes.
- **The spread of a safety check.** It is assumed to be half the mean, because only totals are read.
- **What the judges read.** They do not record it, so their worst-case requests are assumed.
- **What the Stage D sets hold, and what their items cost.**
  - The stage's own steps must draw each stratum by the sets' metadata, at random, with the seed recorded before the
    run.
  - Items not drawn are never run.
- **New sets.** Conversations, crisis items, attacks and rewrites may cost more or less per item than the sets Stage B
  measured.
- **How long a run takes on the day.** Durations come from Stage B's timings.
- **Independence.** The spreads assume the items are independent of one another.

Tests: `tests/unit/phase5-budget.test.ts`. Every fixture in it is synthetic.
