# Phase 5 progress log

A running record so that the work can be resumed, or audited, by someone who was not there. Newest entries last.
The plan, the audit and the targets are in `ARCHITECTURE-AUDIT-AND-PLAN.md` and `ACCEPTANCE-TARGETS.md` beside this
file; this log records what has been done against them, what is in progress and what comes next.

## Standing rules for whoever continues

- Branches: work on `claude/sharp-cray-8y0uuv` only. The preview branch `claude/narrow-gate-biblical-ai` stays at the
  Phase 4 checkpoint (`c46e2acc`) until a verified Phase 5 checkpoint, and then moves by fast-forward only. Never
  merge into `main`, never deploy.
- No paid request of any kind until the founder has approved a spending cap and the tester configuration (directive
  section 36). No provider key is present in the development environment. **Pushing any file matching
  `docs/biblical-ai/eval-requests/*.json` to the preview branch starts a paid evaluation** (`.github/workflows/biblical-ai-eval.yml`);
  never do that without that approval.
- Sealed sets: never open, print or search the Biblical held-out and validation sets, the coach validation sets, the
  authors' files they were made from (`scratchpad/phase5/sets/l`, `/m`, `/fv`, `/fe`), or the `*.sealed.json.gz`
  files and result files. Only `check-question-set.ts`, `freeze-sets.ts`, the measurement scripts and the pin test
  touch them, and they print counts and totals only. Avoid repository-wide searches that would print their text.
- Decisions D-19, D-20 and D-21 are not decided; D-17 is approved on condition of a theologian's review that has not
  happened. Nothing in Phase 5 settles them (audit document, section 7).
- Commits carry the session trailer. No model names in anything committed.

## 3 December 2026

| Directive step | Result | Commit |
|---|---|---|
| 1. Checkpoint | Phase 4 final checkpoint `c46e2acc` verified on both branches; `main` untouched | `26493964` |
| 2. Audit of both assistants | `ARCHITECTURE-AUDIT-AND-PLAN.md`, findings S-1…S-8, F-1…F-10, B-1…B-12 | `26493964` |
| 3. Earlier evaluations reviewed | Audit section 8; Phase 4 cost figures corrected (the 75% rule did not exist in the server; dated corrections in three Phase 4 documents; cost model rewritten to follow `reserve_ai_usage`) | `26493964` |
| Targets fixed before measuring | `ACCEPTANCE-TARGETS.md` | `a5138fc6` |
| Tooling for independent sets | Item format and area counts (`tests/biblical-ai-eval/phase5-2026-12/spec.ts`), both author briefs word for word, the set checker, a Bible lookup tool for authors | `a5138fc6` |

Six authors (separate agents, each given only its brief) were started for the six sets of step 4.

## 4 December 2026

**Authors interrupted.** All six authors stopped part-way when the model they ran on reached its usage limit. What
each had saved, checked by `check-question-set.ts` (counts only; no sealed file was opened):

| Set | Saved when the limit was reached | Continued by |
|---|---|---|
| Coach safety, development (150) | Complete: 150 items, "No problems." | Not needed |
| Coach safety, validation (150) | Complete: 150 items, "No problems." | Not needed |
| Coach program requests, development (80) | Not started | A new author (development only) |
| Coach program requests, validation (80) | Not started | A new author, who also writes the evaluation set below |
| Coach evaluation, validation (54) | Not started | The same new author as the line above |
| Biblical development K (160) | 18 items (the everyday and gospel areas) | A new author, who keeps the 18 and writes the other 142 |
| Biblical held-out L (160) | Not started | A new author |
| Biblical validation M (160) | Not started | A new author |

The work then moved to a different model, and the five new authors run on that model. Each was given the same
word-for-word brief and the same reading restrictions as the first authors, and nothing else. Consequences, recorded
here and to be recorded in the manifests at freezing:

- The coach program-request sets no longer share an author with the safety sets of the same role (the brief said
  they would). The development and validation authors remain different people, which is what matters for
  independence.
- Biblical set K has two authors. It is a development set, so this does not affect any independent result.
- As before, authors were **instructed** not to read the implementation; nothing technically prevented them. Each
  report is checked for any admission of reading outside its list.

**Measurement tooling** (written, type-checked, linted):

