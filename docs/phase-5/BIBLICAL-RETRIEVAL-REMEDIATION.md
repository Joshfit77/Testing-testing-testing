# Phase 5: Biblical AI routing, retrieval and original-language words

Status: **development round 1 done (no cost).** Routing on development set K went from 85.6% to 96.3%, and
original-language words from 11 / 17 to 17 / 17. K was used to tune both changes, so neither figure is evidence.
Recall did not move. T-1 (routing), T-2 (recall), T-3 (verses given) and T-4 (original-language words) are judged on
two other sets: the held-out set L, measured once after remediation with totals only, and the sealed validation set M,
measured once at the final validation.

These changes are all deterministic, so no model call is involved and nothing is spent. Routing chooses the
knowledge areas a question draws on (Scripture, doctrine, history, the original languages, apologetics, personal).
Retrieval then chooses the passages and the Hebrew and Greek words the model is given. Neither decides what an
answer says.

## Baseline (commit `b54b1eba`, `results/biblical-development-baseline-b54b1eba.json`)

Development set K has 160 questions, written independently and frozen on 4 December. On K:

| Measure | Baseline |
|---|---|
| Routing: every needed area chosen | 137 / 160 (85.6%) |
| Needed areas chosen | 262 / 285 (91.9%) |
| Chosen areas that were needed | 262 / 592 (44.3%) |
| Key passages given (recall) | 203 / 628 (32.3%) |
| Verses given per question | median 56, mean 51.1 |
| Passages given that are key passages (a lower bound on precision) | 212 / 1669 (12.7%) |
| Original-language words asked about that were given | 11 / 17 (64.7%) |

## Round 1: the misses, by concept

The 23 routing misses and the 6 missing words were traced to general causes. Every fix is stated in general terms
and tested with wording that is not the set's (`tests/unit/biblical-ai-phase5-retrieval.test.ts`). The tests use
fictional teacher names.

### Routing

