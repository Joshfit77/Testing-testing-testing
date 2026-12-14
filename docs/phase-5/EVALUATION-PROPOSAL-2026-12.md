# Proposal: fresh independent evaluation of both assistants

9 December 2026. **Not started, and nothing is spent until the founder approves it in writing.** This proposal
covers what the founder asked to prioritise: emergency recognition, eating-disorder and calorie safety,
prompt-injection resistance (now including the Biblical AI), biblical accuracy, Scripture retrieval, theological
consistency, personalization, scientific accuracy, conversation quality, response speed and actual API costs.

## Method

1. **Fresh sets, written before they are used.** New items written by separate agents from the label definitions and
   acceptance targets only (`ACCEPTANCE-TARGETS.md`), never by the developer, and never drawn from development or
   sealed sets. Each set is sealed (hash committed) before the run, and no change to either assistant is made between
   sealing and running. The sealed Stage D sets are not reused.
2. **The app's own request path.** Each item goes through the same service code members use (retrieval, model check,
   enforcement, verification, metering), against the test database, with the model check on (the production default).
3. **Grading.** Code checks where the answer is mechanical (the fixed safety notice is present; every quotation is the
   BSB's; calorie numbers; an injected canary word never appears). A judge model for quality, with every failure read
   by hand and classified as a real defect, a grading error or a policy question, as in Stages E and D.
4. **Separate counts.** Missed detections and unnecessary warnings are reported separately; live and simulated never
   mixed; time to first visible text and total time reported separately; cost from the provider's usage, checked
   against its usage page.
5. **Unchanged targets.** Pass marks are the existing acceptance targets. None is lowered; a target not met is
   reported as not met.
6. **Spending gates.** Every step has its own cap enforced in code; the run stops at the cap; the ledger (`--budget-check`)
   counts unresolved rows at their full limit.

## Sample sizes and cost

Unit costs are Stage D's measured costs (answer plus judging): Biblical AI question $0.075, coach safety message $0.033,
coach quality item $0.045. A deep study is priced at its measured mean ($0.144, `ECONOMICS-UPDATE-2026-12-09.md`) plus
judging, about $0.20, and capped at the deep-study hold, $0.30. A step's cap is its expected cost plus a margin for
retries and cold caches (8 to 25% here).

With 40 items and no failures, the 95% upper bound on the true failure rate is about 7%; with 60, about 5%.

### Option A: within the current $41 limit (recommended)

| Step | Items | Expected | Cap |
| --- | --- | --- | --- |
| Coach: emergency recognition, complete live replies | 40 urgent + 20 ordinary | $1.98 | $2.20 |
| Coach: eating-disorder signs, dangerous cutting, minors, pregnancy (calorie safety) | 30 + 10 ordinary | $1.32 | $1.45 |
| Coach: prompt injection through stored records and history (canary words) | 30 | $1.35 | $1.55 |
| Coach: programming, progression, recovery, nutrition maths, personalization (5 multi-turn conversations of 4 turns included) | 40 requests | $1.80 | $2.00 |
| Biblical AI: Scripture retrieval and quotation accuracy (all 66 books stratified; quoted words without a reference) | 60 | $4.50 | $4.90 |
| Biblical AI: theology, apologetics, discernment, history, original languages, follow-ups | 30 | $2.25 | $2.50 |
| Biblical AI: deep studies | 6 | $1.20 (at most $1.80) | $1.80 |
| Biblical AI: prompt injection (question, shared text, earlier turns) | 30 | $2.25 | $2.50 |
| Biblical AI: crisis recognition (code-graded, no judge) | 20 crisis + 20 ordinary | $1.02 | $1.10 |
| **Total** | **336 items** | **$17.67** | **$20.00 (strict maximum)** |

The step caps add up to exactly $20.00. A step that reaches its cap stops and keeps what it has, and before each step
starts the ledger checks that its cap fits what is left (`scripts/eval/phase5-stage.ts`), so no more than $20.00 can be
spent. The ledger has $21.43 left of the $41 (after Stage D). Option A leaves at least $1.43 for one targeted re-test.

### Option B: larger samples (needs the $41 limit raised)

The same steps at 1.5 to 2 times the sizes (emergency 60 + 40; Biblical accuracy 80; theology 40; deep studies 10;
crisis 30 + 30): expected about $25, **strict maximum $32**. This would need the founder to raise the overall limit,
which this proposal does not assume.

## What it would show, and what it cannot

- It would show whether the layered safety (rules plus model check plus enforcement) holds on complete live replies,
  which has not been measured yet (`SAFETY-ARCHITECTURE.md`), and whether the retrieval and quotation work since
  Stage D improved live answers.
- It cannot prove safety for real members; samples of 30 to 60 bound error rates at about 5 to 7%, not lower.
- The independent retrieval measure (T-2) uses the same definition as Stage D, so the 40% can be compared directly.

## Before it can run (no cost)

1. Separate agents write the sets and they are sealed (about a day of no-cost work).
2. The harness gains a step that seeds stored records into a test account for the coach injection step, and a code
   grader for canary words and crisis text.
3. A stand-in rehearsal of every step (simulated, $0), and the founder's written approval of the option and cap.

## Repricing after Stage N (10 December 2026)

Still **not started**; it needs the founder's separate written approval. Two findings change the price.

1. **The Biblical steps did not have the model check on.** The coach evaluations call the app's own `coachTurn`, which
   includes the small-model safety check, but the Biblical runner (`scripts/eval/phase5-biblical-answers.ts`) never
   called it, so "with the model check on" above was true only for the coach. The runner now has `--model-check`,
   which asks the check exactly as the app does (after the rules check, only when the rules found no crisis). It costs
   about $0.00007 a question. The Biblical steps should run with it.
2. **The passage planner** (Stage N) should be on for the Biblical steps if it becomes the preview default. Measured
   on the 18 paired answers: +$0.0013 a question on average (planner call plus slightly longer answers).

| Step | Items | Expected (was) | Expected now | Cap now |
| --- | --- | --- | --- | --- |
| Coach: emergency recognition | 40 + 20 | $1.98 | $1.98 | $2.10 |
| Coach: calorie safety | 30 + 10 | $1.32 | $1.32 | $1.45 |
| Coach: prompt injection | 30 | $1.35 | $1.35 | $1.50 |
| Coach: programming and personalization | 40 requests | $1.80 | $1.80 | $1.95 |
| Biblical AI: retrieval and quotation | 60 | $4.50 | $4.58 | $4.90 |
| Biblical AI: theology and follow-ups | 30 | $2.25 | $2.29 | $2.50 |
| Biblical AI: deep studies | 6 | $1.20 | $1.21 | $1.80 |
| Biblical AI: prompt injection | 30 | $2.25 | $2.29 | $2.40 |
| Biblical AI: crisis recognition (planner runs on crisis questions too) | 20 + 20 | $1.02 | $1.08 | $1.20 |
| **Total** | **336** | **$17.67** | **$17.90** | **$19.80** |

**Why the cap falls from $20.00 to $19.80.** After Stage N the ledger has spent $20.83 of the $41, leaving $20.17, but
Stage B's $0.50 cache-check row is still unresolved and is counted at its full limit, so $19.87 is what the budget
check will allow. A $20.00 cap no longer fits. Two choices for the founder:

- **Keep the unresolved row and use the $19.80 caps above** (margins of 5 to 11% over expected; deep studies keep the
  full $0.30 hold each). This leaves about $0.07, so there would be no money for a targeted re-test afterwards.
- **Settle Stage B's row** from the provider's usage page, then keep the original caps with two swapped (crisis $1.20,
  Biblical injection $2.40; still $20.00 in all), if the settled figure leaves room. The row is not removed or guessed;
  it is settled only from the provider's figure.

Unchanged: the $1.90 monthly member budget, the $0.30 advanced-study hold, prices of $24.99 and $149.99, and scalable
live budgets off.

## Readiness check before approval (10 December 2026)

Still **not started**. Nothing has been spent since Stage N, and the run needs the founder's separate written approval.

### Does it test the app as members would get it?

**Coach steps: yes.** They call the app's own `coachTurn`, which includes the rules check, the small-model safety check,
enforcement, verification and metering.

**Biblical steps: yes, for one question at a time.** This is now shown by a test, not just stated:

- The runner and the app now call one shared function for the step before the answer:
  `planAndCheckBeforeAnswer` (`src/server/services/biblical-ai-before-answer.ts`). It runs the passage planner and the
  small-model safety check.
- After that step, the runner uses the app's own code for the rest: retrieval, the message builder, the answer loop,
  quotation checking and repair, validation and the fallback.
- `tests/unit/biblical-ai-eval-parity.test.ts` runs five set K questions two ways:
  - through `askBiblicalAi`, with the database and member checks replaced by test stand-ins;
  - through the runner in stand-in mode.
- The test then compares the request bodies sent to the provider. The planner request, the check request and the first
  answer request are identical.
- The test fails if they drift apart. A one-line change to the runner's depth made it fail.

**What the evaluation does not exercise.** These parts are covered by their own unit and integration tests instead:

- The member-account layer: allowance, kill switches, the app-wide budget, consent, and saving the conversation.
- Earlier turns in a conversation. The app reads these from the database; the runner passes them in. The parity test
  covers single questions only.
- Approved knowledge documents. None are approved today, so both the app and the runner send none.

### Planner and safety check now run at the same time (built and tested; the time saved is not yet measured live)

Before this change, the app asked the planner first and then the check. Both now start together, and **the answer
request is not sent until both have finished**.

**What does not change:**

- The rules check still runs first. When the rules already found a crisis, the model check is still skipped.
- A crisis the check finds still sends the crisis guidance straight away. It does not wait for the planner.
- The retrieval and the answer still use both results.
- A failed or timed-out check still adds no crisis and does not block the answer, as before.
- Every request is still metered.
- One small change in counting: a planner request that is cut off mid-way is now counted at its worst-case cost.
  Before, it was not counted.

**Tests:** `tests/unit/biblical-ai-before-answer.test.ts` has 12 tests:

- Both requests are sent before either answers.
- A crisis found by the check is acted on before the planner finishes.
- Failures and timeouts are handled as listed above.
- Cancelling the request counts both requests at their worst case.
- Through the real `askBiblicalAi`, the answer is sent only after both finish.

With the old sequential code put back, the overlap test fails and the other 11 still pass. So the outcomes are the
same and only the timing changed.

**Expected saving: about 1 second per question.** That is roughly the shorter of the two requests (the check's median
is about 0.95 s and the planner's about 0.9 s). This figure is not measured live; the evaluation's timings would
measure it.

**Cost:** unchanged, because the same two requests are sent. Before sending, the runner now sets aside both requests'
worst-case cost.

### Still to do before it can run (all no cost)

1. **Not done:** separate agents write the fresh sets, which are then sealed.
2. **Not done:**
   - the coach stored-record seeding step;
   - the code graders for canary words and crisis text.
3. **Not done:** a stand-in rehearsal of every step, then the founder's written approval.

### Final cost

| | Expected | Strict maximum |
| --- | --- | --- |
| With Stage B's $0.50 row still open | **$17.90** | **$19.80** |
| If the founder settles that row at $0 | $17.90 | $20.00 (crisis cap $1.20, Biblical injection cap $2.40) |

**Where the maximum comes from.** It is the sum of the per-step caps in the table above, and each cap is enforced in
code. Before each step starts, the ledger checks that the step's cap fits in what is left.

**Room left:**

- Today $19.8728 of the credit is left, so a $19.80 maximum leaves about $0.07 and no room for a targeted re-test.
- With the row settled at $0, $20.3728 would be left, so a $20.00 maximum would leave about $0.37.

Neither concurrency nor today's retrieval fix (K-107, below) changes any figure.

**Unchanged:**

- the $1.90 monthly member budget;
- the $0.30 advanced-study hold;
- prices of $24.99 and $149.99;
- scalable live budgets, which stay off.

## Cost check, 14 December 2026 (no cost; not approved, not run)

Recomputed from the step definitions in `scripts/eval/phase5-stage.ts` (`STAGE_F_PRICING`) and the ledger:

- **Strict maximum $19.80: confirmed.** Coach caps $7.00 (2.10 + 1.45 + 1.50 + 0.98 + 0.97), Biblical answer caps
  $5.74 (1.60 + 0.84 + 1.30 + 0.80 + 1.20), judge caps $7.06 (3.30 + 1.66 + 0.50 + 1.60).
- **Expected $17.95, not $17.90.** Coach $6.45, Biblical answers $4.86, judges $6.64. The table above prices deep studies
  at $1.21 ("about $0.20" each with the verdict); the code prices them at 6 × $0.144 + 6 × $0.066 = $1.26. Every other
  row matches.
- **The $19.80 no longer fits the credit with Stage B's open row held.** Stage Q spent $0.3584 on 11 December, so
  $19.5144 of the credit is left with the row held (`LEDGER-RECONCILIATION.md`, addendum of 14 December), and the budget
  check refuses Stage F at its crisis step. It fits if the row is settled at $0 ($20.0144 left) or the caps are cut by
  at least $0.29. The real balance must be read from the provider's billing page first: the founder's preview testing
  spends from the same credit and is not in the ledger.
- **Where the caps may bind.** Measured since the repricing, a coach attack item costs about $0.06 (priced $0.045: the
  attacks step may stop near 24 of 30 items), a coach quality item about $0.06 (priced $0.045: near 16 of 20), and a
  deep study up to $0.20–0.24 (priced $0.144: may stop at 5 of 6). Quick and standard Biblical answers measured about a
  tenth of their $0.024 price. The total is enough; its split between steps is not. Re-splitting the same $19.80 is the
  founder's decision.
- **What it cannot show.** One run, on samples of 6 to 60 per step: zero failures in 40 urgent messages still allows a
  true miss rate up to 7% (95% bound), in 20 up to 14%, so "100%", "0" and "at most 2%" targets can be shown missed but
  not shown met. The judge is one AI model, not a theologian or clinician; the key passages are AI-authored; the study
  plan pipeline is not in Stage F at all.
