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
