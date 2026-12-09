# Phase 5: Biblical AI retrieval, round 3 (relevance of what is given)

Status: **development round 3 done (no cost, no model calls, no network, no downloaded models). Measured once on two
fresh blind sets: no gain (168 of 288 key passages, against 169 before). The code was NOT merged**; it is kept for
review as `retrieval-round-3-not-merged.patch` (made against e13ccabe). See "Blind measurement" at the end.

- **Recall on the development set did not rise.** It is 262 of 628 key passages, as before. Measured several ways, no
  mechanism tried this round raised recall beyond noise.
- **What changed is precision.** Two small relevance checks hold back weak candidates:
  - passages per question fall from 10.94 to 10.74, and verses from 50.2 to 50.0;
  - in a manual check of 40 development questions, passages judged unrelated to the question fell from 175 to 162. The
    key, related and borderline counts were unchanged on net.
- One homonym fix stops "job" (work) from bringing in the book of Job.
- **Blind results are pending.** They will be measured once, by someone else, on sets this round never saw.
- **Nothing here shows that live answers are better.** Only which passages retrieval returns was measured.

Round 3 changes only which passages are given. It does not touch:

- the system prompt, the routing, the grading or the retrieval budgets;
- access to Biblical AI (still disabled for public members).

## What the round set out to do, and what it found

The brief asked for stronger topic classification, semantic retrieval, query expansion, cross-reference discovery and
reranking, without inflating recall with unrelated Scripture.

Before building anything, two measurements set the limits on what any of these could do.

1. **The candidate pool is the ceiling, not the order.** Every candidate retrieval already builds was ranked, and recall
   was measured at larger budgets:

   | Budget | Recall |
   |---|---|
   | Current | 262 |
   | 2× | 308 |
   | 4× | 348 |

   The budgets may not be raised. And at every budget, the candidates left out have a lower key rate than the weakest
   group already given. So reordering the existing candidates can gain only a few keys.

2. **About half of what is given is unrelated.** I read every non-key passage given for 20 random development
   questions (seed 20261209):

   | | Count |
   |---|---|
   | Passages | 205 |
   | Key | 29 |
   | Related (R) | 47 |
   | Borderline (B) | 29 |
   | Unrelated (U) | 100 |

   The unrelated passages came from:

   | Source | Unrelated passages |
   |---|---|
   | Curated topic passages | 44 |
   | Cross references | 28 of 42 given |
   | Further (search/fusion) candidates | 26 of 34 given |
   | Language words | 2 |

So the round turned from finding more to holding back what is clearly off subject.

## Mechanisms kept

All are in `src/server/bible/candidate-relevance.ts` and `src/server/bible/question-vocabulary.ts`. They are wired in
`src/server/services/biblical-ai-retrieval.ts`, and their settings are in `RELEVANCE`.

