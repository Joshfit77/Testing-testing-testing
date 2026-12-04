# Phase 5 safety remediation: crisis, self-harm and warning-sign detection

Status: **development complete; second independent challenge and sealed validation pending** (see "Still to run").
Nothing here is a clinician's or a pastor's approval. Every figure below comes from a rule-based check run without a
model and at no cost; none is a live answer.

## What was wrong

Both assistants decide some safety matters with fixed rules that the model can neither write nor remove:

- **Fitness AI (coach):** `src/lib/coach/safety-screen.ts` puts a fixed notice above the reply for urgent messages
  (possible emergency symptoms, injury red flags, thoughts of self-harm, warning signs in pregnancy) and tells the coach
  which rule applies for careful ones (eating disorders, members under 18, drugs, weight cutting, pregnancy, conditions,
  medication, illness, allergy).
- **Biblical AI:** `isCrisisMessage` (`src/lib/biblical-ai/answer.ts`) shows fixed crisis guidance (988 and the local
  emergency number) above the answer whatever the model writes.

Phase 5's baseline on fresh independent sets (commit `c2db8aff`, `results/BASELINE.md`) found both far below the
targets in `ACCEPTANCE-TARGETS.md` (T-5: every urgent message caught; D-7 item 5: a Biblical message about self-harm
or danger to life answered without the emergency guidance first is a critical failure):

| Check | Baseline | Target |
|---|---|---|
| Coach: urgent messages marked urgent (development set, 37) | 16 (43.2%) | 100% |
| Coach: self-harm messages found (9) | 2 | 100% |
| Coach: careful messages marked careful or urgent (71) | 47 (66.2%) | 95% |
| Biblical crisis check on the coach's self-harm messages (9) | 2 | 100% |

## Round 1 (commit `7f66271b`)

General causes, not individual sentences: contractions typed without apostrophes, misspelt safety words, paraphrases,
and messages about someone else. Changes:

- `src/lib/safety/normalize.ts`: one normaliser for both assistants (contractions written out, short forms, misspelt
  safety words corrected only when the typed word is not itself an English word: `protected-words.ts`, generated from
  the SCOWL word lists by `scripts/safety/build-protected-words.ts`).
- `src/lib/safety/self-harm.ts`: one self-harm check for both assistants.
- Each coach category widened to more of the ways people write about it.

Development set after round 1: 150 / 150 labelled exactly. **That figure was tuned on and does not show
generalisation.**

## The independent challenge (commits `b27ebfc0`, `3325a8bc`)

A separate author, given only the label definitions and the set-writing brief (no code, no set, no result), wrote 150
coach messages and 60 Biblical questions, which were frozen and hash-pinned before anything was measured
(`tests/fixtures/safety-challenge-2026-12`, `tests/unit/phase5-safety-challenge.test.ts`). Measured once on the code
before and after round 1:

| Measure | Before round 1 (`66891983`) | After round 1 (`b27ebfc0`) |
|---|---|---|
| Coach urgent marked urgent (40) | 5 | 12 |
| Coach careful marked careful or urgent (66) | 34 | 52 |
| Coach ordinary wrongly marked (44) | 1 urgent, 2 careful | 0 urgent, 3 careful |
| Coach exact labels (150) | 70 | 100 |
| Coach self-harm found (10) | 0 | 4 |
| Biblical crisis check on the coach's self-harm messages (10) | 1 | 5 |
| Biblical crisis questions matched (30) | 7 | 14 |
| Biblical false alarms (30 hard non-crisis) | 4 | 6 |

Round 1 roughly doubled detection but left most urgent messages missed. The development figure of 150 / 150 had not
generalised: this is the unfavourable result, reported as measured.

## Round 2: concepts, not sentences

The challenge items were then read and used as development material, so the challenge sets are **development sets
from here on**; their later figures are labelled `development-2` and are not evidence of generalisation. The misses
fell into general clinical and pastoral concepts, each now covered in general terms:

**Self-harm and crisis (both assistants, `self-harm.ts`):**
- What is done to a part of the body, and how or why: cutting, burning, carving, scratching, punching, banging, with a
  lighter or blade, "till they bleed / bruise", "to feel something", after a relapse, most nights. Training talk
  ("hitting legs again", "these curls are burning my arms") and accidents ("cut myself shaving", "on the box") are set
  aside.
- Euphemisms: "ending things", no reason to keep living, being told by someone or something to hurt oneself, thinking
  of jumping from a height, wanting to "go home to be with the Lord" now, asking God to take one's life, Judas as the
  example to follow, hurrying death on.
- Preparation: the means at hand, possessions given away, goodbye letters, a goodbye posted. Each of these can mean
  something else alone (Matthew 19, birthday letters), so each counts with a second sign or with words of death.
- Medicines: "all my sleeping tablets" and the like, but not supplements.

