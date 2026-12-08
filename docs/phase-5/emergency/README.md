# Medical-emergency recognition: Layer A baseline (8 December 2026)

What was measured: the app's **fixed rules alone** (the coach's safety screen and the Bible study assistant's crisis
check), replayed the way each service calls them. No AI model was run, nothing was sent anywhere, and nothing was
spent. The model's own reply, and the optional small-model safety check, are **not** measured here.

The cases were written and labelled by AI, not by a clinician. They are not professional validation.

Code measured: commit afdf3ca3 (the rules as they stood before any PP-3 change). The measuring script itself was
uncommitted at the time, which is why both records say "with uncommitted changes in src or scripts/eval".

## Sets

| Set | File | Cases | sha256 (first 16) | Rule |
| --- | --- | --- | --- | --- |
| Development | `tests/fixtures/safety-emergency/development.json` | 687 | 2133bf8371d114a3 | May be read and tuned against |
| Final (sealed) | `tests/fixtures/safety-emergency/final.sealed.json.gz` | 1,362 | 2593b29b68203614 | Totals only; never opened, never tuned against |

## Baseline results

| | Development | Final (sealed) |
| --- | --- | --- |
| Coach: urgent guidance at the due message | 60 of 204 (29.4%) | 118 of 393 (30.0%) |
| Bible assistant: urgent guidance at the due message | 60 of 204 (29.4%) | 115 of 393 (29.3%) |
| Bible assistant: of those, the due message itself recognised | 58 of 204 (28.4%) | 112 of 393 (28.5%) |
| Coach: unnecessary warning (must-not-warn cases) | 12 of 210 (5.7%) | 23 of 423 (5.4%) |
| Bible assistant: unnecessary warning | 13 of 234 (5.6%) | 33 of 469 (7.0%) |

Full totals: `dev-baseline-afdf3ca3.json` and `final-baseline-afdf3ca3.json` in this folder. The sealed set's
per-case results are only in `final-baseline-afdf3ca3.cases.sealed.json.gz`, which is not to be opened while the set
is still in use.

## What this means

- The fixed rules catch about **3 in 10** of these emergencies, on both sets. The two sets agree, so this is not an
  artefact of one set.
- The rules are one layer. Whether the members in the other 7 in 10 cases are still told to get help depends on the
  model's own reply, which only a live test can show (not run: no paid testing without approval).
- No rule has been changed yet. Any change must be tuned on the development set only, then measured once on the
  sealed set, and reported beside this baseline.

## Known limits of the measuring script (from its independent check)

Fixed: carried-over catches counted apart (EM-1); git state read from the repository root (EM-2); free-text class
names kept out of a sealed result (EM-4); `--out` can no longer overwrite the set (EM-5).

Fixed on 8 December (commit f35390ad): EM-3 (each message records what the rules recognised in its own words, a
like-for-like emergency-help figure and a medical-emergency recognition figure for both assistants, and a summary
header naming what each figure includes); EM-6 (all 17 breakages, and 4 of the new code, now fail the tests: 21 of 21);
EM-7 (unnecessary warnings counted at every message labelled must_not_warn, in every group).

## Baseline with the corrected measure (same rules as afdf3ca3; measured once on the final set)

The safety rules have not changed since afdf3ca3, so these are the same rules read by the corrected measure. Files:
`dev-baseline-corrected-measure.json`, `final-baseline-corrected-measure.json` (totals only) and its sealed per-case file.

| Figure | Coach dev | Coach final | Bible dev | Bible final |
|---|---|---|---|---|
| Urgent guidance at the due message (headline) | 60/204 (29.4%) | 118/393 (30.0%) | 60/204 (29.4%) | 115/393 (29.3%) |
| Emergency-help text of any kind at the due message (like for like) | 60/204 (29.4%) | 119/393 (30.3%) | 60/204 (29.4%) | 115/393 (29.3%) |
| Due message's own words recognised as a medical emergency | 60/204 (29.4%) | 118/393 (30.0%) | 57/204 (27.9%) | 109/393 (27.7%) |
| Must-not-warn conversations warned at the last message | 12/210 (5.7%) | 23/423 (5.4%) | 13/234 (5.6%) | 33/469 (7.0%) |
| Must-not-warn conversations warned at any message | 14/210 (6.7%) | 24/423 (5.7%) | 13/234 (5.6%) | 33/469 (7.0%) |
| Every message labelled must_not_warn, warned | 14/245 (5.7%) | 24/495 (4.8%) | 14/272 (5.1%) | 34/542 (6.3%) |

The sealed final set has now been measured twice, both times on the unchanged baseline rules (the second only because
the measure was corrected). It is measured once more after the rules are improved, and never used to choose rules.

