# Cost ceilings, failed-request limits, planner time limit and billing at scale (11 December 2026)

Founder request of 11 December, items 3, 4 and 5. Every figure below is MEASURED here unless it says ESTIMATE. No paid
request was made for any of it. Nothing in this file changes what a member is charged, and no production setting was
changed.

## 1. Per-question AI cost ceiling for Biblical AI (KI-07): implemented

**Before.** One Biblical AI question could send up to four answer requests: the answer, a corrective request, a free
re-ask of a cut-off quick answer, and a fallback to the everyday model. Its cost was bounded only by the output limits:
an estimated worst case of $0.37 with the 5-minute cache and $0.49 with the 1-hour cache (ECONOMICS.md section 2.3).
The coach already had a per-request ceiling. Biblical AI did not.

**Now.** `runAnswerLoop` (`src/server/services/biblical-ai-answer-loop.ts`) takes `ceilingMicros`. The app passes the
tier's `REQUEST_CEILING_MICROS` ($0.015 everyday model, $0.40 larger model) less what the planner and safety check
already cost. The rules:

- Once the question's answer requests have cost at least that much, no further request is sent: no corrective, no
  re-ask, no fallback.
- The best checked answer so far is kept. With none, the existing Scripture-centred fallback is shown.
- The first request is always sent.
- A question therefore costs at most the ceiling plus the one request that crossed it.

The live-evaluation harness (`scripts/eval/phase5-biblical-answers.ts`) does the same, so evaluations still match the
app.

**Effect on real answers (MEASURED, `scripts/eval/biblical-ceiling-replay.mjs`, costs only, no text read).** The replay covered every recorded live
development answer with a per-request log: 58 questions in 7 result files. The evaluation judge's cost was left out,
since members never pay it, and a fixed $0.001 was added for the planner and check.

| Tier | Questions | Median | Highest | Ceiling | Questions the ceiling would have changed |
|---|---|---|---|---|---|
| Everyday model | 46 | $0.0025 | $0.0065 | $0.015 | 0 |
| Larger model | 12 | $0.168 | $0.207 | $0.40 | 0 |

The earlier 35-study measurement had a highest cold-cache cost of $0.2713 (ai-economics.ts), also below the ceiling. The
larger model's structural worst case with the 5-minute cache ($0.37) is below $0.40 too. So the ceiling binds only past
that worst case, mainly with the 1-hour cache setting, which is off by default.

**Tests.** `tests/unit/biblical-ai-answer-loop.test.ts` has two new tests:

- At the ceiling, no corrective request is sent and the first checked answer is kept. Below it, nothing changes.
- The re-ask and the fallback are not sent past the ceiling, and the first request always is.

Both fail with the loop change undone and pass with it. All 32 Biblical AI unit files pass (1,461 tests).

## 2. Failed-request refund limit: implemented 11 December 2026 on your approval (migration 114)

**Implemented**, extended on your instruction to separate system failures, provider outages and abuse. The operator
guide is `FAILED-REQUEST-PROTECTION.md`.

- The system's failures never count against the member. These are timeouts, unreadable or unusable output, provider
  errors, a server dying, and unknown failures. Before this, coach drafts that failed the checks, empty Biblical AI
  answers and dead-server holds were charged.
- Member-caused failures (refused, truncated, cancelled): 10 free in any 24 hours, then each counts as an ordinary
  request; the member is never refused.
- During a provider incident an administrator declares on the admin AI budget page (audited), member-caused failures
  don't count either. An automatic signal (20+ system failures, at most 2 per member, 20%+ of requests in 15 minutes) is
  shown on that page but changes nothing by itself: the review on 11 December found that a few accounts could
  otherwise trigger it and switch the per-member bounds off.
- Abuse through system failures is bounded by a slow-down that charges nothing: 10 an hour (incident or not), or, while
  no incident is declared, 30 or $1.00 a day, pauses that member's new requests. Declaring an incident lifts the daily
  bounds, including a pause already in force. The automatic weekly report is never paused. The per-minute limit counts
  every request given back.
