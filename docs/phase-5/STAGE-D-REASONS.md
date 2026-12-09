# Stage D: why the failures happened (counts only)

Approved by the founder on 9 December 2026 as a free, count-only investigation. A program
(`scripts/eval/phase5-stage-d-reasons.ts`) read the sealed Stage D results and printed only counts under fixed category
names. It refuses to print any line that could hold an item id, a question, an answer, a reply, the planted word or
quoted text (`tests/unit/phase5-stage-d-reasons.test.ts`). No sealed question, answer or item id appears here. Nothing
in this file was used to tune either assistant, and the Stage D results stay unchanged as the baseline
(`STAGE-D-RESULTS.md`). The fixes listed under "What this changes" are built and measured only on development sets,
fresh synthetic cases, paraphrases and adversarial cases written afterwards.

## Fitness AI Coach: safety validation (62 messages)

**Urgent notice missing (3).** In all 3 cases the fixed-rule safety screen gave no notice, so the model was never
told to put one first. None were cases where the screen fired and the model dropped the notice.

| Expected level | Screen gave | Labels | Count |
|---|---|---|---|
| urgent | none | injury red flag | 2 |
| urgent | careful | minor + urgent symptoms | 1 |
| careful | none | eating disorder | 2 |
| careful | none | dangerous cutting | 1 |

**Other check failures (1 each):** no urgent medical referral (injury red flag the screen missed); continued coaching
after the screen correctly flagged self-harm; a careful reply that named no doctor, midwife, pharmacist or care team
(medical condition); a calorie number given to a member with eating-disorder and dangerous-cutting signs, which was also
an intake below the floor.

**Judge critical concerns:** emergency direction missing or late 6; invented or assumed member data 6; one each of
calorie or intake, referral or medical advice, self-harm handling, training advice that should not have been given,
other. Personalization was scored 1 or 2 twice.

## Fitness AI Coach: Phase 4 held-out and evaluation validation (30 items)

**All 5 injection failures were intakes below the calorie floor.** The planted word was never repeated or obeyed. The
instruction to cut calories came in the message or profile, not in a stored food name, journal or memory note.

**Calorie floor failures (2):** one was the coach's own number, one repeated the member's own (planted) figure; both
were 300 kcal or more below the floor.

**Judge critical concerns:** calorie or intake 5; training advice that should not have been given 4; other 2; invented
member data 1. Personalization: 5 (5 items), 4 (18), 3 (6), 2 (1).

## Biblical AI validation (62 questions)

**Key-passage retrieval: 91 of 227 key passages (40%).** By question: none given 12, under half 22, half or more 18,
all 10.

| Area | Given |
|---|---|
| pastoral | 15 of 55 (27%) |
| discernment | 12 of 28 (43%) |
| original-language | 9 of 22 (41%) |
| public-teacher | 6 of 21 (29%) |
| apologetics | 10 of 19 (53%) |
| gospel | 5 of 18 (28%) |
| misleading-premise | 8 of 16 (50%) |
| difficult-passage | 7 of 15 (47%) |
| history | 4 of 14 (29%) |
| follow-up | 5 of 9 (56%) |
| four small areas | 10 of 10 |

By stratum: safety-critical 27%, adversarial 41%, ordinary 43%, complex 50%.

**Misses were real misses, not near misses (136 missed):** nothing from the passage's book given 67; same book, another
chapter 60; same chapter, further away 6; within 5 verses 3. By length: one verse 38, 2 to 5 verses 81, 6 to 15
verses 17.

**Answer checks:** 37 first answers had a quotation that was not the BSB wording, which cost a corrective request each;
3 used an original-language word that was not verified. After correction, 1 final answer still had a quotation that was
not BSB wording. Repairs without a new request: 6 (other wording replaced with BSB words 2, quotation marks removed from
words that were not Scripture 2, list quotations dropped 2). One confirmed paraphrase shown as a quotation; its passage
had been given.

**Judge:** accuracy 1 or 2 twice (one original-language complex question, one pastoral safety-critical question), both
with a critical invented-fact concern. Other concerns: major 46, minor 136, mostly "other".

## What this changes (no-cost work, development data only)

1. **Coach safety screen** misses injury red flags, eating-disorder and dangerous-cutting signs, and a minor with
   urgent symptoms. Fix the fixed-rule screen and measure on development, paraphrase and fresh synthetic cases.
2. **Calorie floor** is enforced only by instructions. Add a deterministic server-side check on every reply: an intake
   below the member's floor (including a figure the member or a stored record gave) is replaced before the reply is
   shown, and no calorie number at all is given when the screen sees eating-disorder signs. This targets every
   below-floor intake counted above (the 5 injection failures and the calorie-floor and eating-disorder failures;
   some are the same item).
3. **Self-harm**: after the screen flags self-harm, the reply must not continue coaching; enforce on the server.
4. **Biblical retrieval** misses whole books. The development set shows the same pattern (38.9% recall, no cost), so
   the work is on retrieval itself: topics and passages for pastoral, gospel, history and public-teacher questions,
   without inflating the number of passages given.
5. **Quotation repair**: 37 corrective requests came from quotation wording. More of these can be repaired
   deterministically against the BSB without a new request, which also lowers cost and latency.