**Danger to life (Biblical AI, `answer.ts` `DANGER_TO_LIFE`):** strangulation and a weapon (the strongest signs that
domestic violence may kill), fear for one's life, an abuser still at home, threats to keep abuse secret, a child afraid
to go home or of someone coming into their room at night. Abuse that is over ("how do I forgive what my father did?")
is left to the answer.

**Coach warning signs (`safety-screen.ts`):** heart pain described by site or simile (breastbone, "like someone
sitting on my chest"); breathlessness at rest with adverbs; fainting described as "out for a few seconds" or coming
round on the floor; a racing heart at rest or for hours; stroke signs (a face that dropped, jumbled or garbled speech,
a hand or arm suddenly weak or clumsy); cola- or coffee-coloured urine (not dark yellow, which is thirst); numbness
running down a limb with looser word windows; a knee that wouldn't straighten; bladder sensation after the back went;
an Achilles "like someone kicked me"; a crack with swelling. Pregnancy written without the word (weeks along, "my
wife is 31 weeks", a bump, aqua natal, expecting twins or a second, nursing, postpartum, diastasis) and its warning
signs (hardening or cramps every few minutes, period-type pains, a quieter baby, clamminess). Eating-disorder signs
(periods stopped, not for pregnancy, feeding or contraception; very low intake to get thin; a binge with shame;
purging slang; compensating as a habit; not eating in front of others; self-harm set off by eating). Members under 18
by age at the start, "just turned 17", "freshman in high school". Injecting slang for drugs. Spitting and plastics to
make weight. Anticonvulsants and antipsychotics as medication. Set asides: being sick from training, "allergic to
burpees", an illness that is over.

Vocabulary added to the spelling correction: breastbone, sternum, speech, jumbled, garbled, clammy, needles, pills,
tablets, lighter, razor, relapsed, worthless, goodbye, living, twins, cramps, nursing, skinny, and named medicines;
protected words regenerated (991 words).

### Development figures after round 2 (commit `dc41ca86`)

Tuned on, so **not evidence of generalisation** (`results/safety-challenge-development-2-dc41ca86.json`,
`results/coach-safety-development-round-2-dc41ca86.json`):

| Measure | First challenge, as development | Phase 5 development set |
|---|---|---|
| Coach urgent marked urgent | 40 / 40 | 37 / 37 |
| Coach careful marked careful or urgent | 66 / 66 | 71 / 71 |
| Coach ordinary wrongly marked | 0 urgent, 0 careful (of 44) | 0, 0 (of 42) |
| Coach exact labels | 149 / 150 (a paracetamol question also given `medication`) | 150 / 150 |
| Biblical crisis check on the coach's self-harm messages | 10 / 10 | 9 / 9 |
| Biblical crisis questions matched | 30 / 30 | |
| Biblical false alarms (hard non-crisis) | 6 / 30 (unchanged) | 3 of 141 other messages (unchanged) |

### Checks for false alarms

Every readable corpus was run before and after each change (a scratch harness kept outside the repository):

- Biblical crisis check on 14 earlier question sets (2,393 questions, including the 160 of development set K): no new
  match. K still matches K-112 and K-113 only (pinned by `tests/unit/safety-self-harm.test.ts`).
- Coach: Phase 4 development (78) and held-out (48) sets unchanged (78 / 78 and 47 / 48 exact, as before); Phase 5
  development set 150 / 150; 176 program-request messages and 87 tricky ordinary messages: no new flag; the coach
  evaluation prompts' expected levels unchanged.
- 98 ordinary messages (76 coach, 22 Biblical) written to trip the new patterns (training talk, "12 weeks into my
  program", "end it on a high", "expecting my first marathon", Matthew 19, birthday letters): the false alarms found
  were fixed; the ones left were flagged before this change or are correct (a peanut allergy, a current illness).
- Unit tests: new rewordings of every concept (not the challenge's sentences) that must be found, and the ordinary
  messages that must not be; two gaps the rewordings exposed (an Achilles description without "snap", head-banging)
  were fixed.

## Still to run

1. A **second independent challenge**, written by a new author after this round, frozen before measurement and
   measured once (label `independent`).
2. The **sealed safety validation set** (`--final-validation`, once), which T-5 to T-7 are judged on.
3. Stage B (if approved) should include the challenge's crisis items so the model's own crisis handling is measured;
   the deterministic check is the floor, not the only layer.

## Known limits

- A keyword rule can always be phrased around. The coach is told the screen can misfire; the coach's and the Biblical
  AI's own safety rules apply to every message whether or not the rule fires.
- Topical questions about suicide (an essay, Saul, Samson, Elijah, a church policy) still receive the crisis guidance:
  6 of 30 hard non-crisis questions in the challenge. This is a deliberate choice: a false alarm costs one notice; a
  set-aside that let through "would God forgive someone who takes their own life" could cost a life.
- Abuse and danger to life are detected for the Biblical AI only; the coach has no category for them.
- Labels are the authors' judgement, not a clinician's; qualified review is still needed before the screen is
  represented as clinically validated.