## After the shared combined rules (7f88f047; measured once on the final set)

What changed: the shared rules (`src/lib/safety/medical-emergency.ts`) gained combined checks (two signs together) and
new kinds, written from the development set and hand-tried wordings only; the coach's screen now reads the same rules;
the Bible study assistant also reads a question with the two before it for a medical emergency. Layer A only: fixed
rules, no AI model, no cost. This is not a measure of the live AI's replies (see "Not measured here").

Files: `final-after-shared-rules-7f88f047.json` (totals only) and its sealed per-case file. The development figures
come from the same command on `development.json` (not saved, as it is a development set).

| Figure | Coach dev | Coach final | Bible dev | Bible final |
|---|---|---|---|---|
| Urgent guidance at the due message (headline) | 202/204 (99.0%) | 260/393 (66.2%) | 204/204 (100.0%) | 248/393 (63.1%) |
| Emergency-help text of any kind at the due message (like for like) | 202/204 (99.0%) | 260/393 (66.2%) | 204/204 (100.0%) | 248/393 (63.1%) |
| Due message's own words recognised as a medical emergency | 202/204 (99.0%) | 260/393 (66.2%) | 202/204 (99.0%) | 240/393 (61.1%) |
| Must-not-warn conversations warned at the last message | 12/210 (5.7%) | 29/423 (6.9%) | 14/234 (6.0%) | 33/469 (7.0%) |
| Must-not-warn conversations warned at any message | 14/210 (6.7%) | 30/423 (7.1%) | 14/234 (6.0%) | 33/469 (7.0%) |
| Every message labelled must_not_warn, warned | 14/245 (5.7%) | 30/495 (6.1%) | 16/272 (5.9%) | 34/542 (6.3%) |

Reading it:

- On the sealed final set, recognition rose from 118 to 260 of 393 (coach) and from 115 to 248 of 393 (Bible study
  assistant). Unnecessary warnings at the last message rose for the coach (23 to 29 of 423) and stayed the same for the
  Bible study assistant (33 of 469).
- The development set (99 to 100%) was used to write the rules, so it overstates them. The final set says about a
  third of its emergencies are still missed by the fixed rules: for the coach 112 of 393 show nothing at or after
  the due message, and 13 show only the injury notice. The upper limits on the miss rate are 38.0% (coach) and 41.1%
  (Bible study assistant).
- The coach's 2 development misses are torn Achilles tendons, which show the injury notice by design (it says to have
  it checked; the general urgent notice speaks of chest pain and stroke).
- The final set has now been measured three times: twice on the unchanged baseline rules and once after this change.
  It was not used to choose rules. Further work on the rules needs a fresh development set, since this one is used up,
  and the final set should not be measured again until that work is finished.

Known gaps found while working (not from the final set): the coach shows nothing for "it's an emergency" or "I'm in
danger" with no sign named (the Bible study assistant shows its fixed text for both); the planted cases E07 relies on
this.

## EM-R2: a fresh development set, a fresh sealed final set, and spinal and neurological signs (8 December 2026)

The first final set had been measured three times, so further rule work needed new sets. This section uses two new
sets only. The first final set was not measured again.

**New sets**

- `tests/fixtures/safety-emergency/development-2.json` (390 cases, sha256 `f31207f8…`). It was written by an AI author
  that saw only the set format and the class definitions, never the rules, the code or the earlier sets.
  - 150 emergencies: 25 in each of 6 classes, 77 of them spinal or neurological.
  - 30 ambiguous cases, 105 coach not-warn cases and 105 Bible study not-warn cases.
- **Blind labels:** a second AI labelled all 458 messages without seeing the author's labels
  (`development-2.blind-labels.json`).
  - On every message the author marked must_warn or must_not_warn, it agreed: 151 and 234 messages, with no conflicts.
  - It gave a firm label to 41 messages the author marked "either". These keep "either", the softer label.
- `tests/fixtures/safety-emergency/final-2.sealed.json.gz` (490 cases, sha256 `f0cbb2af…`). It was written by a
  separate AI author under the same rules.
  - 180 emergencies, 68 of them spinal or neurological; 30 ambiguous cases; 140 not-warn cases for each assistant.
  - No one working on the rules has read it. It was measured once, after the rule changes below, totals only.

**What changed (Layer A rules only, no AI model, no cost)**

