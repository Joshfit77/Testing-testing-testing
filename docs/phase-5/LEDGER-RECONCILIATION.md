# Ledger reconciliation, 8 December 2026

Source: `docs/phase-5/results/spend.json` (written only by the evaluation workflow; read here, not changed) and
`scripts/eval/phase5-ledger.ts`. Checked with `scripts/eval/phase5-budget.ts`, which only reads the ledger.

## Spending against the 7 December authorization ($41 total, credit $41.20)

| Stage | Cap | Runs | Actual spend | Source |
| --- | --- | --- | --- | --- |
| P, initial live pilot | $3 | 6, all done | $0.8902 | ledger rows, 7 Dec 19:29 to 19:34 UTC |
| R, emergency retest reserve | $2 | 3, all done | $0.1657 ($0.1058 + $0.0301 + $0.0298) | ledger rows, 8 Dec 17:39 to 17:40 UTC; `STAGE-R-REPORT.md` |
| E, essential evaluations | $23 | none yet | $0 | |
| D, independent validation | $13 | none yet | $0 | |
| **Total** | **$41** | | **$1.0559** | |

The calculator shows Stage R as $0.17 because it rounds each row to the cent; the rows add to $0.1657.

## The open $0.50 row (Stage B, before the authorization)

- Row: stage B, label `pilot`, status `running`, $0, opened 5 December 2026 at 03:48:41 UTC. A `done` pilot row
  ($0.0573) follows one second later. This is the cache check whose failure handling was fixed afterwards: the run
  stopped before it settled its row.
- The ledger counts a run still marked running at its whole cap, so this row holds back $0.50 of the credit.
- **Not settled.** No billing evidence has been seen for it. It stays open at $0.50 until there is evidence;
  `LEDGER_FLOOR` also refuses a hand change that takes Stage B below $13.5268, so settling it needs a reviewed code
  change as well as the evidence.
- **Evidence needed:** the Anthropic Console usage (or cost) page for the evaluation API key, 5 December 2026,
  about 03:45 to 03:55 UTC. If it shows the requests in that window add to about $0.0573 (the done row), the open
  row spent nothing; any amount above that is what the open row spent.

## What remains

- Credit $41.20 − $1.0559 spent − $0.50 held for the open row = **$39.6441**.
- Stage E $23 + Stage D $13 = $36, leaving **$3.6441** of credit unspent if both use their whole caps.
- Against the $41 authorization: $1.0559 + $23 + $13 = $37.0559, inside $41. Stage P's and Stage R's unused cap
  ($2.1098 + $1.8343) is not moved to Stage E or D; their caps stay as authorized.
- Stage D's $13 is preserved. Stage E's cap is $23 (approved 8 December 2026 for Option 2).
- No API credit is bought automatically. If the open row turns out to have spent more than the credit allows for, the
  ledger's own credit check refuses any run whose cap would pass it.

## Addendum, 10 December 2026: the open row and today's ledger

**Today's ledger** (`phase5-stage.ts --budget-check`, nothing sent): committed $20.8272 (P $0.8902, E $8.8480,
D $8.0521, R $0.1657, V $1.6148, N $1.2564). Left of the $41 authorization: **$20.1728**. Left of the credit:
$41.20 − $0.50 (the open row) − $20.8272 = **$19.8728**. The tables above are as of 8 December and are kept as written.

**The open $0.50 row is still open.** It is not settled here and has not been moved, lowered or removed. What the
evidence in this repository shows, for the founder's decision:

- The run's log (Stage B, attempt 3, 5 December): the cache-check step started at 03:48:40 UTC and failed at 03:48:41
  with `400 invalid_request_error`: "Too many strict tools (25). The maximum number of strict tools supported is 20"
  (request id `req_011Chhtu6evgeoRhDFaMCtGk`). The next step is the $0.0573 done row.
