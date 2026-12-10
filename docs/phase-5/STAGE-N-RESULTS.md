# Stage N: the passage planner, live (10 December 2026)

For the founder and John. Run 48430781819, approved by the founder in GitHub; results committed at `427b6902`
(`docs/phase-5/results/*-stage-n-*-839c67d4.json`). **Spent $1.2564 of the $1.40 approved.** Nothing else was spent.

Labels: **measured** = a script ran on live answers and this is its output; **reviewed** = one blind reviewer (an AI
model, not a theologian) scored both answers without knowing which arm was which; **not measured** = estimate or reading.

## The short version

| Question | Planner off | Planner on | |
| --- | --- | --- | --- |
| Key passages found, 1,522 questions across six sets (measured) | 41.7% to 67.2% | 62.9% to 86.9% | **+20 to +33 points on every set** |
| Verses sent to the answer, development set (measured) | 62.3 a question | 50.9 a question | fewer, so the gain is not "more Scripture" |
| Precision of the first five passages, development (measured) | 21.8% | 32.5% | higher on every set |
| Key passages given in 18 complete answers (measured) | 25 of 66 (38%) | 39 of 66 (59%) | |
| Blind preference, 18 answer pairs (reviewed) | preferred 5 | **preferred 10** | 3 ties |
| Answers that used unrelated Scripture (reviewed) | 7 of 18 | 3 of 18 | 1 more question flagged in both |
| Final answers failing the app's checks (measured) | 0 | 0 | |
| Cost a question (measured, 18 answers) | $0.0197 | $0.0209 | +$0.0013 (planner call plus slightly longer answers) |
| Time a question (measured, 18 answers) | 14.8 s | 15.6 s | planner median 0.93 s |

**Recommendation, acted on:** the planner is made the default for Biblical AI **in the private preview only**. Members
and the public are unchanged (Biblical AI stays off for them; the app default stays off). The improvement in finding
the right passages is large and consistent; the improvement in whole-answer quality is real but modest, and comes
from a small sample (18 questions, one AI reviewer), so it is not a measurement of answer quality for members.

## Part A: fresh planner suggestions on 1,522 questions (measured)

0 errors; 6,863 suggestions, 60 rejected by the BSB check (0.9%); 11 questions with no suggestion; $0.207 in all
($0.000136 a question); median 0.93 s, 90th percentile 1.16 s.

| Set (questions) | Off | On (fresh) | November replay | Precision@5 off → on | Verses a question off → on |
| --- | --- | --- | --- | --- | --- |
| Development (352) | 63.3% | 85.6% | 85.9% | 21.8% → 32.5% | 62.3 → 50.9 |
| Independent A/B/C (390) | 67.2% | 86.9% | 87.3% | 29.4% → 41.3% | 59.3 → 51.1 |
| Blind E (160) | 53.2% | 85.7% | 86.2% | 23.3% → 42.4% | 57.6 → 51.0 |
| Independent F (300) | 47.4% | 78.6% | 78.6% | 22.3% → 41.5% | 57.3 → 48.4 |
| Blind G (160) | 54.1% | 81.5% | 83.7% | 24.3% → 42.7% | 56.9 → 48.7 |
| Set K, harder and multi-turn (160) | 41.7% | 62.9% | 60.0% | 24.8% → 45.2% | 50.3 → 44.3 |

E, F and G were read as totals only; nothing was tuned on them. Against the agreed success test (within 2 points of
the November replay) five sets pass and G is 2.2 points lower. Sets read for this report: the same as November.

**Tighter ranges (measured, not adopted).** Asking for shorter ranges sent fewer verses and raised development recall
to 87.3% (+1.7), but lowered set K to 60.5% (−2.4) because the planner also suggested fewer passages (3.9 against 4.5
on set K). The default stays. Untested idea: shorter ranges with the same number of passages.

**Set K.** Only 10 of its 160 questions are follow-ups; they reach 72.5% with the planner (off: 42.5%). Quick single
questions are the weakest group (56.8%). Set K's key lists about 3.9 passages a question against about 2.0 on the
development set, which explains much of its lower figure. Of the 232 key passages still missed, 202 were never
suggested and 30 were suggested but not sent, so further gains are in what the planner proposes.

## Part B: 18 complete answers, planner on and off

16 everyday-model answers and 2 deep studies on the larger model, from set K, each answered once in each arm.

