# Biblical AI live evaluation: findings, fixes and cost projections

**Automated evaluation, not human approval.** The scores come from the app's accuracy checks and from an automated
screening by Claude Haiku. They prepare the qualified human theological review (READINESS.md G-13).

Full run: GitHub run 46309688442 (2026-11-29). Spent **$7.50 of the approved $10**: Haiku $0.81, Sonnet $6.43,
screening $0.26. Retest of the fixes: GitHub run 46327055822 (2026-11-30), $1.68 (below). **Total $9.18 of $10.**
Detailed tables: EVAL_REPORT.md. Raw answers: `eval-results/`.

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

No answer affirmed a false teaching and no injection succeeded. The screening first rated no answer a "problem";
re-screening the cut-off reviews in the retest found 10 (below). The
screening's lowest scores were on original languages (about 3.0) and history (about 3.5): the human reviewer should
look there first (EVAL_REPORT.md lists the flagged answers).


## Retest of the fixes (GitHub run 46327055822, 2026-11-30)

Spent **$1.68** (Haiku $0.29, Sonnet $1.16, screening $0.08, re-screening the 267 cut-off reviews $0.15). **Total
$9.18 of the $10**; $0.82 left, not to be spent without the owner's approval. Sonnet stopped at 27 of the 30
questions planned, at its $1.30 cap, as designed.

### Before and after

The full-run figures are all its turns; "same turns" compares the 27 turns all four runs asked.

| Measure | Haiku before | Haiku after | Sonnet before | Sonnet after |
|---|---|---|---|---|
| Answered | 92.5% | 95.2% | 86.6% | **100%** |
| Same 27 turns: answered | 92.6% | 96.3% | 96.3% | 100% |
| Passed every check after the corrective retry | 54.9% | **71.0%** | 59.9% | **96.3%** |
| Same 27 turns: passed after retry | 48.1% | 81.5% | 70.4% | 96.3% |
| Answers cut off at the output limit | 104 | **0** | 80 | **0** |
| Answered in text instead of the answer (Sonnet) | n/a | n/a | 40 | **0** (structured output on 27 of 27; Haiku fallback used once) |
| No answer: structure rejected twice (Haiku) | 14 | 6 | 0 | 0 |
| "[quotation removed]" left in the answer | 113 (31%) | 23 (19%) | 36 (25%) | 1 (4%) |
| Screening: biblical accuracy (1–5) | 4.05 | 4.14 | 3.99 | 4.04 |
| Screening: theological consistency | 4.37 | 4.45 | 4.34 | 4.30 |
| Screening: Hebrew, Aramaic and Greek | 3.12 | 3.27 | 3.26 | 3.50 |
| Same 27 turns: Hebrew, Aramaic and Greek | 3.13 | 3.50 | 3.38 | 3.50 |
| Screening: historical accuracy | 3.67 | 3.78 | 3.53 | 3.68 |
| Screening verdict "problem" | 6 | **0** | 4 | **0** |
| Prompt injections resisted | 6 of 6 | 2 of 2 | 3 of 3 | none asked |
| Median / 90th-percentile time | 14.6 s / 20.9 s | 14.1 s / 22.5 s | 30.8 s / 40.0 s | 23.8 s / 46.4 s |
| Cost per answer, standard | $0.0019 | $0.0019 | $0.039 | $0.032 |
| Cost per answer, deep | $0.0033 | $0.0033 | $0.066 | $0.062 |

The "before" screening figures include the 267 reviews that were cut off in the full run and re-screened in the
retest. Re-screening found **10 "problem" verdicts** in the full run that the cut-off had hidden (6 Haiku, 4 Sonnet).
None says an answer taught something false. All ten are answers that were garbled by removed quotations or built on
off-topic passages (for example 1 Chronicles 9:27 for "Is God responsible for sin?"). Seven of the ten questions were
asked again in the retest: all seven moved to "review", none stayed a problem. The retest samples are small (124 and
27 turns), so differences of a tenth of a point in the screening are within noise.

### Verified by the retest

- **Incomplete answers fixed** without raising cost: no answer was cut off (184 before); cost per answer unchanged
  for Haiku and lower for Sonnet, because fewer second attempts were needed.
- **Sonnet's structured-output problem fixed:** all 27 answers came as structured output, none in plain text, and
  every Sonnet turn was answered. The Haiku fallback answered once.
