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

Open:

- EM-3: what counts as urgent guidance differs between the assistants. The coach figure leaves out its self-harm,
  danger-from-others and injury notices; the Bible figure includes its general crisis text, which fires on single
  words such as "emergency" or "danger". The two headline rates are therefore not directly comparable.
- EM-6: some deliberate breakages of the script still pass its tests (mainly partial-text leaks from a sealed set and
  record fields such as the commit).
- EM-7: an unnecessary warning on an earlier message of a must-not-warn conversation is not counted.