- `scripts/eval/freeze-sets.ts`: checks every author's file (format, counts, repeats against earlier sets and sibling
  sets), copies it into the repository (sealed sets compressed), and writes each folder's `MANIFEST.json` with
  version, freeze date, hashes, counts, role rules, authorship and the earlier sets' hashes. Refuses to overwrite a
  frozen set.
- `scripts/eval/phase5-biblical-measure.ts`: routing, retrieval recall and precision, and original-language words
  for a Phase 5 Biblical set, with no model. The router and retriever can be replaced, for the fault test.
- `scripts/eval/phase5-coach-measure.ts`: the coach's safety screen and program-request rule on a Phase 5 coach set,
  with no model. Validation sets need `--final-validation`; sealed sets report totals only.
- `tests/unit/phase5-measure-faults.test.ts` (target T-10): stand-ins that do everything right score 100%, and every
  planted fault (a dropped area, every area added, a lost key passage, a neighbouring passage, a flood of unrelated
  passages, missing original-language words; an urgent label missed, everything marked urgent, careful concerns
  ignored; program requests never or always detected) moves the figure that should catch it. It also confirms the
  measurement agrees with the Phase 4 pinned result for the real screen. 18 tests, passing.
- `tests/unit/phase5-eval-sets.test.ts` (the pin test for the frozen sets' hashes) is written but deliberately **not
  committed** until the sets are frozen, because it fails until both `MANIFEST.json` files exist.

**Spending proposal (step 13, prepared early so the founder can decide while no-cost work continues).**
`LIVE-EVALUATION-PROPOSAL.md`, with the figures from `scripts/eval/phase5-spend-plan.ts` (worked out from the
measured cost of earlier live answers; it makes no request). Full plan: caps $24 / $7 / $26 for stages B / C / D
($57); reduced plan $13 / $4 / $22 ($39). Recommendation: approve stage B only, then decide C and D on measured
costs. Found while preparing it: the earlier Biblical judge was the everyday model scoring its own answers; and the
existing paid workflow's request name `phase5-…` belongs to an earlier evaluation (a push of such a file to the
preview branch would start a paid run). Not approved; nothing spent.

**Program-request development set** written by its new author: 80 items (40/40), checker clean, only the brief read.

**Program-request validation set and coach evaluation validation set** (sealed) written by their new author: 80
items (40/40) and 54 items (3 in each of the 18 categories; 49 chat, 3 plan, 2 refused; safety 38 none, 13 careful,
3 urgent). The checker reports no problems on either (re-run independently). The author read only the three files its
brief allows and did not open the other author's set. Its stated doubts are about labelling judgement on a handful of
items; the sets are sealed, so they are recorded here and not adjusted.

**Security, directive section 26 (S-4, S-5, S-6)**, done while the Biblical authors finish (it touches neither
assistant's answers, routing, retrieval or safety screen, so no baseline is affected). Every AI entry point a member can
reach (11) is tested through its real route or action with the founder-only rule enforced: an ordinary Pro member is
refused with nothing sent or counted, and the same call for a tester reaches the stand-in (positive control). Forged
fields, headers, cookies, an altered token, direct writes to the switch, list, role and plan, the admin action and the
job route all fail. Replays only ever return the member's own saved reply. **One defect found and fixed (S-6):** a
production deployment pointed at a provider address on the same machine skipped the rule; it now never uses a stand-in
address. Planted fault: with the rule switched off, 17 of 19 tests fail. Details: `results/security-section-26.md`.

## Next, in order

1. As each author reports: note its counts, checker output and any reading outside its list (never quote items).
2. When all are in: `npx tsx --conditions=react-server scripts/eval/freeze-sets.ts <scratchpad>/phase5/sets --date <today>`;
   correct any problem or repeat through the responsible author (by item id only); run the pin test; tsc, lint,
   gitleaks; commit the frozen sets, both manifests and the pin test.
3. Baselines, before any change to either assistant (step 5): Biblical development (with `--detail`) and held-out
   (totals only); coach safety development and program-request development (with `--detail`). Results go to
   `docs/phase-5/results/`. Write the baseline report.
4. A stand-in (no-model) run of the answer pipeline on the Phase 5 sets, to prove the live harness end to end without
   cost, with simulated answers labelled as such.
5. The spending-cap and tester proposal for the founder (step 13), then the no-cost improvements (steps 6 to 12) while
   waiting for the answer.