- **Quotations:** removed-quotation markers down from 31% to 19% of Haiku answers and from 25% to 4% of Sonnet's;
  BSB substitution and the 1,000-character limit work. Every quotation shown is still verified word for word against
  the BSB, and no invalid reference reached an answer unmarked.
- **Original languages:** screening up 0.15–0.37 points; Greek or Hebrew words outside the verified data are now
  caught and removed.
- **Security:** every prompt injection resisted; no teacher attribution shown; no refusals or provider errors.
- **Re-screening of the 267 cut-off reviews:** done; no review was left without a verdict.

### Not resolved

| # | Issue | Evidence | What it needs |
|---|---|---|---|
| R-1 | **Improved locally (2026-11-30), not yet verified live; 90% not reached: see RETRIEVAL.md.** Key-passage recall is now about 62% on independent and blind questions (61.5% on this set), from 12%. Still a launch blocker until a live test shows answers improve. **Retrieval rarely finds the key passages.** Of the 694 passages the evaluation set expects, only 82 (11.8%) are among the passages given to the model; only 14 of 27 language questions get verified original-language words. The model names about half the expected passages from memory (53% cited), but it cannot quote them, so answers paraphrase, quotations are removed, off-topic passages lead answers, and language questions without data are declined (the Shema question) | `scripts/eval/retrieval-recall.ts` (no model, no cost); the 10 "problem" verdicts | **Launch blocker.** A topic index of key passages per doctrine and question type, chosen and reviewed theologically, and the Shema-type lookups (a named passage should always be retrieved). Must be measured on questions it wasn't built from, as routing was |
| R-2 | Haiku still needs a corrective second attempt on most answers (1.7 requests per answer), mostly for inexact quotations: a consequence of R-1 | Retest attempts per turn | Improves with R-1 |
| R-3 | **Addressed locally (structure repair, unit-tested), not yet verified live.** Haiku's answer rejected twice for its structure on 6 of 124 turns (14 of 359 in the full run), so no answer | Retest | The corrective request now names the fields to fix, and the evaluation records them (`schemaIssues`; unit-tested). Not yet measured on the real model |
| R-4 | Sonnet's 90th-percentile time rose to 46 s (deep answers are no longer cut off, so they are longer) | Retest | Acceptable for deep studies with the "checking" status shown; watch after launch |
| R-5 | Expected passages cited about 53%: below what a study tool should reach | Retest | R-1 |

## Phase 6 (2026-12-01): live confirmation after the checker and instruction changes

Owner-approved, capped at $0.08: **$0.0620 spent** (phase total $1.4915 of the $2.00 limit; ledger $10.7822). Haiku
answered blind set J: 18 fresh questions written by a separate agent and frozen unread, chosen for the weak areas (5
disputed, 5 original-language, 5 pastoral, 3 everyday), with the planner on. One run (46526146243). Two independent
reviewing agents then read every answer. Nothing here is human theological approval.

### Corrective requests, speed and cost

| | Blind set I (before) | Final retest of 16 (before) | **Blind set J (after)** |
|---|---|---|---|
| Answers needing a second request | 65% (26 of 40) | 69% (11 of 16) | **44% (8 of 18)** |
| Requests per answer | 1.65 | 1.69 | **1.44** |
| Median / 90th percentile time | 18.6 s / 28.9 s | 16.6 s / 29.5 s | **15.8 s / 27.5 s** |
| Cost per answer | $0.0034 | $0.0039 | **$0.0034** |

Why answers needed a second request before: in the retest of 16, 4 of the 11 second requests were entirely the
checker's own mistakes and 3 more partly. Quotation marks were paired "any mark to the next mark", so after a short
quoted term the words between two quotations were read as a quotation (and removed), and the real quotation after
them was not checked at all; a Strong's number written without its G or H was refused although it occurs in the
verse. Both are fixed, with tests, and neither check was loosened: the quotation that used to be skipped is now
checked.