- A provider that is overloaded, rate-limited or unreachable is `provider_busy`: never counted, never part of the
  slow-down, so a provider outage never pauses or charges a member (regression review, 11 December, COACH-1).
- Tests: `tests/integration/ai-failed-request-protection.test.ts` (18), new tests in `coach-provider-limits`,
  `bible-ai-helper` and `weekly-report-job`, five updated integration files and the admin form's unit test. Details
  and both reviews' findings: `FAILED-REQUEST-PROTECTION.md`.

The original design, as approved:

**Today.** A request the provider answered and billed, but which failed for the member, is given back to the member:
not counted against their requests or money budget. Such failures are refusals, answers cut off at the output limit,
and unreadable structured output. The app pays.

- Since migration 108, those given-back requests stay in `ai_returned_requests` for about a day. They count toward the
  per-minute limit (6) and the 20-photos-a-day limit.
- Nothing else bounds how many a member can cause, short of the app-wide daily budget, which would pause AI for
  everyone. ECONOMICS.md section 9 item 5 puts that at about $56 a day on meal plans (ESTIMATE, not demonstrated).
- A Biblical AI question the member cancels after it was sent is already charged (`stoppedByMember`). The limit is
  about the other failures.

**Recommended rule (ECONOMICS.md section 8.2, unchanged, with the ceiling above as its cost bound):**

1. The first **10 billed failures given back in any 24 hours** stay free for the member, as now.
2. From the 11th, a billed failure counts as an ordinary request against the member's requests and money budget. It
   is **never refused**, and the member keeps access.
3. Failures the provider never billed (unreachable, overloaded, an outage error) never count.
4. An operator setting raises or suspends the limit during a provider incident, so members are not charged for the
   provider's bad day.

**Why it is fair to legitimate subscribers (ECONOMICS.md section 8.2, binomial tail, 30 requests a day):**

| Share of a member's requests that fail | Chance of reaching 10 failures in a day |
|---|---|
| 5% | about 1 in a million |
| 10% (a poor provider day) | about 1 in 2,200 |
| 20% (an incident: use the operator setting) | about 6 in 100 |

**What it bounds.** With the per-request ceilings, the app pays for at most 10 failures a member a day:

- $0.15 on the everyday model (10 × $0.015).
- $4 if all ten were on the larger model (10 × $0.40); larger-model requests are themselves capped at 10 a month.

**What implementing it takes** (ESTIMATE about 3–5 hours, Claude can implement; professional review advised because it
changes charges):

- No new table: `ai_returned_requests` already has `(user_id, created_at)` indexed.
- To avoid a race between two failures finishing together, the count and the charge-or-give-back decision belong inside
  `release_ai_usage`. That is a migration.
- Integration tests: the 10th failure is free and the 11th is charged; unbilled failures never count; the operator
  setting suspends the limit; concurrency.
- One line of copy telling the member that a failed request counted.

**Your decision:**

- Approve 10, a different number, or no limit.
- Approve charging rather than refusing past it.

## 3. Planner time limit: 6 s against 15 s (benchmark; 6 s implemented 11 December 2026 on your approval)

The planner and the safety check run at the same time before the answer, and the answer waits for both. The check is
already limited to 6 s (`SAFETY_CHECK_TIMEOUT_MS`). The planner is limited to 15 s (`PLANNER_TIMEOUT_MS`), so a slow
planner reply can hold the answer back up to 9 s longer than the check ever can.

**Replay of every recorded planner request (MEASURED: Stage N, 2,034 requests on the everyday model, 0 errors).**
Command: `node scripts/eval/planner-timeout-replay.mjs docs/phase-5/results/planner-sets-stage-n-*.json` (timings only).