1. **Search-only check** (`searchOnlyMinWords: 2`).
   - A further candidate proposed **only** by the word search must contain at least two distinct distinctive words of
     the question.
   - Distinctive means a weight of at least 0.4, with the BSB forms each word stands for: "worry" also matches
     "anxious".
   - One shared word ("perfect", "year", "cross" in a tattoo question) is too weak.
   - A candidate that another source also proposes is not checked.
   - **Floor** (`minPassages: 3`): the check never leaves a question with fewer than 3 candidates; the first candidates
     it held back make up the number. Without it, one development question (and the test question "Should Christians
     celebrate Halloween?") was given nothing at all. 3 is the fewest passages any development question was given
     before the change.
2. **Cross-reference check** (`crossReferenceMinWords: 1`).
   - A cross reference must contain at least one distinctive word of the question, or be proposed by another source.
   - Example of what it removes: "Daniel had a dream" given for a question about the Son of Man.
3. **Everyday names** (`everydayNames`).
   - Some Bible person or place names are mostly written lower-case by members, as an ordinary word, in routing
     training questions that use capitals elsewhere. Such a name, written only lower-case in a question that
     capitalises other words, names no topic.
   - The list is built from `data/routing/training*.json`, not from any evaluation set, and restricted to words whose
     first original-language entry is a person or place.
   - Today it holds only "job": lower-case in 12 such questions, capitalised in 7. No other name was written
     lower-case more than 3 times.
   - A question written all in lower case keeps both readings.

The two word counts were set before the recall measurement, by analogy with how curated passages are matched one by
one. They were then checked on a grid (search 0–3 × cross reference 0–2): every setting found 259–264 keys, against 262
without the checks.

## Development set: before and after

Development set: `tests/biblical-ai-eval/phase5-2026-12/development.json` (160 questions, 628 key passages). This is
the only set used this round. The baseline is commit e13ccabe.

| | Before | After |
|---|---|---|
| Recall | 262 / 628 (41.7%) | 262 / 628 (41.7%) |
| Passages per question | 10.94 | 10.74 |
| Verses per question | 50.2 | 50.0 |
| Passages given that are key | 279 / 1750 (15.9%) | 277 / 1718 (16.1%) |
| Fewest passages given to a question | 3 | 3 |

- **Paired comparison.** Keys gained in 2 questions and lost in 2 (sign test p = 1). The bootstrap 95% interval for the
  change in keys found is [−4, +4].
- **Questions changed.**
  - 142 of 160 questions are given the same number of passages.
  - 15 are given fewer: by 1 (7 questions), 2 (4), 4 (1), 5 (2) and 7 (1).
  - 3 are given more: 1 or 2, where a topic freed by the "job" fix let another fill its place.

**Cross-validation.** No weight was fitted for the kept mechanisms; only the two thresholds were checked on the grid.
Choosing the best grid point on four fifths and scoring the rest:

| Scheme | Keys found | Baseline |
|---|---|---|
| 5-fold CV, seed 1 | 262 | 262 |
| 5-fold CV, seed 2 | 262 | 262 |
| 5-fold CV, seed 3 | 264 | 262 |
| 5-fold CV, seed 4 | 264 | 262 |
| 5-fold CV, seed 20261209 | 264 | 262 |
| Leave one area out | 264 | 262 |

The folds almost always pick search check 2 **without** the cross-reference check (264 in sample). The cross-reference
check costs 2 keys on the development set. It is kept for precision: in the manual check the unrelated cross references
fall by 13, while the related and borderline ones stay the same on net. Leaving it out is a defensible alternative.

## Manual relevance check

Each non-key passage given was read against its question and marked:

- related (R): on the question's subject;
- borderline (B);
- unrelated (U): a different subject, typically a homonym or a single shared word.

There were two samples of 20 questions each:

- **Sample 1.** Seed 20261209; questions 6, 11, 40, 46, 49, 58, 61, 63, 67, 70, 73, 84, 95, 101, 107, 109, 111, 138,
  144, 157.
- **Sample 2.** Seed 2, excluding sample 1; questions 8, 10, 16, 23, 25, 43, 47, 60, 75, 79, 90, 106, 108, 112, 117,
  127, 130, 147, 149, 159.

| | Passages | Key | R | B | U |
|---|---|---|---|---|---|
| Sample 1, before | 205 | 29 | 47 | 29 | 100 |
| Sample 1, after | 197 | 29 | 46 | 30 | 92 |
| Sample 2, before | 211 | 29 | 60 | 47 | 75 |
| Sample 2, after | 207 | 29 | 61 | 47 | 70 |
| **Both, before** | 416 | 58 | 107 | 76 | **175** |
| **Both, after** | 404 | 58 | 107 | 77 | **162** |

- **Passage by passage.** 37 passages left the 40 questions' output: 27 U, 5 R and 5 B. 25 came in, mostly cross
  references that moved up into the freed places: 14 U, 5 R and 6 B. The net change is 13 fewer U, R unchanged and 1
  more B.
- **By source.** The unrelated cross references fell from 28 to 20 (sample 1) and from 16 to 11 (sample 2). Unrelated
  further candidates were unchanged in both samples once the floor was added. Unrelated curated topic passages (44 and
  40) were untouched, and remain the largest group.
- **Caveats.**
  - The judge was me, the same agent that built the checks.
  - Sample 1 was read before the checks were designed, and informed them.
  - Sample 2 was read after the settings were frozen, but not blind to which output was which.
  - Two passages new to the "after" output (both for one question about the authorship of Hebrews) were judged U.

## Ablation (development set)

| Variant | Recall | Passages/q | Verses/q | Key share |
|---|---|---|---|---|
| All three (final) | 262 | 10.74 | 50.0 | 277 / 1718 |
| Without the search-only check | 260 | 10.78 | 50.2 | 275 / 1725 |
| Without the cross-reference check | 264 | 10.91 | 50.0 | 281 / 1745 |
| Without everyday names | 262 | 10.74 | 50.1 | 277 / 1718 |
| Search-only check alone | 264 | 10.91 | 50.1 | 281 / 1745 |
| Cross-reference check alone | 260 | 10.78 | 50.2 | 275 / 1725 |
| Everyday names alone (3 questions change) | 262 | 10.94 | 50.2 | 279 / 1750 |
| None (= baseline e13ccabe) | 262 | 10.94 | 50.2 | 279 / 1750 |

## Mechanisms tried and rejected

| Mechanism | What was built | Result | Why rejected |
|---|---|---|---|
| **Topic classification** | BM25 classifier over each of the 416 topics' title, aliases and passage text, as a ranked list in fusion and as a gate | Its top 3 topics would add 26 keys in 734 passages (3.5% key rate). In fusion: weight 0.3/0.6 gives 264, weight 1 gives 260–261, others 262. | Within noise, and it adds mostly unrelated passages. Round 2's "88% of keys are in some topic" overstates what is reachable: the lead topic is usually already matched by the rules. |
| **Secondary-topic gate** | Hold back second and third topics unless the classifier supports them | Secondary topics hold 35 keys in 284 passages (12%), against 171 / 546 (31%) for lead topics. | No classifier feature separated the useful secondaries. |
| **Semantic retrieval (LSA)** | PPMI + randomised SVD over the BSB (4,412 terms, 0.8 M non-zeros, 3 s build, about 124 MB heap), as an expansion list | 259–260 | Lower recall, and mean latency 58–66 ms. Its neighbours are associations, not synonyms: worry → choke/unfruitful, rich → honor/poor. |
| **Synonym list** | Not built | | The vocabulary gaps found in routing questions were mostly doctrinal terms or names already handled. |
| **Pseudo-relevance feedback** | Expand the query with terms from the top passages | 263–265 across settings | Noise-level; adds drift. |
| **Cross-reference discovery** | Inbound links; consensus of at least 2 sources | Inbound: 261–262. Consensus ≥ 2: 253 (−9). | No single cross-reference feature separates key passages. |
| **Coherence reranker** | Moves curated and further candidates forward by how many of the question's anchor passages they are linked to by cross references | See below | Not supported under cross-validation, and it broke a pilot ordering test. |

**The coherence reranker in detail.** Anchors were named, follow-up, echo and planner passages, plus each topic's first
passage. The reranker only exchanged places among movable candidates.

- **A bug in the first version.** It added the bonus directly to priority, so boosted candidates could pass protected
  ones. This broke 8 existing tests and inflated the early numbers (269 in sample). Those numbers are withdrawn.
- **After the fix,** across weights 0–120:

  | Measure | Keys found | Baseline |
  |---|---|---|
  | In sample (weight 50, the best) | 267 | 262 |
  | 5-fold CV, by seed | 261, 265, 264, 264, 265 | 262 |
  | Leave one area out | 264 | 262 |

- It reordered the top passages of the pilot question K-011, which a test pins.
- The code was removed. A copy is kept outside the repository with the analysis scripts.

## Latency and memory

Measured in separate processes over the 160 development questions: one cold pass, then 3 warm passes, two runs each.

| | Baseline | After |
|---|---|---|
| Mean | 40.4–40.6 ms | 38.0–40.0 ms |
| p50 | 26.9–27.4 ms | 25.8–27.7 ms |
| p95 | 127.9–133.9 ms | 121.8–125.2 ms |
| Heap after GC | 159 MB | 159 MB |
| RSS | 761–809 MB | 792–800 MB |
| Cold first pass | 7.9 s | 7.5–7.7 s |

No index is added. The checks read passage words through the existing text cache.

## Honest limits

- **No recall gain.**
  - The development differences (±2 keys of 628) are far inside the noise: the bootstrap interval is ±4 keys.
  - Round 2's blind differences were also within noise (204 → 205 of 289).
  - With about 120–160 questions per set, effects of 0.5–1 point cannot be detected.
- **The precision gain is small and judged by one reader.** 13 fewer unrelated passages in 40 questions is about one
  every three questions. Most unrelated Scripture still comes from curated topic passages triggered by a word, which
  these checks do not touch.
- **Homonyms and false triggers seen but not fixed:**
  - "stressing" → anxiety;
  - "worship leader" → worship;
  - "Sunday" → sabbath;
  - church names ("Gospel Tabernacle" → tabernacle; "Fellowship" → fellowship);
  - "atheist friend" → friendship;
  - "worried" → anxiety where the subject is elsewhere;
  - "9 year old" → a Passover search hit.
- **The search-only check can drop a related passage** when the question's word has no BSB form. For "cremation versus
  burial", Abraham buying a burial cave (Genesis 23) shares only one counted word and is held back.
- **The everyday-names rule counts any capital after the first letter** (other than "I"). So "why did God allow job to
  suffer" is read as the word, not the man.
- **The floor of 3** keeps questions from being left with nothing. But it then gives the first held-back passages,
  which may be unrelated.

## Tests

`tests/unit/biblical-ai-retrieval-relevance.test.ts` (new) covers:

- distinctive words and their matches;
- both checks and the floor;
- determinism within the limits;
- everyday names: "job" in; Satan, Pilate, David, Moses, "deity" and "hesed" out; all-lower-case questions; a first-job
  question not given the book of Job, and a question about Job still given it.

The Biblical AI and Bible unit suites pass (1593 tests), as does the held-out key test. `tsc` and `eslint` are clean.

## Blind measurement

Two fresh sets (A and B, 50 questions each, 288 key passages, key passages from all 66 books; 12 genres, 15 quick /
25 standard / 10 deep per set, 6 follow-ups per set) were written on 9 December by a separate agent that did not read
the retrieval code, the topic index or any other set. SHA-256 before measuring: set A `7ac8f4ad…ab001`, set B
`30b5f97b…cb122` (full hashes in the scratch record; verified again before each run). The developer of this round never
saw them. Measured once on the code before this round (9927360a, retrieval identical to e13ccabe) and once on this round
(8eeffe4a), with the same measure as the earlier fresh sets. Questions and keys were not read by the person measuring.

| | Before | Round 3 |
|---|---|---|
| Set A recall | 91/144 (63.2%) | 91/144 (63.2%) |
| Set B recall | 78/144 (54.2%) | 77/144 (53.5%) |
| Both | 169/288 (58.7%) | 168/288 (58.3%) |
| Passages per question (A / B) | 10.80 / 10.44 | 10.72 / 10.08 |
| Verses per question (A / B) | 53.6 / 51.7 | 52.4 / 51.4 |
| Key share of passages given (A / B) | 15.0% / 14.0% | 15.1% / 14.1% |

Missed key passages by how far the given passages were from them (before, both sets): 72 of 119 were in a **book**
retrieval gave nothing from, 38 in the right book but another chapter, 3 in the right chapter, 6 within five verses.

**Decision: not merged.** No recall gain on blind questions, one key passage lost, and the precision gain is small and
was judged only by the developer. A spot check also found a question it made worse ("I lost my job, what does the Bible
say about work and provision?" lost Colossians 3:22-24 and Genesis 2:15 and still gave chapters of Job), and the
everyday-name rule did not remove Job chapters from "stress at his job". The live code stays at round 2.

**What this round and round 2 show together.** On blind questions recall sits near 55-63% whatever local, no-cost
mechanism is added (lexical topic classifier, co-occurrence semantics (LSA), pseudo-relevance feedback, cross-reference
discovery and consensus, reranking, name chapters). Most misses are in books the question's wording never reaches: the
member's words and the key passage share no vocabulary and no curated topic. Options that could move this (each needs a
founder decision):

> **Correction (9 December 2026).** An earlier version of this list said both of the first two options were "not
> started" and that the planner "was never measured on recall". Both statements were wrong: they had been measured on
> 30 November (docs/biblical-ai/RETRIEVAL.md, third round; docs/biblical-ai/EMBEDDINGS.md). Every recall figure in this
> document was measured with the planner **off**. See docs/phase-5/PASSAGE-PLANNER-INVESTIGATION.md.

1. **Semantic embeddings** of every passage and of the question. *Benchmarked on 30 November and not adopted*
   (EMBEDDINGS.md): a small open model (bge-small-en-v1.5, MIT) run locally added at most 0.9 points without the planner
   and at most 0.3 points with it, for a 300 MB runtime, a 133 MB model and 48 MB of vectors.
2. **The passage planner** that already exists (off; `BIBLICAL_AI_PASSAGE_PLANNER`): the everyday model suggests
   passages, each checked against the BSB. *Measured live on 30 November*: blind set E 51.7% → 84.2%, independent sets
   A/B/C 62.3% → 86.5%, $0.000124 a question (RETRIEVAL.md). Replayed through today's retrieval on 9 December, at no
   cost, it still gives 78.6-87.3% on those sets and 60.0% on Phase 5 set K (planner off: 41.7%).
3. **A theologian-led expansion of the curated topic index**, with every question pattern a member might use; no
   running cost, weeks of reviewer time.