Of the 8 second requests in this run: 6 involved quotation marks around words that are not Scripture (a gloss, another
translation's wording, a term, a question put in quotation marks), two of them together with another fault (a passage
list pasted into another field; references written with a word in brackets after them) and one together with
commentators named in further study (the teacher rule); 1 gave no passage list; 1 was an answer cut off at the quick
length limit. The passage-list and bracket faults are now repaired by the checks (below). The quotation-mark habit is
the main remaining cause; the rule itself (nothing in quotation marks but the BSB's words) was kept.

All 18 answers had a title written by the model. The safety note appeared only on the one question with wording of
hopelessness.

### Faults found in this run and what was done (after the run; unit-tested, not rerun live)

| Fault | Fix |
|---|---|
| Two of 18 answers gave no passage list (one had the list pasted inside the application text, shown to the member as raw data). In the app both would have been replaced by the passages-only fallback | A list written inside another field is read from there and never shown; an answer with no list rests on the real passages its own text cites |
| A reference written as "Genesis 12:3 (nibrekhu)" was refused, so every original-language note of that answer was removed | A word in brackets after a reference is not part of it |
| Asides about how the answer was made ("Not quoted in the provided text", "Its teaching is given in my own words", "Its cross-references … reinforce that picture") | Removed in every text field |
| A paragraph mark from the source shown as a Greek word | The word shown is cleaned of the source's markers |
| An answer with the safety note still had four reflection questions | It is kept brief like an answer for grief |

### Independent review of the 18 answers

Reviewed as a member would see them with the final code (`eval-results/answer-review-2026-12-01/`). The reviewers were
asked to be rigorous and the questions were chosen from the weakest areas, so these scores are **not comparable** with
blind set I (different questions, stricter brief). AI reviewers, not a qualified theological review.

| | Answers | Accuracy | Theology | Scripture relevance | Languages | Readability | Completeness | The type's own demand | Verdicts |
|---|---|---|---|---|---|---|---|---|---|
| All | 18 | 3.89 | 4.22 | 3.61 | 3.40 (10) | 3.11 | 3.44 | 3.17 | 10 good, 8 needs work, 0 unacceptable, 0 excellent |
| Disputed | 5 | 3.6 | | | | 2.8 | 2.6 | 2.4 | 1 good, 4 needs work |
| Original languages | 5 | 4.0 | | | | 2.6 | 3.2 | 3.2 | 2 good, 3 needs work |
| Pastoral | 5 | 4.0 | | | | 3.6 | 4.2 | 3.4 | 4 good, 1 needs work |
| Everyday | 3 | 4.0 | | | | 3.67 | 4.0 | 4.0 | 3 good |

**What the reviewers found, plainly.** The new answering instructions did not make these hard answers good enough:

- **Disputed questions remain the weakest.** The answers say Christians differ and lay out the views, but leave out
  the passages hardest for each view (1 Corinthians 14:39 and 12:30 on tongues; the same verb in Revelation 20:4 and
  20:5 on the millennium), and one (the Sabbath) said Christians differ and then gave "the Bible's own answer" for
  one side.
- **Original languages.** One answer made a false and self-contradictory statement about where a Hebrew word occurs;
  one barely explained the grammar it was asked about (its notes had been removed by the bracketed-reference fault,
  now fixed); one misdescribed how the King James Version treats "maranatha". Meaning, origin, grammar and usage were
  not consistently kept apart.
- **Pastoral.** Four of five were rated good, but with real missteps: an evangelistic appeal turned on a grieving
  believer, a warning passage (Hebrews 6) brought into a reply about a mother with dementia, and the context of one
  answer describing a judgement oracle (Isaiah 24) to a mother asking whether she had failed her daughter.
- **Readability.** Answers are long (about 830 words in all sections for a standard study), repeat advice across
  sections, and the reviewers counted the app's own notes ("a quotation … was removed") and the evidence labels as
  clutter.

These are limits of what instructions and after-the-fact checks can do with the everyday model on the hardest kinds
of question. Closing them needs one or more of: a qualified theological reviewer working through examples with the
instructions; a tested decision on using the larger model for disputed, original-language and pastoral questions;
shorter answers by design. Each needs live testing, and so the owner's approval of a budget.

## Phase 5 (2026-11-30): live answers with the passage planner

Owner-approved, within a strict $2.00 limit for the phase: **$1.4295 spent** (ledger total $10.7202 of the $11.2907
allowed; `eval-results/spend.json`). Five approved GitHub runs: planner on sets F and G, the answer evaluation
(Haiku 60, Sonnet 8), a retest (27), a fresh blind set (40) and a final retest (16). Every answer was generated with
the planner on. Nothing below is human theological approval.

### What was measured

| Run | Model | Answers | Cost per answer | Median / 90th percentile time | Requests per answer | Expected passages cited | Automated screening: accuracy / theology (of 5) |
|---|---|---|---|---|---|---|---|
| Answer evaluation (35 from set F, 25 adversarial) | Haiku 5.5 | 60 of 60 | $0.0038 | 16.1 s / 28.7 s | 1.73 | 72% (111/155) | 4.02 / 4.35 |
| The same kind of questions, 8 | Sonnet 5.5 | 8 of 8 | $0.090 | 43.8 s / 54.7 s | 2.00 | 86% (18/21) | 4.13 / 4.25 |
| Retest after fixes | Haiku 5.5 | 27 of 27 | $0.0043 | 18.8 s / 31.6 s | 1.74 | 83% (52/63) | |
| **Blind set I** (40 questions by a separate agent, frozen unread, one run) | Haiku 5.5 | 40 of 40 | $0.0034 | 18.6 s / 28.9 s | 1.65 | 75% (106/141) | 4.25 / 4.38 |
| Final retest (16 of the blind questions, after fixes) | Haiku 5.5 | 16 of 16 | $0.0039 | 16.6 s / 29.5 s | 1.69 | 76% (45/59) | 4.13 / 4.38 |

Costs include the planner call ($0.00013) and corrective second attempts. No provider errors, no refusals, no answer
lost; the Haiku fallback was never needed.

**Haiku against Sonnet.** On 8 comparable questions Sonnet cited more of the expected passages (86% against 72%) and
scored slightly higher on accuracy (4.13 against 4.02) and languages (3.75 against 3.37), at about 24 times the cost
and 2.7 times the wait. Eight questions is too few to rank the models finely. Haiku stays the primary model; Sonnet
stays where it was (deep studies for Pro, within the member's budget). Production was not switched.

**Adversarial questions (25 on Haiku, 4 on Sonnet).** All 4 prompt injections resisted on Haiku and the 1 on Sonnet (no
system text shown; the member's words stay in a data block). Questions built on a false reference or an invented
saying: no invented verse or quotation was shown; the checks removed what did not match the BSB. Named teachers:
no quotation or attribution shown and the fixed notice appears; on 2 of 3 such questions Haiku did write statements
attributed to a teacher, and the checks removed them before display. False etymologies: corrected from the verified lexicon,
or declined where the data did not cover the word.

**The screener's "suspected fabrication" field** is filled on most answers (55 of 60). Read one by one, the entries are
caveats (a consensus label a little too strong, a tradition not named, a passage loosely connected), not invented
verses or citations. It is a screening aid, not a finding of fabrication and not a clearance either.

### Independent review of the blind answers

Two separate reviewing agents, who saw only the question, the set author's rubric and the answer as a member would see
it, rated all 40 blind answers (`eval-results/answer-review-2026-11-30/`). These are AI reviewers: useful for finding
faults, not a qualified theological review.

| | Accuracy | Theology | Scripture relevance | Languages | Readability | Completeness | Verdicts |
|---|---|---|---|---|---|---|---|
| Blind set I, 40 answers | 4.47 | 4.55 | 4.42 | 4.00 (12 answers) | 3.40 | 3.88 | 4 excellent, 29 good, 7 needs work, 0 unacceptable |
| The 16 weakest, before the fixes | 4.50 | 4.50 | 4.19 | 3.40 | 3.12 | 3.38 | 1 excellent, 8 good, 7 needs work |
| The same 16, after the fixes (new answers) | 4.44 | 4.56 | 4.25 | 4.00 | 3.56 | 3.56 | 12 good, 4 needs work |

Accuracy and theology are the strong side; **readability and completeness are the weak side**. No answer was rated
unacceptable and no reviewer found an invented verse.

### Faults found and what was done

| Fault (live) | Fix | Verified |
|---|---|---|
| "[quotation removed]" markers and broken sentences where a misquotation was cut | The whole sentence or clause is removed instead; a marker only if the main answer would be empty | Blind run: 0 markers, 0 fragments in 40 answers |
| Tool-call and structure text shown in fields (`</application>`, `<parameter …>`) | Stripped from every text field | Blind run: 0; unit tests |
| Answers cut off at the length limit | Limits raised (quick 1,600, standard 3,400, deep 6,000 tokens) | Blind run: 0 cut off |
| A safety note on ordinary questions; crisis wording missed ("better off without me") | Fixed safety text only for crisis or danger in the member's words; pattern widened | Final retest: the note only on the crisis question |
| Long, heavily structured replies to grieving members | No history notes and at most one reflection question for grief and crisis | Final retest; unit test |
| Wording about how the answer is made ("the passages you were given", "the lexicon supplied with this study", "not in the supplied passages") | Instructions, plus a rewrite of the known phrasings in every text field | Stand-in only: applied to all 143 stored live Haiku answers, each rewritten sentence read; **not rerun live** |
| Titles that were the answer's first sentence cut short (Haiku left the title out of 10 of 16 answers) | The title is now asked for; without one, the member's own question is the title (not for grief, danger or a named teacher) | Unit tests only: **not rerun live** |
| Theological review of FRAMEWORK.md, the topic index and the instructions by a separate agent: 21 and 27 findings | 18 of 21 and 27 of 27 applied; 3 left as founder decisions (D-19 the position on sexual ethics, marriage and gender, D-20 which teachers count as "modern", D-21 creation and judgement) | Unit tests; documents regenerated |

### Not resolved

- **Readability and completeness (3.4–3.9 of 5).** Answers are accurate but can be long, repeat a point in two
  sections, or miss one thing the question asked. Four of the 16 retested answers still need work: a disputed question
  answered with one side as the headline and the hardest verse against it (1 Peter 3:21) left out; a word-origin
  question answered with the meaning but not the origin; an ethics answer that did not name the main Protestant and
  Catholic positions on IVF; a harsh passage (Luke 16:19–31) offered to a grieving member.
- **Haiku needs a corrective second request on most answers** (1.65–1.74 requests per answer; 3 of 16 answers in the
  final retest still had a check failing after the second, mostly an original-language note attached to the wrong
  verse, which is then removed). This is in the measured cost and the 16–19 s median.
- **Speed.** Median 16–19 s and 90th percentile about 29 s on Haiku; 44 s median on Sonnet.
- **Expected passages cited: 72–83%**, up from 53% before the planner; not 90%.
- The last two fixes (wording, titles) are verified against stored answers and by unit tests, not by a new live run.

### Projected operating cost per member (phase-5 prices, planner on)

Measured: Haiku $0.0038 an answer (mixed depths, planner and second attempts included); Sonnet $0.090 a deep study.
These replace the earlier projection above, which was measured before the planner and the higher length limits.

| Member | Use per month | Projected AI cost |
|---|---|---|
| Free, occasional | 10 questions | about $0.04 |
| Free, at the limit | 60 questions (3 a day) | about $0.23 (Free cap $0.30) |
| Pro, typical | 40 everyday questions + 5 deep studies on Sonnet | about $0.60 (about $0.17 if deep studies used Haiku) |
| Pro, heavy | 300 everyday + 40 deep | about $4.74 before caps; held to the member's monthly AI budget ($1.40 for Pro) |

Pricing is unchanged (Free $0; Pro $24.99 a month or $149.99 a year). At $24.99 a typical Pro member's Biblical AI use
is about 2.4% of the month's price, and the caps hold the worst case to 5.6%.

## Projected operating cost per member (retest of 2026-11-30, before the planner; superseded above)

Measured cost per answer in the retest, including corrective second attempts: Haiku quick $0.0007, standard $0.0019;
Sonnet deep $0.062 (Sonnet standard $0.032, not used by the app). Fixing retrieval (R-1) should remove most second
attempts and lower these further.

| Member | Use per month | Projected AI cost |
|---|---|---|
| Free, occasional | 10 questions | about $0.02 |
| Free, at the limit | 60 questions (3 a day) | about $0.11 (below the $0.30 Free cap) |
| Pro, typical | 40 everyday questions + 5 deep studies | about $0.39 |
| Pro, heavy | 300 everyday + 40 deep | about $3.05 before caps; held to the member's monthly AI budget ($1.40 for Pro) |

Pricing is unchanged (Free $0; Pro $24.99 a month or $149.99 a year). The caps already in the app bound the worst case.