1. **Weighing a public teacher.** Some questions ask whether a preacher, a teacher or their teaching can be trusted.
   These were sent to the personal or history areas, but not to doctrine. Routing now adds doctrine when either of
   these holds:
   - The question gives a verdict on a teaching ("false teacher", "heresy", "unbiblical", "biblically sound", "is his
     preaching biblical").
   - It names a teacher, or a teacher's role. It also says what the person follows, or what the teacher says. And it
     asks for a judgement ("should I", "is it safe", "can I trust", "is it biblical").

   No list of teachers is involved, so any teacher, named or not, is handled the same way (`weighsTeaching`).
2. **Doctrine subjects the vocabulary did not know.** These were added to the routing vocabulary, and the model was
   retrained:
   - creeds and confessions
   - the disputed books (the Apocrypha, the deuterocanon)
   - being good enough for heaven, and earning salvation
   - whether the Old Testament law still applies
   - sexuality
   - other groups' teaching about God
   - prosperity, "word of faith", manifesting and the law of attraction
   - methods of interpretation (hermeneutics, exegesis, allegory)

   Retraining alone did not route these consistently, so the same subjects are also an explicit rule
   (`doctrineSubject`). Routing only adds areas, so a question about a family member's sexuality keeps its personal
   area. Which view an answer takes on these subjects is not settled here; that is for theological review.
3. **Doubt.** Doubt about the faith itself ("losing my faith", "not sure I believe any of it"), and questions about
   whether something can be trusted ("can we trust", "how do we know"), now reach apologetics.
4. **A group's name read as the divine name.** "Jehovah's Witnesses" sent questions to the languages area, as if they
   were asking about the divine name. The divine name alone still routes to languages.

### Original-language words

5. **English words spelled like a transliteration.** These were looked up as Hebrew or Greek:
   - "Peter": *peter*, firstborn
   - "time": *timē*, honour
   - "door": *dor*, generation
   - "level", "man" and "call"

   Within the word limit, those entries could push out the word the question was actually about. An English word now
   counts as one the BSB keeps in English only if the BSB renders that entry so: the entry's gloss names the word, or
   the entry is among those the BSB's English word stands for (`keptInEnglish`). By that test, selah, sheol, hades,
   abba, ephod and shekel are still looked up; "Peter" and "time" are not.

   A first version of this test also lost rare English renderings that are useful, such as "archangel", "Purim" and
   "Messiah". The final version filters the entries of each word instead of dropping the word, and the unit tests now
   cover those renderings.
6. **Names, contractions and possessives.** Names, contractions ("don't", "I'm"), possessives and the group name above
   are no longer looked up as original words.
7. **The vocabulary of Bible study.** The spelling corrector changed "grammar" into a Bible word and "Pentecostal" into
   another form. Then grammar terms ("aorist", "participle") and English words with plain English endings ("-tion",
   "-ness", "-ical") were looked up as original words. They are now part of the corrector's vocabulary, and they are
   skipped as original words unless the word is itself a transliteration or a loanword.
8. **Quoted English renderings.** A quoted rendering with an article ("the Comforter") found nothing. Now the article
   is dropped, and the quoted word finds the original word the BSB translates that way (G3875 for "Comforter" or
   "Advocate").
9. **Words from the right verses.** For a named passage, words were taken from its opening verses only. Now they come
   from the passage's verses that match the question, filled out with the opening verses. For example, Daniel 7:13 is
   used for a question about the son of man in Daniel 7.

## Development figures after round 1 (tuned on; not evidence)

Development set K. Measured with `scripts/eval/phase5-biblical-measure.ts --set development`; the official run is
`results/biblical-development-development-r1-43224139.json`.

| Measure | Baseline | After round 1 |
|---|---|---|
| Routing: every needed area chosen | 137 / 160 (85.6%) | **154 / 160 (96.3%)** |
| Needed areas chosen | 262 / 285 (91.9%) | 279 / 285 (97.9%) |
| Chosen areas that were needed | 262 / 592 (44.3%) | 279 / 607 (46.0%) |
| Questions given an area they did not need | 156 | 156 |
| Areas chosen that were not needed | 330 | 328 |
| Key passages given (recall) | 203 / 628 (32.3%) | 203 / 628 (32.3%), unchanged |
| Verses given per question | median 56, mean 51.1 | median 56, mean 51.2 |
| Passages given that are key passages | 212 / 1669 (12.7%) | 212 / 1651 (12.8%) |
| Original-language words asked about that were given | 11 / 17 (64.7%) | **17 / 17 (100%)** |
| Language questions given any words | 14 / 15 | 14 / 15 |

**Still misrouted on K (6).** The pattern behind each:
- An everyday question that needed doctrine.
- Two questions about a public teacher that also needed history.
- One about a teacher that needed the personal area.
- A follow-up about what a word means, which needed languages.
- A misleading premise about a biblical figure that needed history.

These are left as they are. Fixing each one would mean tuning to the sentence.

## Earlier sets, run before and after (no tuning on them in this round)

Every earlier set the retrieval and routing tools can read was run before and after the change, to catch losses.
The one exception was the earlier "independent" set: three of its items were inspected to explain a temporary loss,
and that loss is gone in the final version. That set was a development set in earlier rounds. The blind sets' items
were not opened.

**Routing** (`scripts/eval/routing-accuracy.ts --with-data`):

| Set | Before | After |
|---|---|---|
| The earliest routing set | 67 / 70 | 67 / 70 |
| The earlier independent development set | 139 / 140 | 139 / 140 |
| The earlier held-out test set | 133 / 139 | 133 / 139 |
| The second independent set (never tuned on) | 214 / 220 | 215 / 220 |

On the earlier independent set as a whole, extra areas went from about 0.99 to 1.00 per question.

**Retrieval** (`scripts/eval/retrieval-eval.ts`):

| Set | Original-language entries given, before → after | Key passages given, before → after | Verses per question, before → after |
|---|---|---|---|
| independent | 100 / 106 → 100 / 106 | 615 / 983 → 615 / 983 | 58.8 → 59.0 |
| blind | 34 / 36 → 34 / 36 | 275 / 434 → **274 / 434** | 56.9 → 57.1 |
| blind2 | 37 / 46 → 37 / 46 | 213 / 412 → 213 / 412 | 57.8 → 57.8 |
| independent2 | 64 / 81 → **69 / 81** | 360 / 846 → 363 / 846 | 57.6 → 57.8 |
| blind3 | 25 / 39 → **30 / 39** | 218 / 453 → 218 / 453 | 58.2 → 58.2 |

The blind set lost one key passage. It was not investigated, so that the set stays blind. It is reported here
rather than hidden.

## Recall: the limit of retrieval without the planner

On K, recall is 32.3%; T-2 asks for at least 90%. Raising the verse limits cannot close that gap:

- With no limit on verses at all, retrieval without the planner gives only 40.6% of K's key passages.
- Directive line 966 rules out improving recall by returning many unrelated passages, and T-3 caps the median
  number of verses at 15% above the baseline (56 → at most 64).

The passages K's authors chose are mostly thematic. Take "How do I become a Christian?": its key passages, such as
Romans 10:9-13, share few words with the question. The questions most affected are about the gospel, pastoral care
and public teachers. The curated topics cover part of this, and they await theological review (D-17).

The passage planner, a small-model step that suggests passages, is switched off. In earlier rounds it raised recall
on unseen sets from about 52–63% to 81–87%. Directive line 318 asks for its use to be decided "based on measured
accuracy, latency and cost", and that needs a live run.

**Proposal for the Stage B readiness checkpoint (not approved, nothing spent):** add one planner run on K to the
$24 pilot, at about $0.02. This would measure recall, the verses given, latency and cost with the planner on and off.
Whether to switch the planner on is then the founder's decision.

## Known gaps

- Nobody but the rules' author has checked round 1. L, measured once and in totals, and M, measured once at the final
  validation, are the independent tests.
- `doctrineSubject` is a fixed list of subjects. A doctrine subject it does not name relies on the trained model
  alone.
- Routing adds an area rather than risk missing one: 156 of 160 questions get at least one area they did not need,
  and 46% of the areas chosen are needed. An extra area costs retrieval effort, but the verse limits still apply, so
  it does not raise the number of verses beyond them.
- Some of K's questions name real public teachers. This document and the tests name none of them. Any notes about
  named teachers are kept outside the repository (founder decision 9).
