# Biblical AI: Scripture retrieval (2026-11-30)

**Verified locally, with no model and no API cost.** None of this has been tested on the live models yet: the effect on
answers needs a paid retest, which needs the owner's approval (the remaining $0.82 of the evaluation budget is
untouched). The curated topic index is **pending qualified theological review**.

## Why

The live evaluation and its retest found that retrieval put only **12%** of the passages a question needs in front of
the model (EVAL_FINDINGS.md R-1). The model named about half of them from memory but couldn't quote them, so answers
paraphrased, quotations were removed, off-topic passages led answers and language questions without data were declined.

## How it works now

One retrieval for every question, over all 66 books and 1,189 chapters of the BSB, from the app's own verified data
(nothing fetched from the web). Passages come from, in order of trust:

| # | Source | What it does | Files |
|---|---|---|---|
| 1 | Named references | "Jn 3:16", "First Peter 5:7", "II Timothy 2:15", "Romans chapter 12", "ecclesiastes 12 13", "Ps. 51", the passage being studied | `lib/biblical-ai/references.ts`, `lib/bible/reference.ts` |
| 2 | Follow-ups | "verse 28", "the next verse", "what happened after that", "where else is it told", "did Jesus quote it", resolved against what the earlier question was about | `server/services/biblical-ai-retrieval.ts` |
| 3 | Curated topic and doctrine index | 466 topics (doctrines, named passages, people and events, ethics, Christian life, apologetics, covenants and institutions, messianic prophecy, 66 book overviews), 1,842 passages. **Pending theological review** | `lib/biblical-ai/topic-index.ts`, `topic-match.ts`, TOPIC_INDEX_REVIEW.md |
| 4 | Original-language words | 79,342 typed forms of Hebrew, Aramaic and Greek words (transliterations, whole words with prefixes, known loanwords) and English glosses, from STEPBible data: "tetelestai", "hesed", "the Greek word for repentance"; verified words of the verses where they occur | `scripts/build-original-language-terms.mjs`, `server/bible/original-terms.ts` |
| 5 | Ranked full-text search | BM25 over every verse, stemmed; modern wording mapped to BSB vocabulary ("worry" → anxious); words weighted by how distinctive they are in both the Bible and members' questions; gathered into passages with surrounding verses, plus the best single verses elsewhere | `server/bible/verse-index.ts`, `lib/biblical-ai/retrieval-text.ts`, `server/bible/question-vocabulary.ts` |
| 6 | Cross references | OpenBible.info cross references of the passages the question is about | `server/bible/original-languages.ts` |

Passages are assembled within each depth's budget (quick 30 verses / 5 passages, standard 60 / 10, deep 100 / 14). A
long passage is cut to the window that best matches the question, labelled with the verses actually sent; a passage
partly covered by one already chosen adds only its new verses.

