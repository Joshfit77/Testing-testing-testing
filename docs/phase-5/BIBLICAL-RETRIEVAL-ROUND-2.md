# Phase 5: Biblical AI retrieval, round 2 (retrieval architecture)

Status: **development round 2 done (no cost, no model calls).** Recall on development set K rose from 38.9% to 41.9%,
with the same number of passages and verses given. **On three fresh blind sets, written outside the repository,
it did not rise.** Together they went from 204 / 289 to 205 / 289, and the blind first measurements were slightly lower.
The gain on K is therefore not shown to generalise. The changes are kept because each one is a general mechanism
that helps on K, and none of them raises the number of verses given. They are reported as unproven.

**Names switched off after review (9 December).** The name-chapter list brought a different person or thing of the
same name into a fresh-set answer (Job's Rahab, the sea monster, for a question about Rahab of Jericho): unrelated
Scripture, which the founder asked not to add for recall. Its weight is now 0. On K that costs 1 key passage (263 →
262 of 628, 41.7%); nothing was re-measured on the fresh sets. It comes back only with homonym handling. The K figures
below are from before this change.

Round 2 changes only how passages are chosen. It does not touch the system prompt, the routing, the grading or the
retrieval budgets.

## Mechanisms

All are in `src/server/bible/candidate-expansion.ts` and `src/server/bible/verse-index.ts`. They are wired in
`src/server/services/biblical-ai-retrieval.ts`.

1. **Echoes: quoted wording without a reference** (`versesEchoed`). When a question quotes a verse without naming it
   ("thy word is a lamp unto my feet"), the verse is found by its wording. Archaic forms are normalised first
   (thy→your, unto→to, hath→has …).
   - **Exact echoes** are spans of at least 5 words with at least 2 content words, found as a phrase in at most
     3 verses, with enough weight on rare words.
   - **Fuzzy echoes** are runs of at least 3 content stems in the same order in at most 2 verses, with gaps of at
     most 3 words and summed rarity of at least 12.

   A sure echo enters just below named references. It is replaced by its curated topic passage when that passage
   fits, for example a whole short psalm rather than one verse. Less certain echoes go into the fusion below.
2. **Ranked fusion of the further candidates** (`fuseCandidates`). Before this round, the places left after the
   curated topic passages went to the BM25 search alone, and those passages were key only 1.5% of the time.
   Now six ranked lists compete for those places through weighted reciprocal-rank fusion (constant 3). A verse
   proposed by several lists rises, and nothing already chosen is proposed again. The weights reflect each source's
   measured precision on K:

   | List | Weight |
   |---|---|
   | uncertain echoes | 1.5 |
   | further passages of the matched topics and the next-ranked topics | 1 |
   | search | 1 |
   | names | 0.8 (now 0, off: see above) |
   | topic neighbours | 0.55 |
   | further annotated passages | 0.5 |

   - **Topic neighbours** (`topicNeighbours`) are passages that share curated topics with the passages already
     chosen, weighted by the share of each topic that is already chosen.
   - **Names** (`nameChapters`) are chapters where a proper name in the question is most used, such as "Herod" or
     "Barnabas". A name is skipped if it is a divine title, a book name, very common or rare, or not distinctive in
     the question.
3. **Cross-reference consensus** (`crossReferenceConsensus`). Before, cross-references were taken in order from
   the first two verses of the named passages, or of the first chosen passage when nothing was named, until the
   budget was full. Now each target is scored over the first verses of every named passage,
   or of every chosen passage when nothing is named. The score is the sum of 1/(1+0.3·rank), tripled when another
   list (topics, names, echoes) also proposes the target. The number of cross-references given is unchanged.

There is no cap per book. On K a cap changed nothing, and on a fresh set it cut short a story told in one book.

## Development set K: before and after

Measured with `scripts/eval/phase5-biblical-measure.ts --set development`. The baseline is commit `c7c1757c` and the
after figure is the working tree of this commit. The result files were kept outside the repository; the
`results/` folder is unchanged.

| Measure | Before | After |
|---|---|---|
| Key passages given (recall) | 244 / 628 (38.9%) | **263 / 628 (41.9%)** |
| Questions with every key given | 24 | 28 |
| Questions with at least one key given | 119 | 122 |
| Passages given per question (mean) | 10.9 | 11.0 |
| Verses given per question (mean / median) | 50.2 / 53 | 50.3 / 54 |
| Passages given that are key passages | 260 / 1703 (15.3%) | 280 / 1724 (16.2%) |
| Routing: every needed area chosen | 96.3% | 96.3% (unchanged) |
| Original-language words given | 17 / 17 | 17 / 17 |
| Median time per question | 24 ms | 29 ms |

### Misses by type

This table comes from an analysis script outside the repository. It counts cross-references among the passages
given, so its key share differs slightly from the table above.

| Nearest passage given to a missed key | Before | After |
|---|---|---|
| Nothing from the key's book | 205 | 196 |
| Same book, other chapter | 141 | 136 |
| Same chapter, more than 5 verses away | 17 | 16 |
| Within 5 verses | 21 | 17 |
| **Missed in all** | **384** | **365** |

### Passages given that are key, by source (after)

| Source | Key / given |
|---|---|
| curated topic passages | 202 / 1054 (19.2%) |
| named references | 34 / 42 |
| echoes | 8 / 10 |
| fused further candidates (new) | 11 / 229 (4.8%; search alone was 1.5%) |
| cross-references | 19 / 352 (5.4%; was 2.8%) |

### Recall by area (keys found, before → after)

Gospel 13→15, history 7→9, discernment 24→28, public teacher 25→27, follow-up 15→17, misleading premise 13→15,
doctrinal disagreement 34→36, difficult passage 25→26, archaeology 5→6, apologetics 21→22. The other six areas
are unchanged, and none fell.

### Ablation on K

Each mechanism was switched off in turn on K only. An attempt to run the same ablation on the fresh sets was not
carried out.

| Switched off | Recall on K |
|---|---|
| fusion, cross-reference consensus and echoes | 249 (39.6%) |
| fusion | 255 (40.6%) |
| cross-reference consensus | 259 (41.2%) |
| echoes | 261 (41.6%) |
| nothing | 263 (41.9%) |

All three switched off gives 249, not 244. The difference comes from the reorganised annotated and search candidates
that the fusion is built on.

## Fresh blind sets

Three sets were written for this round and kept outside the repository: 123 questions with 289 key passages, in
OT narrative, prophets, wisdom, gospels, epistles, people and quoted verses. Each was written and hashed before it
was measured. The measuring used the same recall and precision rules as above.

Three versions were measured:

- **v1** is the first version, measured blind on set 1.
- **v2** raised the search weight to 1 and merged echoes into their topic passage. These changes were informed by
  set 1's misses, and v2 was measured blind on set 2.
- **v3** removed the per-book cap and the one-chapter-per-book rule for names. These changes were informed by sets 1
  and 2, and v3 was measured blind on set 3.

Later versions measured on an earlier set are marked post hoc.

| Set | Before | v1 | v2 | v3 (this commit) |
|---|---|---|---|---|
| 1 (45 q, 122 keys) | 88 (72.1%) | 87 (71.3%) blind | 90 (73.8%) post hoc | 90 (73.8%) post hoc |
| 2 (45 q, 101 keys) | 72 (71.3%) | 70 (69.3%) | 70 (69.3%) blind | 72 (71.3%) post hoc |
| 3 (33 q, 66 keys) | 44 (66.7%) | – | – | 43 (65.2%) blind |

Precision held level on each set:

| Set | Measure | Before | v3 |
|---|---|---|---|
| 1 | passages per question | 9.07 | 9.02 |
| 1 | verses per question | 51.9 | 51.9 |
| 1 | key share | 22.3% | 22.4% |
| 2 | passages per question | 8.89 | 8.69 |
| 2 | verses per question | 48.6 | 48.7 |
| 2 | key share | 19.0% | 18.7% |
| 3 | passages per question | 7.85 | 7.88 |
| 3 | verses per question | 46.6 | 46.7 |
| 3 | key share | 17.8% | 16.5% |

Each version's blind first measurement was below the old code. Pooled, that is 200 / 289 against 204 / 289. The
post-hoc figures are not evidence.

What the fresh sets did show:

- **Echoes generalise.** Two quoted psalm lines asked about without a reference ("weeping may stay for the
  night…", "the heavens declare…") were missed before and are found now.
- **Fusion does not generalise yet.** It mostly moves places between sources: it gains some keys and loses others
  that the search alone had placed.
- **Names misfire on homonyms and book names.** For a question about Rahab of Jericho, the name also brought in
  Job's chapters on Rahab the sea monster, and these displaced James 2. "Timothy" is skipped because it is a book
  name, so Acts 16 is still missed.

## Remaining weaknesses

1. **Topic selection is the ceiling.** 88% of K's key passages are in some curated topic, but most missed keys sit in
   topics the question did not match. 196 of the 365 misses are in a book where nothing at all was given. Fusion
   cannot fix a wrong topic choice. Better topic matching, such as semantic matching of the question to topic
   descriptions, is the next lever.
2. **Fusion's gain on K has not been reproduced on fresh questions.** Its weights were set on K's source precisions.
   On fresh sets it is roughly neutral, and it should be re-checked on the held-out set before it is relied on.
3. **Name chapters** need homonym and book-name handling: a name that is also a book should require a person
   context.
4. **Cross-references** remain only 5% key, even with consensus.
5. **Latency** rose by about 5 ms per question (median 24 → 29 ms), mostly from the echo search.
6. **Same-chapter near misses** (33 keys within the chapter of a passage given) are a passage-boundary question that
   this round did not address.

## Tests

`tests/unit/biblical-ai-retrieval-expansion.test.ts` adds 16 tests:

- echoes, both exact and fuzzy, including archaic wording and no false positives;
- fusion, its weights, exclusions and limits;
- topic neighbours;
- name chapters, including plurals and exclusions;
- cross-reference consensus;
- the retrieval budget and duplicate checks with the new sources.
