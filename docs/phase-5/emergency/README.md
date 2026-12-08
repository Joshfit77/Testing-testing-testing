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
