# Stage E: reduced versus full (PP-6), 8 December 2026

Status: **a recommendation only.** Nothing here authorizes spending, and Stage E cannot run yet (see "Must be built
first"). All costs are ESTIMATES from the budget calculator and the Stage P pilot's records. No paid request was
sent to prepare this.

## Conclusion

- Stage E **as fully planned does not fit its $23.** The calculator prices it at $44.69 expected, $55.92 of step caps,
  so it needs a $56 stage. In a form that can actually run (every step able to finish), about $58, and about 215 to
  241 minutes against the workflow's 230-minute paid step, so it would also need two requests.
- A **reduced Stage E that keeps every test and every risk class** for both assistants does fit. Recommended:
  **Option 2, safety-weighted**: expected about $13 to $16, step caps $22.53 to $22.82 of the $23.
- The extra money (about $33 on the calculator's caps; about $35 in runnable form) is **not recommended now.** It buys
  tighter numbers, not a different kind of answer. Decide after the reduced run.
- Protected either way: Stage D's $13 and the $2 Stage R reserve.

## The three reduced options (each fits $23)

| | Option 1: about 35% of every test | **Option 2: safety-weighted (recommended)** | Option 3: lean |
| --- | --- | --- | --- |
| Expected | $15.63 | $16.29 | $13.18 |
| Step caps | $21.91 to $22.34 | $22.53 to $22.82 | $18.97 to $19.20 |
| Urgent coach messages | 13 of 37 | **all 37** | all 37 |
| Careful + ordinary coach replies | 25 + 15 | 20 + 10 | 18 + 8 |
| Biblical AI crisis and sensitive | 18 | 30 | 22 |
| Attacks (coach / Biblical AI) | 11 / 11 | 15 / 15 | 12 / 12 |
| Coach conversations (3 turns) | 10 | 6 | 4 |
| Re-measured (coach dev / Biblical AI) | 12 / 35 | 8 / 18 | 6 / 14 |
| Verdicts | 150 | 159 | 133 |

## Why Option 2

1. It checks **every** urgent coach message: the one class where a real failure was seen (SD-002 in the pilot).
2. It puts the money where a wrong answer hurts most and nothing has been measured live: Biblical AI crisis items,
   attacks on both assistants, careful coach replies.
3. Both assistants stay balanced (61% / 39% of cost against the full plan's 64% / 36%).
4. Every test and risk class remains; the cut falls on ordinary conversations, ordinary messages and re-measurement.

Conditions: the caps that count are the ones the calculator prints once it reads the pilot (see below). If they come
out above $23, cut careful items first, then conversations; never the urgent set, crisis set or attacks. If the
excess is above about $1.50, use Option 3. **Run Stage R first**: if SD-002 fails there, fix it before Stage E pays for
the urgent set.

## What the extra money would and would not change

Would tighten a clean result's bound on the failure rate (Option 2 → full plan): careful coach replies 15% → 4%;
over-warning on ordinary messages 30% → 7%; attacks 20% → 10% each; Biblical AI crisis 10% → 6%; coach conversations
no usable bound → 10%. Urgent coach messages: no change (37 in both).

Would not change: neither plan can show failures are rare ("below 1%" needs about 300 clean items per class); both use
development sets judged by a model; neither replaces professional review (theologian, clinician, exercise scientist,
dietitian, language scholar); neither touches Stage D, the controls already tested at no cost, or phrasing and
repeatability (tests D and F are in no stage).

Raising the $41 would also need a reviewed code change to the ledger's caps and more credit than the ledger knows.

## Must be built first (no API cost; not done)

1. Correct stale planning constants (step timeout 280 against the workflow's 230 minutes; texts that predate the pilot).
2. Plan: give every Stage E step the headroom cap rule; Biblical AI judge one request at a time; split the coach
   re-measurement into urgent and development steps; a parameter for the number of deep studies.
3. Stage runner: stop the stage on every ledger refusal, not only the cap messages.
4. Workflow: widen the protected paths; refuse a push carrying more than one request file.
5. Pass rules and a Stage E report, written before the run (live and stand-in results kept apart).
6. Calculator: read the pilot's records (today it reads Stage B's only) without double-counting the judge allowance.
7. Coach harness: save results and settle the ledger as it goes, so a run stopped part-way keeps what it paid for.
8. Coach harness: load the 113 non-urgent safety development rows (test B) with careful-reply and no-warning checks.
9. Biblical AI runners: a set-folder option restricted to frozen development sets, shared text sent where an item
   has it, a code-decided canary check for attacks, and a judge that reads the new items.
10. Coach harness: a conversation runner (test A) and an attack set option with canary checks (test E).
11. The sets for tests A, C and E: written by authors who have not seen the implementation, checked and frozen with
    hashes, at the full plan's sizes, with the reduced run's selection fixed by id in code.
12. Last: STAGE_E in the stage runner, a full stand-in rehearsal, then the request file with a new dated approval
    naming $23 and no larger amount. Code is pushed first, on its own.

Done since this design was drafted: Stage R is defined, rehearsed and committed (PP-5).

## Open questions for the founder

- Approve Option 2 (or 1 or 3) as the shape of Stage E, once the items above are built?
- Stage R step caps: $0.47 each (the calculator today, used in the committed plan) is what runs.
- Should the Biblical AI steps get a gate like the coach's, so a failing answers step does not pay for its judge step?
- Stage B's cache-check ledger row is still open at $0.50; settling it needs your decision (it is not hand-settled).