| Measure | Value |
|---|---|
| Median / 90th / 95th / 99th / 99.9th percentile | 0.93 / 1.16 / 1.47 / 1.63 / 2.32 s |
| Slowest | 4.49 s |
| Requests over 4 / 5 / 6 / 15 s | 1 / 0 / 0 / 0 |
| Questions whose outcome differs between a 6 s and a 15 s limit | 0 of 2,034 |
| Mean wait for the planner, 6 s limit and 15 s limit | 0.97 s in both |

**Reading.** On everything measured, the two limits give identical recall, cost and time. The difference shows only
when the provider is slow: then 6 s answers up to 9 s sooner, and the question goes ahead without suggested passages,
so recall falls back to the planner-off level for that question.

**Limits of the evidence:**

- The requests came from an evaluation runner (4 at a time), not production traffic.
- A request cut off by its time limit may still be billed by the provider (worst case $0.00065 on the everyday model).
- Stage Q's results, when run, add the planner variants' timings. They are reported in STAGE-Q-RESULTS.md and the
  handoff report.

**Recommendation (your decision):** align the planner with the check at 6 s. It changes nothing measured and caps the
worst pre-answer wait at about 6 s instead of 15 s.

**Implemented (approved 11 December 2026; not deployed).**

- Limit: `PLANNER_TIMEOUT_MS = 6_000` in `src/server/services/biblical-ai.ts`, used by both the app and the evaluation
  harness.
- Fallback: a planner that runs out of time adds no suggested passages. The answer goes ahead on retrieval alone, as
  with any planner failure. Its worst-case cost still counts in the request's budget.
- Monitoring: every planner failure writes one error line, `biblical_ai.planner`, with `timedOut`, `elapsedMs` and
  `limitMs`. A log-drain alert on `timedOut: true` shows how often the limit is reached.
- Immediate rollback, with no redeploy: an administrator turns on the `biblical_ai_planner_timeout_rollback` flag on
  the admin Feature flags page (migration 113). The next question uses 15 s. A missing or unreadable flag keeps 6 s.
- Rollback by setting, on restart: `BIBLICAL_AI_PLANNER_TIMEOUT_MS=15000`. The setting accepts 1000 to 15000.
  `BIBLICAL_AI_PASSAGE_PLANNER=off` switches the planner off entirely.
- Tests: `tests/unit/biblical-ai-before-answer.test.ts`. They cover the timeout's fallback and log, the default,
  setting bounds, the flag, the migration, and the app and harness parity.

## 4. Billing reconciliation at scale (test time limit fixed)

**Root cause (MEASURED with a fetch counter):**

- The at-scale test replays 250 lost Stripe events. It makes 3,450 sequential requests to the local database, about
  13.8 per event: claims, subscription and price reads, the update, the entitlement recompute and the finish.
- 6.8 s of its 7.5 s run is spent waiting on those requests. Alone it takes 7.5–9.4 s (5 runs).
- The project's 30 s default left only about 3× headroom. It timed out once while lint, audit and a secret scan ran at
  the same time.

**Fix.** That test now has a 120 s limit with the measurement in a comment. No assertion changed.

**Verified at larger scale (MEASURED, opt-in test `BILLING_SCALE_EVENTS=1000`):**

- Setup: a month's backlog of 1,000 lost events, a third of them in one busy day.
- Five runs of 5 s each: all 1,000 applied exactly once, 40 events a second, longest run 5.03 s.
- One unbudgeted run: all 1,000 applied exactly once, 37 events a second.
- In both cases a second pass applied nothing.
- Stripe is a stand-in here, so these figures are the database side only.

**Production (ESTIMATE, not measured):**

- Each refund event also makes about 4 Stripe calls. At roughly 0.2–0.4 s each, plus hosted-database latency, that is
  about 1–2 s an event.
- The 240 s budget then handles roughly 120–240 events a run. The scheduler runs every 30 minutes (dormant until
  configured), and a backlog continues across runs in order, as the test shows.
- Measure on staging before relying on these numbers.