- At that commit the cache check sent its request straight through the Anthropic SDK (no budget proxy). The SDK does
  not retry a 400, so exactly one request was sent, and it was rejected while the request was being validated, before
  any model ran.
- A request refused as invalid carries no usage; the project's own budget proxy counts every 4xx as not billed for the
  same reason.

So the evidence points to **$0 spent** by the open row. It is still evidence from logs, not from the provider's billing
page, which is what this document asked for. The founder can close it either way:

1. **Confirm on the usage page** (Anthropic Console, the evaluation key, 5 December 2026 about 03:45 to 03:55 UTC): the
   window should show about $0.0573 and nothing more. Then the row is settled at $0 with that note.
2. **Approve settling it at $0 on the log evidence above.**

Either way settling it is a reviewed change: `LEDGER_FLOOR` refuses a hand change that lowers Stage B, so it is done
in code with the founder's approval recorded in the commit, never by editing the results. Until then it holds $0.50,
and the independent evaluation is priced inside the credit that remains with it held (see
`EVALUATION-PROPOSAL-2026-12.md`).

## Before Stage F, 10 December 2026

No new billing evidence: the provider's usage page cannot be read from this environment, and none has been supplied.
So the open $0.50 row is **still held at its whole cap**. It was not lowered, removed or moved to make room. The
evidence above (one request, rejected with a 400 during validation; no usage) still points to $0 spent.

Stage F (the independent evaluation, `EVALUATION-PROPOSAL-2026-12.md`) is priced to fit with the row held:
caps $19.80 against the $19.8728 of credit left, so it needs nothing from settling the row. The ledger refuses
Stage F outright until the founder's approval is recorded (`POOLED_ALLOCATIONS` is empty), and with the approval it
still holds the open row against the credit (tests/unit/stage-f.test.ts).

To settle the row, the founder can read the Anthropic Console usage page for the evaluation key (5 December 2026,
03:45 to 03:55 UTC) and say what it shows, or approve settling it at $0 on the log evidence. Either is recorded in a
reviewed code change, never by editing the results.

## Addendum, 14 December 2026: after Stage Q, Stage F's caps no longer fit the credit

**Today's ledger** (`phase5-stage.ts --budget-check F --if-approved` and `phase5-budget.ts`, both read only; nothing
sent): Stage Q spent **$0.3584** on 11 December, so the stages under the 7 December authorization have committed
**$21.1856** (P $0.8902, E $8.8480, D $8.0521, R $0.1657, V $1.6148, N $1.2564, Q $0.3584). All 49 ledger rows add to
$34.2124 spent (Stage B $13.0268 of it, before the authorization).

| | Arithmetic | Left |
| --- | --- | --- |
| Of the $41 authorization | $41 − $21.1856 | **$19.8144** |
| Of the $41.20 credit, the open $0.50 row held (what the ledger enforces) | $41.20 − $0.50 − $21.1856 | **$19.5144** |
| Of the credit, if the open row is settled at $0 | $41.20 − $21.1856 | **$20.0144** |

**Stage F (caps $19.80) is refused by the credit check today**: the budget check stops at the crisis step
(`fC-biblical-crisis`, $1.20) with "$40.70 available after the open row; $39.7856 committed+planned". The section
"Before Stage F" above was right on 10 December ($19.80 against $19.8728) and is kept as written; Stage Q has since used
that margin. Against the $41 alone Stage F still fits, by $0.0144.

To run Stage F as priced, one of these is needed, each the founder's decision: settle the open row at $0 from the
provider's usage page (or on the log evidence above), which leaves $20.0144; cut Stage F's caps by at least $0.29; or add
credit and raise the authorization. Nothing was changed here: the row is still held, the caps are unchanged.

**The real balance is not in this repository.** The $41.20 is the figure given on 7 December. The founder's own
live testing in the private preview spends from the same credit (`docs/engineering-handoff/FINANCIAL.md`) and is not
in the ledger, so $19.5144 is an upper bound until the provider's billing page is read.