**Semantic search, stated plainly:** there is no neural embedding model (none can run without an external service or
a large download). "Semantic" matching comes from the curated index, the vocabulary map, stemming, phrase matching and
the lexical (Strong's) data. This is the main reason recall on questions phrased in unexpected ways stays lower (below).

**Theological integrity.** Retrieval only chooses which BSB passages the model sees; it adds no wording or teacher. It
always sends passages with their surrounding verses, and the instructions now say so: "read each in context, use those
that bear on the question, and never string verses together out of context". The framework (FRAMEWORK.md) is
unchanged: one conversational assistant, no categories, personas, teacher profiles or separate assistants.

## Measurements (scripts/eval/retrieval-eval.ts; no model, no cost)

Recall = expected key passages that share a verse with a passage given to the model.

| Measure | Before | After | Notes |
|---|---|---|---|
| **Held-out set** (269 questions, frozen before the work), passage recall | 21.2% | **93.8%** | Measured once, at commit ffc06c10 |
| Held-out, questions with every key passage | 27.1% | 92.9% | |
| Held-out, rank of first key passage (mean reciprocal rank) | 0.265 | 0.910 | 1.0 = always first |
| Held-out, precision@5 (key passages only; a lower bound) | 17.3% | 34.0% | Other relevant passages count against it |
| Held-out **without the curated index** | 21.2% | **42.8%** | Search, references, follow-ups, languages only |
| **Development set** (the 352 live-evaluation questions), passage recall | 12.0% | **57.8%** | Its answer key was written earlier, separately |
| Language questions given verified original-language words | 52–65% | **100%** | Both sets |
| Expected original-language entries given (held-out) | 50.0% | 86.7% | 26 of 30 (90.0% after the defect fixes) |
| Direct references, every chapter of all 66 books in up to 9 styles (5,000+ cases) | not measured | **100%** | Unit test; verses the BSB leaves without text (e.g. Acts 24:7) excluded |
| Routing, held-out (all needed areas chosen) | 87.4% | **96.7%** | Learned router plus topic and language signals |
| Routing, development sets 1 and 2 | 93.5% / 93.2% | 96.1% / 95.9% | These sets were used for development in this round |
| Verses sent per question | 6.8 | 57–63 | More context; see cost below |
| Retrieval time per question | 13 ms | 2–3 ms (median) | First question per server process loads the index: about 0.6 s, 70 MB |

### Read these numbers with care

- **The held-out figure overstates independent performance.** The same author (Claude, in this session) wrote the
  held-out questions and the curated index. The questions were frozen and committed first and never used for tuning,
  but both reflect the same idea of which passages are central. Without the index, held-out recall is 42.8%. The
  development set's 57.8% (an answer key written separately, with more and more specific passages per question) is the
  more cautious estimate for questions phrased by others. The truth for real members is likely between the two.
- **The 90% recall target is met only on the held-out set, with the caveat above; it is not met on the development
  set.** Closing that gap needs a semantic (embedding) search, a larger index reviewed by a theologian, or both.
- After the one held-out run, five general defects it exposed were fixed (below); the held-out figure after the fixes
  (94.0%) is not independent and is given only for completeness.
- Precision is a lower bound: the sets list key passages, not every relevant one.

### Defects found by the held-out run, fixed afterwards

1. "Ps. 51" was read as Psalm 1 (a full stop after an abbreviation taken as a separator). Shared fix in
   `lib/bible/reference.ts`; it also affected the reader and the Bible helper. The every-chapter test now covers it.
2. Long passages were cut to their first verses ("How did David beat Goliath?" got 1 Samuel 17:1–16, not the fight).
3. A passage partly covered by one already chosen was dropped instead of adding its new verses.
4. Lexical lookups could pick a proper name ("hesed" in a personal name) or a stop word as a gloss ("mean in Hebrew").
5. A three-word alias could match on one common word ("help").

### Remaining misses on the held-out set (reported, not tuned against)

22 of 269 questions missed at least one key passage at commit ffc06c10, for example: "What does the Bible say about the
church and why it exists?" (the word "church" is too common in questions to pick the topic on its own), "Why should I
believe the Bible over other holy books?" (2 Timothy 3:16 and 2 Peter 1:16–21 not retrieved), "I'm afraid all the time"
(fear passages ranked below another topic), "What does 'Abba' mean…" (only the first of its occurrences retrieved).

## Other fixes in this round (unit-tested)

| Issue (live retest) | Fix | Verified |
|---|---|---|
| Haiku's answer rejected twice for its structure (6 of 124 turns) | Mechanical shape slips repaired before the check (a string for a list, references for objects, too many items, a Strong's number with a note, unknown evidence label, long title); limits stated in the tool's field descriptions; the corrective request names the fields to fix; fields recorded for diagnosis | Unit tests; **live effect not yet measured** |
| "[quotation removed]" markers (19% of Haiku answers) | Root cause addressed by retrieval (the model now has the passages to quote). Also: a misquotation that is clearly one verse of the passage cited beside it, or (with no reference beside it) one verse of a passage given, is shown as that verse's exact BSB wording; the marker is shorter | Unit tests; zero fabricated quotations: every quotation shown is still checked word for word, and quotations spread over several verses or matching no verse are still removed |
| Multi-subject routing | Topic and language signals add areas (never remove) | 96.7% held-out |
| Original-language retrieval | Typed-form and gloss index; proper names excluded; same language as the question | 100% of language questions get verified words; 86.7% of expected entries |
| Sonnet response time (90th percentile 46 s) | Fewer corrective second requests expected (better passages, structure repair). Other levers (Sonnet's thinking setting, a smaller deep-study output limit) change quality and are **proposed only**, to be measured live | Not measured |

## Projected operating cost (needs live confirmation)

Retrieval now sends about 1,600–2,800 more input tokens per request (more passages, with context). Against that, fewer
corrective second requests should be needed. Range: retries unchanged (high) to retries falling from 1.7 to 1.3 per
answer (low), at measured prices.

| | Before (retest) | Projected |
|---|---|---|
| Haiku, standard answer | $0.0019 | $0.0017–$0.0022 |
| Sonnet, deep study | $0.062 | $0.055–$0.071 |
| Free member at the limit (60 questions a month) | about $0.11 | $0.10–$0.13 (Free cap $0.30) |
| Pro, typical (40 everyday + 5 deep a month) | about $0.39 | $0.34–$0.44 |
| Pro, heavy (300 everyday + 40 deep) | about $3.05 before caps | $2.71–$3.50 before caps; held to the $1.40 monthly AI budget |

Pricing unchanged (Free $0; Pro $24.99 a month or $149.99 a year). The caps already in the app bound the worst case.

## Test results (final code, 2026-11-30)

| Suite | Result |
|---|---|
| Typecheck, lint (whole project) | Passed |
| Unit | 5,109 passed, 1 skipped (313 files), including every chapter of all 66 books as direct references, follow-ups, topic-index validity, structure repair, verse-level BSB recovery |
| Integration (local database; includes Free and Pro limits, shared AI spending caps, access, data protection) | 710 passed, 1 skipped |
| Production build | Passed |
| Biblical AI browser tests (chat, accessibility, devices; mocked AI) | 3 of 3 passed |
| Evaluation pipeline dry run against a local stand-in (no API, temporary ledger) | 40 of 40 answered, no errors; the real spending ledger untouched |
| Adversarial inputs (1,200-character questions stuffed with references, script, repetition) | All under one second |

No paid API request was made in this round; $9.18 of $10 spent, $0.82 left.

## What needs live testing or human approval

- **Live AI testing (paid; owner approval needed):** whether answers improve (key passages quoted, fewer removed
  quotations, fewer corrective requests, Haiku structure failures, Sonnet time and cost). A retest the size of the last
  one cost $1.68; only $0.82 remains, so a meaningful retest needs a higher budget or a smaller sample (for example
  Haiku 60 questions and Sonnet 10, about $0.75).
- **Human approval:** the curated index (TOPIC_INDEX_REVIEW.md) and FRAMEWORK.md, by a qualified theologian (G-13);
  founder decisions D-17 and D-18 (READINESS.md).
- **Proposed, not built:** an embedding-based semantic search (needs an external service or a self-hosted model, a
  privacy and cost decision); a second, independently written held-out set by a different author.
