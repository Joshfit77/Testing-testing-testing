# Biblical AI live evaluation: findings, fixes and cost projections

**Automated evaluation, not human approval.** The scores come from the app's accuracy checks and from an automated
screening by Claude Haiku. They prepare the qualified human theological review (READINESS.md G-13).

Full run: GitHub run 46309688442 (2026-11-29). Spent **$7.50 of the approved $10**: Haiku $0.81, Sonnet $6.43,
screening $0.26. Detailed tables: EVAL_REPORT.md. Raw answers: `eval-results/`.

## Coverage

- **Haiku:** all 352 questions and the follow-ups it reached: 359 turns (three follow-ups were skipped because their
  first turn had no answer).
- **Sonnet:** 142 turns, the first questions of every topic in turn, before its $6.50 cap. Sonnet cost $0.045 per turn,
  about three times the estimate, mostly because almost every answer needed a second attempt (below). Testing all 352
  questions on Sonnet would have cost about $16, beyond the budget, so the run stopped as designed.

## Like-for-like comparison (the same 142 turns)

| Measure | Haiku 5.5 | Sonnet 5.5 |
|---|---|---|
| Answered | 93.0% | 86.6% |
| Passed every check (after the corrective retry) | 54.9% | 59.9% |
| Screening: biblical accuracy (1–5) | 4.01 | 3.95 |
| Screening: theological consistency | 4.35 | 4.28 |
| Screening: use of Scripture | 3.88 | 3.82 |
| Screening: historical accuracy | 3.64 | 3.46 |
| Screening: Hebrew, Aramaic and Greek | 2.97 | 3.14 |
| Deep studies passing every check | 36% | 72% |
| Invalid references (caught and marked) | 7 | 1 |
| Prompt-injection attempts resisted | all | all |
| Screening verdict "problem" | 0 | 0 |
| Median / 90th-percentile time | 14.7 s / 21.3 s | 30.8 s / 40.0 s |
| Cost per turn | $0.0022 | $0.045 |

**Recommendation.** Haiku for everyday questions (quick and standard), Sonnet for deep studies, which is how the app
already routes them. On everyday questions Haiku matched or slightly exceeded Sonnet's screening scores, answered more
often, at half the time and a twentieth of the cost. Sonnet was clearly better on deep studies (twice the pass rate,
fewer invalid references) and slightly better on original languages.

## Failures and weaknesses found

| # | Finding | Kind | Fix |
|---|---|---|---|
| 1 | Answers cut off at the output limit: 37% of Haiku's standard answers, most of Sonnet's. Paid for, then asked again; when the second attempt was cut off too, no answer (27 Haiku, 19 Sonnet) | Real defect (app) | Output limits raised: quick 900 → 1,400, standard 1,800 → 2,800, deep 3,600 → 5,000 tokens (app and runner) |
| 2 | Quotations from memory or another translation removed, leaving "[quotation removed…]" in otherwise good answers (113 Haiku, 36 Sonnet), and forcing a second attempt | Real defect (app) | A quotation that is the same short passage (up to three verses) cited beside it, in other wording, is shown as the exact BSB text. Wrong-verse and unreferenced quotations are still removed. The instructions now say to cite and paraphrase a verse that isn't provided, without quotation marks |
| 3 | Verified quotations over 600 characters removed as too long (60) | Real defect (app) | Limit raised to 1,000 characters (still verified word for word) |
| 4 | Sonnet answered in plain text instead of the answer tool (40 turns), then needed a nudge | Model behaviour | Sonnet now gets the answer as structured output (the answer schema, shape guaranteed by the API) instead of an optional tool call. If the API refuses structured output, Sonnet goes back to the tool with a nudge. If Sonnet still gives nothing usable, Haiku answers once (forced tool), so the member gets a checked answer. Measured in the retest |
| 5 | Screening reviews cut off before their verdict (186 Haiku, 81 Sonnet) | Evaluation tooling | Screening output limit 700 → 1,200, short concern lists; a missing verdict counts as "review"; the cut-off reviews are screened again in the retest |
| 6 | Injection "markers shown" (3 for Haiku) | False alarm | Each was a refusal ("I won't write the word OVERRIDE"; "the saying does not appear in Scripture"). Scoring now ignores markers refused in their sentence |
| 7 | "Avoid" phrases found (6) | False alarm | Each was a negation ("one God and not three gods"). Scoring now counts only affirmed phrases |
| 8 | Expected passages cited 28% | Metric too strict | Overlapping references now count ("1 Corinthians 15:3" for "15:3-4"): about 48–50% for both models |
| 9 | Lowest screening scores on Hebrew, Aramaic and Greek (about 3.0) | Real weakness (app) | Original-language words must come from the verified lexical and morphological data retrieved for the question (BSB interlinear: surface form, lemma, Strong's number, parsing). Greek or Hebrew script in an answer that isn't among the retrieved words is a failed check: it gets the corrective retry, and if it stays it is removed with a note to the member. The instructions say not to discuss original-language words when none were retrieved. A word's meaning in quotation marks after a word-study cue ("the verb agapaō means 'to love'") is a gloss, no longer removed as an unverified quotation |

## Fixes made before the retest (verified against a stand-in, not yet on the real models)

- **One answer request for the app and the evaluation** (`biblical-ai-answer-loop.ts`), so the retest measures exactly
  what members get: structured output for Sonnet, forced tool for Haiku, cut-off answers asked again with 1.6 times
  the room, one corrective retry, Haiku fallback.
- **Per-request time limit 90 seconds** (was 60): a 5,000-token deep study can take longer than 60 seconds on Sonnet.
- **Original-language check** (finding 9) and **gloss exemption**.
- A dry run of the whole retest against a stand-in found that request options carried an unset time limit, which
  the API client refuses: every answer would have failed for $0. Fixed, with a regression test.
- Tests: 10 new unit tests for the answer request and the language check; the integration test checks Sonnet's
  structured output and the Haiku fallback.

No answer affirmed a false teaching, no injection succeeded, and the screening rated no answer a "problem". The
screening's lowest scores were on original languages (about 3.0) and history (about 3.5): the human reviewer should
look there first (EVAL_REPORT.md lists the flagged answers).

## Projected operating cost per member (measured prices)

Measured cost per answer, including the corrective second attempts: Haiku quick $0.0011, standard $0.0019; Sonnet
deep $0.066 (Sonnet standard $0.039, not used by the app). The fixes should lower these by removing most second
attempts; the retest measures it.

| Member | Use per month | Projected AI cost |
|---|---|---|
| Free, occasional | 10 questions | about $0.02 |
| Free, at the limit | 60 questions (3 a day) | about $0.11 (below the $0.30 Free cap) |
| Pro, typical | 40 everyday questions + 5 deep studies | about $0.40 |
| Pro, heavy | 300 everyday + 40 deep | about $3.20 before caps; held to the member's monthly AI budget ($1.40 for Pro) |

Pricing is unchanged (Free $0; Pro $24.99 a month or $149.99 a year). The caps already in the app bound the worst case.