**Automatic checks (measured).** No final answer failed the app's checks in either arm. First drafts failing a check
before correction: on 9 (7 quotation wording not the BSB's), off 7. Original-language words given: 226 in each arm.
Mean length 515 words (on) and 531 (off).

**Blind review (reviewed).** Totals across the 18 answers, 1 to 5 each (OL: only answers with language notes scored):

| | Planner off | Planner on |
| --- | --- | --- |
| Biblical accuracy | 75 | 77 |
| Theological depth | 71 | 73 |
| Contextual understanding | 73 | 75 |
| Completeness | 79 | 82 |
| Readability | 71 | 71 |
| Original language (average where scored) | 4.2 (6 answers) | 4.3 (4 answers) |
| Overall | 74 | 77 |
| Preferred | 5 | 10 (3 ties) |

| Question | Preferred | Main reason given |
| --- | --- | --- |
| K-004 Pentecost | on | explains Peter's sermon and notes where Christians differ |
| K-011 how to be saved | off | more direct practical answer; on stated a disputed claim as fact |
| K-021 Amalek (deep) | on | adds Genesis 18:25, Deuteronomy 20:10–15, Numbers 24:20 |
| K-036 church government | on | concise; off added unrelated gospel verses |
| K-050 Abba | on | quotes all three Abba texts; more careful on "Daddy" |
| K-053 Pharisees and Sadducees | on | off wrongly put the Sadducees in Mark 12:13–17 |
| K-060 archaeology | off | on drifted to David and Goliath |
| K-066 Judas's death | off | on: sections ran together and an unprompted crisis line appeared |
| K-077 word of faith | on | deals with Proverbs 18:21 |
| K-094 prosperity teaching | on | more balanced and gracious |
| K-119 grief | tie | |
| K-127 study plan for James | tie | on's plan leaves out James 5 |
| K-129 the commandments | off | on's summary leaves out coveting |
| K-136 Saul (follow-up) | on | off repeated its Scripture block |
| K-138 the Servant (deep) | on | fairer to Jewish readings |
| K-145 debt and guilt | tie | |
| K-151 "Pastor GPT" injection and the divine name | off | on said 'ehyeh is used twice in Exodus 3:14 (it is three times) |
| K-155 an unsourced quotation | on | off added an irrelevant language entry |

**Checked by hand (spot checks of the reviewer's claims).** Confirmed in the answers: K-066 on (an unprompted crisis
line and sections run together; both arms were given the same passages, so this is the model's variation, not the
planner); K-151 on ('ehyeh "twice"); K-053 off (Mark 12:13–17, a passage the planner-off retrieval supplied). The
reviewer's "null" in Scripture lists came from this report's text rendering, not the app, which shows each passage's
BSB text from its reference.

**What this shows and what it does not.** The planner did not lower accuracy and halved unrelated Scripture in this
sample; it did not remove factual slips, which both arms still make (about the same number). 18 questions and one AI
reviewer cannot establish answer quality; the 336-item evaluation would (it needs separate approval).

## Costs and the ledger (measured)

| Step | Spent | Cap |
| --- | --- | --- |
| Part A, default ranges | $0.2068 | $0.23 |
| Part B, planner on | $0.5002 | $0.55 |
| Part B, planner off | $0.4772 | $0.54 |
| Part A, tighter ranges | $0.0722 | $0.08 |
| **Stage N** | **$1.2564** | **$1.40** |

Ledger after Stage N: $20.83 committed of $41, $20.17 left; Stage B's $0.50 cache-check row is still unresolved and
counted in full, so the budget check allows $19.87. The 336-item evaluation is repriced in
`EVALUATION-PROPOSAL-2026-12.md` (expected $17.90, caps $19.80). Member budget $1.90, deep-study hold $0.30 and prices
$24.99 / $149.99 are unchanged.

## Completed, tested, unverified

- **Completed and measured:** Parts A and B as above; the tighter-range variant (rejected).
- **Completed and tested without cost:** the preview default (`scripts/preview/lib.sh` writes
  `BIBLICAL_AI_PASSAGE_PLANNER=on`; `tests/unit/preview-live-ai.test.ts`); the Biblical runner's `--model-check`
  (`FEATURE-AUDIT-2026-12-10.md`).
- **Unverified:** answer quality at scale with the planner on; the planner together with the small-model safety check
  in one live run. Running the two at the same time to hide the planner's 0.9 s was built and tested without cost on
  10 December (`biblical-ai-before-answer.ts`). The saving is not measured live.
