# Biblical AI: Scripture retrieval (2026-11-30, second round)

**Verified locally, with no model and no API cost.** Nothing in this document has been tested on the live models:
the effect on answers needs a paid retest, which needs the owner's approval (the remaining $0.82 of the evaluation
budget is untouched). The curated topic index is **pending qualified theological review** (D-17 was approved on that
condition). Nothing here is human approval of any kind.

## Summary

| Question | Answer |
|---|---|
| Is key-passage recall at 90%? | **No.** About 62–63% on questions written by independent authors (390 independent, 160 blind), 61.5% on the development set. 94% on the earlier held-out set, which overstates it (same author as the index) |
| Can more passages get it there? | **No.** Sending 2.5 times as many passages raises development recall only to 67.9% (below). The limit is which passages the engine can find, not how many it may send |
| What is the limit? | Lexical retrieval (words, stems, a vocabulary map, a curated index, cross references) cannot know that "If Jesus is God, who was he praying to?" needs Philippians 2:5–11. 46–51% of the remaining misses are passages listed under a topic the question doesn't name in words the index recognises, and 6–8% share no word with the question at all |
| What would close the gap? | A step that brings knowledge of which passages answer which questions: the passage planner (built, off; a simulation reached 92.5%; live test needs about $0.06–0.25 and approval), or a neural embedding search (needs an approved model source and the owner's permission) |
| Is 100% possible? | Not against one answer key: a second careful annotator listed different passages for the same questions; only half of theirs were in the key, so recall against any single key has a ceiling well below 100% |

## How it works now

One retrieval for every question, over all 66 books and 1,189 chapters of the BSB, from the app's own verified data
(nothing fetched from the web). Candidates, in order of trust:

| # | Source | What it does | Files |
|---|---|---|---|
| 1 | Named references | "Jn 3:16", "First Peter 5:7", "II Timothy 2:15", "Romans chapter 12", "Ps. 51", the passage being studied | `lib/biblical-ai/references.ts`, `lib/bible/reference.ts` |
| 2 | Follow-ups | "verse 28", "the next verse", "what happened after that", resolved against the passage the earlier question named | `server/services/biblical-ai-retrieval.ts` |
| 2b | Passage planner (**off**; `BIBLICAL_AI_PASSAGE_PLANNER=on`) | One small request to the everyday model suggests up to 6 passages; each is checked against the BSB (real book, chapter and verses, at most 40 verses) and its text always comes from the BSB. Its cost is counted with the answer. A failure or timeout (15 s) falls back to retrieval without it | `server/services/biblical-ai-passage-planner.ts` |
| 3 | Curated topic index (**pending theological review**) | 466 topics, 1,842 passages. Topics the question names (an alias), then topics whose names and passages cover most of the question's distinctive words (new); then single curated passages matched through their descriptions: the titles and aliases of the topics that list them and their BSB text (new) | `lib/biblical-ai/topic-index.ts`, `topic-match.ts`, `server/bible/annotated-passages.ts` |
| 4 | Original-language words | 79,342 typed forms of Hebrew, Aramaic and Greek words and English glosses (STEPBible data). Verified words of the verses where they occur, in a passage already found where possible | `server/bible/original-terms.ts`, `original-languages.ts` |
| 5 | Ranked full-text search | BM25 over every verse, stemmed; modern wording mapped to BSB vocabulary; words weighted by how distinctive they are in both the Bible and members' questions. New: scores spread along the OpenBible.info cross-reference graph (a verse pointed to by verses that match gains 0.4 of their score) and verses readers point to most rank slightly higher among those that match. References are left out of the search words | `server/bible/verse-index.ts`, `cross-reference-graph.ts`, `question-vocabulary.ts` |
| 6 | Cross references | Of the passages the question is about | `server/bible/original-languages.ts` |

Before any of this, spelling is corrected **for retrieval and routing only** (the model always sees the member's own
words): "trinty" → trinity, "devorce" → divorce, "Pharoah" → Pharaoh. The vocabulary is the BSB, the topic names and
the routing training questions; book abbreviations, words next to a number ("1 Thess 4:13") and typed
original-language words are never changed.

Budgets are unchanged: quick 30 verses / 5 passages, standard 60 / 10, deep 100 / 14. A long passage is cut to the
window that best matches the question's own words.

**Theological integrity.** Retrieval only chooses which BSB passages the model sees. It adds no wording, teacher or
interpretation, always sends passages with their surrounding verses, and the instructions say to read each in context
and never to string verses together out of context. FRAMEWORK.md is unchanged: one conversational assistant, with no
categories, personas, teacher profiles or separate assistants.

## How it was measured

Recall = expected key passages that share a verse with a passage given to the model.

| Set | Questions | Written by | Status |
|---|---|---|---|
| Development | 352 (694 passages) | The live-evaluation set, written earlier | Tuning allowed |
| Held-out | 269 (453 passages) | Claude, in the earlier round, before the index was built | **No longer independent** (same author as the index; its misses were read last round) |
| **Independent** | 390 (983 passages, 106 Strong's numbers) | Three separate agents (A, B, C) with no access to the curated index, earlier questions or the code | Frozen at `45eb6e72` before any optimization; only totals were looked at during development |
| **Blind** | 160 (434 passages, 36 Strong's numbers) | A fourth separate agent, same restrictions | Frozen unread at `e3292ce8`; **run once**, as the final test, at `e4522e20` |

Mechanical validation of the agents' sets (`scripts/eval/freeze-independent.ts`) only dropped references that don't
exist and trimmed ranges that end on a verse the BSB leaves without text. No question was removed for being hard.

## Results

### Independent and blind sets

| Measure | Independent: round start | Independent: final run (`e4522e20`) | **Blind: one run (`e4522e20`)** | Independent / blind: final code ¹ |
|---|---|---|---|---|
| Passage recall | 59.2% | 60.4% | **62.7%** | 62.0% / 63.1% |
| Questions with every key passage | 47.7% | 48.7% | **43.1%** | 49.7% / 43.1% |
| Questions with at least one | 80.8% | 79.5% | **85.0%** | 80.5% / 85.0% |
| Rank of first key passage (mean reciprocal rank) | 0.676 | 0.663 | **0.702** | 0.682 / 0.701 |
| Precision@5 (key passages only; a lower bound) | 27.9% | 26.9% | **29.4%** | 27.8% / 29.4% |
| Recall without the curated index | 35.6% | 39.1% | **33.9%** | 40.0% / 34.8% |
| Expected original-language entries given | 74.5% | 72.6% | **72.2%** (26/36) | 84.0% / **91.7%** (33/36) |
| Language questions given verified words | 85.1% | 86.2% | **80.8%** (21/26) | 88.3% / 100% |
| Routing: every needed area chosen | 69.5% | 81.3% | **81.9%** | 84.1% / 85.0% |
| Verses sent per question | 60.0 | 59.8 | 57.4 | 59.3 / 57.2 |

¹ **Not independent.** After the one blind run, the misses on both sets were read and general defects were fixed
(below). These figures show the fixes work on the questions that exposed them; they are not a blind measurement.

There was no blind measurement at the start of the round (the set was kept unread until the end), so the blind
column has no "before". The independent set's "round start" is the committed code when the sets were frozen.

### Development and held-out sets

| Measure | Round 1 start | Round 1 end | Final code |
|---|---|---|---|
| Development recall | 12.0% | 57.8% | **61.5%** |
| Development, every / at least one key passage | 14.2% / 20.5% | | 53.4% / 74.4% |
| Development MRR / precision@5 | 0.168 / 11.3% | | 0.567 / 20.0% |
| Development recall without the curated index | | | 31.7% |
| Held-out recall (not independent; see above) | 21.2% | 93.8% | 94.0% |
| Held-out routing | 87.4% | 96.7% | 99.6% |
| Routing development sets 1 and 2 | 93.5% / 93.2% | 96.1% / 95.9% | 97.5% / 97.3% |
| Language questions given verified words (development) | 51.9% | 100% | 100% |
| Direct references: every chapter of all 66 books in up to 9 styles (5,000+ cases) | | 100% | **100%** (unit test) |

### Budget against recall (development set; the "flooding" check)

| Verses / passages per standard question | 30 / 5 | 45 / 8 | **60 / 10 (current)** | 80 / 13 | 100 / 16 | 150 / 24 |
|---|---|---|---|---|---|---|
| Recall | 46.3% | 55.6% | **61.5%** | 63.5% | 65.9% | 67.9% |
| Verses actually sent | 27 | 41 | 61 | 69 | 81 | 95 |

Recall flattens out: the passages missing are not in the candidate list at all. The budget was left unchanged.
Reordering within the budget (search results ahead of topic passages, in several variants) was measured too: each
search passage promoted displaced a topic passage that was as likely to be right (61.0–61.4%), so it was not adopted.

### Speed

Retrieval takes about 5–19 ms per question (median) and 35–180 ms at the 95th percentile, measured while other
tests ran. The first question per server process loads the indexes: about 0.6 s. A 1,200-character adversarial
question takes under one second.

## Why recall stops at about 62%: every remaining miss, by cause

From `scripts/eval/diagnose-misses.ts`. Every missed passage on each set, with its question and cause, is listed in
`eval-results/2026-11-30-retrieval-misses-{independent,blind,dev}.txt`.

| Cause | Independent (374) | Blind (160) | Development (267) | What it means |
|---|---|---|---|---|
| Listed by a topic the question doesn't name; full-text search doesn't find it | 173 (46%) | 82 (51%) | 136 (51%) | The question needs knowledge of which passages answer it ("who was Jesus praying to?" → Philippians 2) |
| Search ranks it 31st–300th | 59 | 24 | 46 | Shares words, but so do hundreds of other verses |
| Search ranks it in the top 30, but the budget is full | 63 | 18 | 25 | Zero-sum within the budget (above) |
| Listed by a matched topic, beyond that topic's share of the budget | 39 | 22 | 33 | The topic lists more passages than fit |
| No word in common with the question | 25 | 10 | 22 | Pure vocabulary gap ("hesed" → Psalm 136:1, which says "loving devotion") |
| Ranked beyond 300th | 10 | 2 | 1 | Vocabulary gap |
| Only a cross reference of a passage given | 5 | 2 | 4 | |

**Inter-annotator ceiling.** A second, independent annotator listed passages for 118 development questions without
seeing the key. They covered 89.4% of the key with about 3.4 passages a question, but only 50.7% of their passages
were in the key. Both lists are reasonable: "the key passages" of a question are a judgement, and recall against one
key cannot reach 100% even for a perfect engine.

**Planner simulation (no cost).** Using that annotator's passages as if they were the planner's suggestions,
development recall on those 118 questions rose from 61.5% to 92.5%, MRR from 0.634 to 0.939 and precision@5 from
21.8% to 36.3%. This shows what a good suggestion step is worth; it is not a measurement of Haiku's suggestions,
which needs a paid run.

## What changed this round

| Change | Effect (measured) |
|---|---|
| Cross-reference graph ranking and reference-count centrality | Development 57.8% → about 61%; independent MRR held |
| Topic ranking by coverage of the question's distinctive words, beyond named aliases | Part of the same gain; no false matches on common words (question-side word weights) |
| Single curated passages matched through their descriptions | Part of the same gain |
| References left out of the search words; windows chosen by direct word matches | Fixed "Psalm 119" questions pulling in Psalm-wide matches |
| Spelling correction for retrieval and routing | Misspelled questions retrieve as if spelled correctly (unit tests) |
| Routing: the Scripture area always applies; a clearly named topic adds its area; named original-language words, transliterations and the divine name add languages; English words that happen to be transliterations ("phone") don't | Independent routing 69.5% → 84.1%; blind 81.9% (one run) → 85.0% |
| Original languages: concordance entries split by letter merged (H2617A/B); the word asked about always kept; two occurrences in deep studies, ranked by relevance; nearby occurrences kept together (John 19:28–30); Aramaic entries reached through their definitions (Abba) | Expected entries (independent): 74.5% at round start, 72.6% at the final run (the drop was not traced to one change); 81.1% after the spelling and transliteration fixes that followed (not independent) |
| After the final run: terms STEPBible tags as names (Sheol, Gehenna, the divine name, Messiah) are no longer skipped as personal names; English spellings given only as a sense ("hell: Tartarus") resolve; a word's own entry comes before a look-alike form (Selah, not "to forgive"); "LORD" in capitals, YHWH, Yahweh, Jehovah resolve to the divine name; a short follow-up keeps the earlier question's word | Expected entries: independent 81.1% → 84.0%, blind 80.6% → 91.7% (not blind; see note ¹) |
| Passage planner, built and tested, **off** | Simulation above; live effect unmeasured |
| Tried and not adopted | Pseudo-relevance feedback (lower recall), interleaving topic and search passages, a bonus for single strong topics, promoting search results (all measured lower) |

## Original languages: what is missing and why

Of the 36 Strong's numbers the blind set expects, 33 are now given (91.7%; 72.2% in the one blind run). The
remaining misses on both sets, separated by cause:

| Cause | Examples | Kind |
|---|---|---|
| The question doesn't name the word; knowing it needs knowledge | The Greek of Matthew 1:23 (parthenos) for a question about Isaiah's almah; Aramaic bar enash for "son of man"; hallelujah's Hebrew parts | **Knowledge, not data.** The lexicon's derivations are written in Hebrew script without Strong's numbers, so they can't be followed reliably. The planner could suggest them |
| Sibling words of a named word | hilasmos (G2434) when hilastērion (G2435) is named; the verb when the noun is named | Engineering possible (a root-family table), but it risks adding unrelated words; not done |
| Grammar questions about very short words | ēn ("was") in John 1:1 | Two-letter words can't be looked up safely as typed. Morphology data exists for verses given; the word itself isn't singled out |
| A word the English Bible translates but the question names in English only | "the Hebrew word for grace" (chen, hesed) when the gloss says "favor" | Engineering possible (which Hebrew words a BSB English word translates, from the tagged text); not done this round |

No linguistic information is invented: every word given comes from the STEPBible lexicon and the tagged text of a
verse that is given, and the instructions say not to state what the data doesn't show.

## Projected operating cost

Retrieval sends about 57–61 verses per question (about 1,600–2,800 more input tokens than before round 1). Against
that, fewer corrective second requests are expected. At measured prices:

| | Before (retest) | Projected, planner off | Planner on (adds about $0.00007–0.0002 a question) |
|---|---|---|---|
| Haiku, standard answer | $0.0019 | $0.0017–$0.0022 | $0.0018–$0.0024 |
| Sonnet, deep study | $0.062 | $0.055–$0.071 | $0.055–$0.071 (the planner always uses Haiku) |
| Free member at the limit (60 a month) | about $0.11 | $0.10–$0.13 (Free cap $0.30) | +$0.01 at most |
| Pro, typical (40 everyday + 5 deep a month) | about $0.39 | $0.34–$0.44 | +$0.01 at most |
| Pro, heavy (300 everyday + 40 deep) | about $3.05 before caps | $2.71–$3.50 before caps; held to the $1.40 monthly AI budget | +$0.07 at most |

Pricing is unchanged (Free $0; Pro $24.99 a month or $149.99 a year). The caps already in the app bound the worst
case. Haiku stays the everyday model and Sonnet the deep-study model.

## What needs live testing or human approval

- **Paid, owner approval needed.** (1) The planner's live suggestions: `scripts/eval/planner-eval.ts` runs Haiku's
  suggestion step alone over the development, independent and blind questions (about 900; no answers generated) and
  measures recall with them; estimated $0.06–0.25, capped by `--max-usd`, reserving the worst case before each call.
  The blind set is no longer blind (its misses were read after the final run), so this would be a development
  measurement on it. (2) Whether answers improve (key passages quoted, fewer removed quotations, fewer corrective
  requests): a small answer retest (about $0.75 for Haiku 60 and Sonnet 10) fits only if (1) isn't run.
- **Needs the owner's permission and an approved model source.** A neural embedding search. An attempt to try a small
  open embedding model in the scratch area was stopped by the session's safety checks (third-party model weights from
  npm), and the model hub is blocked by the network policy. It was not worked around.
- **Human approval.** The curated index (TOPIC_INDEX_REVIEW.md) and FRAMEWORK.md by a qualified theologian (G-13;
  the condition on D-17).