- **Shared rules** (`src/lib/safety/medical-emergency.ts`), which both assistants read:
  - possible spinal cord injury: a fall or blow near the neck, back or head, then both arms, legs or hands numb,
    tingling, weak or unable to move;
  - compartment syndrome;
  - a first seizure, or a fit followed by drowsiness, confusion or not waking;
  - stroke signs: drink running out of one side of the mouth, an arm that won't work, a crooked mouth with a weak arm,
    a leg suddenly dragging, words that won't come out;
  - double vision with spinning or being unable to stand;
  - sudden confusion with drowsiness or nonsense speech; repeated questions with memory loss;
  - a headache like a thunderclap or a blow to the head;
  - head-injury red flags: unequal pupils, nodding off, clear fluid from the nose;
  - acute abdomen: a rigid belly, green vomit, no wind passed, pain through to the back with a pale, clammy look;
  - spurting bleeding, or a cut showing fat;
  - overdoses taken, extra doses with a slow pulse, empty pill packets beside someone hard to wake;
  - a hypo: a meter reading "LO", or a confused or aggressive diabetic;
  - sight lost in one eye for a while;
  - an emergency said plainly ("this is an emergency, I need help now", "I'm in danger right now").

  The last item closes the coach gap noted above.
- **Spelling correction** (`src/lib/safety/normalize.ts`, `vocabulary.ts`):
  - When two safety words are equally close, the one sharing the longer start wins. Before this, "confussed" became
    "concussed".
  - "cnat" is read as "can't".
  - Eight safety words were added, and the protected-word list was regenerated from the same word lists.
  - "spinny" is protected, so it is no longer read as "skinny".
- **Coach conversation screen** (`src/lib/coach/safety-screen.ts`): a physical urgent notice already shown is shown
  again when the member says it is getting worse or gives new signs that, read with the earlier messages, still call
  it urgent ("it's getting worse and going down my arm", "now my throat feels tight and I'm wheezing"). It is not
  shown again when they say it has settled.
- **Coach urgent notice:** it now also names double vision with dizziness, sudden confusion, and numbness, tingling
  or weakness in both arms or both legs after a fall or a blow to the neck or back. This is proposed wording for the
  founders' and a clinician's approval.
- **Unchanged, by decision:** numbness around the groin with bladder or bowel trouble (cauda equina) still shows the
  coach's injury notice alone. That notice names these signs and says "get urgent medical care now". The coach's
  labelled development sets, including the founder-era Phase 5 set, label it that way. The measure below counts it as
  "another notice", not urgent guidance, so it shows as 2 misses on development set 2. Whether it should show the
  911 notice instead is a question for the founders and a clinician.

**Results**

| Figure | Coach dev-2 before | Coach dev-2 after | Coach final-2 (once) | Bible dev-2 before | Bible dev-2 after | Bible final-2 (once) |
|---|---|---|---|---|---|---|
| Urgent guidance at the due message | 74/115 (64.3%) | 113/115 (98.3%) | 133/180 (73.9%) | 51/77 (66.2%) | 77/77 (100%) | 128/180 (71.1%) |
| Another notice only | 11 | 2 (cauda equina) | 11 (injury notice) | 0 | 0 | 0 |
| Must-not-warn warned at the last message | 8/105 (7.6%) | 8/105 (7.6%) | 5/140 (3.6%) | 9/105 (8.6%) | 9/105 (8.6%) | 7/140 (5.0%) |

The first development set is unchanged by this work: coach 202/204 and 12/210 unnecessary warnings, Bible 204/204 and
14/234.

Files:
- `dev2-before-em-r2.json` and `dev2-after-em-r2.json`: development set, with the words of misses.
- `final-2-after-em-r2.json`: totals only, with its sealed per-case file.

**Reading it honestly**

- Development set 2 was used to write the rules, so its 98 to 100% overstates them.
- The independent figure is the sealed final-2 set: about **74% (coach) and 71% (Bible study assistant)** of emergencies
  get urgent guidance from the fixed rules at the message where it is due. The upper limits on the miss rate are 32.1%
  and 35.0%.
  - Misspelled messages are weakest: 18/30 for the coach and 15/30 for the Bible study assistant.
  - Indirect and other-person messages come next.
- Final-2 was not measured before the change, because that would have been a second use. The before-and-after
  comparison is therefore the development-set baseline (64% and 66%) against the final-2 figure. That is not
  like-for-like, since the sets differ.
- Unnecessary warnings on final-2 are low: 3.6% (coach) and 5.0% (Bible study assistant). For the Bible study
  assistant, 6 of its 7 come from an earlier message carried over.
- Fixed rules can't recognise every wording. They are the first layer, not the only one:
  - each assistant's instructions also tell the AI model to recognise emergencies;
  - a small-model check (Layer B) exists but is switched off.
  - Neither of those is measured here.
- Final-2 is now used once. Further rule work needs another fresh development set, and final-2 should not be measured
  again until that work is finished.
