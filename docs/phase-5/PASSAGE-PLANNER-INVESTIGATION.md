# Passage planner investigation (9 December 2026)

The founder asked why the passage planner's results on 30 November (blind set E 84.2%, set G 80.8%, set F 77.7%, about
$0.000124 a question) were much stronger than the Phase 5 retrieval results, and whether earlier improvements were
lost. Everything here was done **at no cost**: no model was called and no money was spent. The ledger is unchanged
($19.5708 committed, $21.43 left of $41). Public AI stays off, the planner stays off, live budgets are unchanged.

Labels used below: **measured** (a script ran and the figure is its output), **replayed** (the planner's real
suggestions saved on 30 November run through today's retrieval, offline), **not measured** (an estimate or a reading of
code or documents).

## Short answer

1. **Nothing was lost.** The planner is still implemented, wired into the answer flow and tested, but it is **off**
   (`BIBLICAL_AI_PASSAGE_PLANNER` is not `on`). The owner approved switching it on together with Biblical AI once the
   other gates are met (docs/biblical-ai/READINESS.md, G-26).
2. **Every Phase 5 retrieval figure was measured with the planner off.** That is the whole gap. The 58.7% on the
   bible-blind4 sets, the round 3 figures and every live answer evaluation (pilot, Stage P, E, V, D) ran with
   `passagePlanner: "off"`. The only planner-on Phase 5 run was the retrieval-only pilot on set K.
3. **Replayed through today's code, the 30 November suggestions do as well as or better than they did then:**

   | Set (questions) | Planner off, today | Planner on, today (replayed) | 30 November, planner on | Precision@5 off → on |
   |---|---|---|---|---|
   | Development (352) | 63.3% | 85.9% | 85.9% | 21.8% → 32.9% |
   | Independent A/B/C | 67.4% | 87.3% | 86.5% | 29.7% → 41.6% |
   | Blind E (blind2) | 53.2% | 86.2% | 84.2% | 23.1% → 42.3% |
   | Independent F (independent2) | 47.4% | 78.6% | 77.7% | 22.1% → 41.5% |
   | Blind G (blind3) | 54.1% | 83.7% | 80.8% | 24.2% → 44.7% |
   | Phase 5 set K (160, harder) | 41.7% | 60.0% | live pilot: 57.3% | 24.9% → 43.9% |

   Fewer verses are sent with the planner on (development 62.3 → 52.9 a question; set K 50.2 → 43.4), so the gain does
   not come from sending more Scripture. Sets E, F and G were read as totals only, as before; nothing was tuned on them.
4. **Set K is harder, not a sign of a fault.** Its questions are multi-turn, pastoral and adversarial, with about 3.9
   key passages each (development: about 2). With the planner, 94.4% of set K questions get at least one key passage
   (off: 75.6%). Many remaining misses are reasonable alternatives: a second annotator writing from memory covered only
   89.4% of an answer key in November, so no retrieval method can reach 100% against one key.

## 1. Is the planner implemented, enabled and working?

- **Implemented and wired in** (read and run): `src/server/services/biblical-ai-passage-planner.ts`; called in
  `src/server/services/biblical-ai.ts` (around line 592) after the member's allowance is reserved. One tool call to the
  everyday model, `suggest_passages`, 0–6 references, at most 300 output tokens, with the previous two questions as
  context. Its cost counts in the same request's budget and per-request ceiling. If it fails or times out (15 s), the
  answer goes ahead with retrieval alone.
- **Exact BSB checking** (read and tested): `checkSuggestions` keeps only real BSB references of at most 40 verses (at
  most 6); the model returns references only, never text; the text always comes from the BSB. In November 1.3% of
  suggestions were not real passages and were dropped.
- **Enabled: no.** Off in the app, the preview and every Phase 5 live evaluation.
- **Working:** its unit tests pass (unit suite, this session). Its live behaviour was last measured in the Phase 5 pilot (the
  set K retrieval-only pilot: 360 of 628 key passages, $0.0239 for 160 questions, median 0.81 s).

## 2. Methodology then and now

| | 30 November | Phase 5 (December) |
|---|---|---|
| Measure | Key-passage recall, retrieval only (`scripts/eval/retrieval-eval.ts`) | The same script, plus live answer evaluations |
| Planner | **On**: live suggestions bought once ($0.1118), replayed offline | **Off**, except the set K retrieval-only pilot |
| Sets | Development, A/B/C, E, F, G (questions mostly about one subject) | Set K (multi-turn, pastoral, adversarial), bible-blind4 A/B |
| Limits | quick 30 verses / 5 passages; standard 60 / 10; deep 100 / 14 | Unchanged |
| Routing | Same router family; routing accuracy improved since | Current |

The sets differ in difficulty, so figures from different sets are not comparable. Comparing like with like (the same
sets, planner on, then and now) shows no regression.

## 3. Were improvements lost or affected by later work?

No (replayed). Today's retrieval with the November suggestions scores the same on the development set and 0.8–2.9
points higher on A/B/C, E, F and G. Later retrieval work (topic matching, quoted-text recognition, assembly fixes) did
not interfere with the planner. One error was found in our own documentation and corrected: the round 3 report said
the planner "was never measured on recall" and that embeddings were "not started"; both had been measured on 30
November (docs/phase-5/BIBLICAL-RETRIEVAL-ROUND-3.md now carries a correction).

## 4. Where the planner still loses key passages (set K, replayed)

Of the 250 missed key passages counted with the planner on, 36 had been suggested by the planner but were not sent, and 214 were
never suggested.

The 36 suggested-but-not-sent passages, by cause (read from each case):

- **The verse budget at quick depth (30 verses).** The planner often suggests whole chapters or long ranges; the first
  one or two fill the 30 verses and its later, shorter suggestions are dropped (K-092: Romans 3:9–24 and Romans
  6:1–14 used all 30 verses, so Mark 1:14–15 was never sent).
- **Long suggestions cut to a window that misses the key verses** (Hebrews 11:1–40 sent as 11:7–30, missing 11:1–3;
  James 1:1–27 as 1:10–25; Romans 8:1–39 as 8:17–32 plus 8:1–3).
- **The passage-count limit** (5 at quick depth; the planner may suggest 6).

**Tried and rejected (no cost, development sets only):** keeping room for the planner's later suggestions. It gained
3–5 key passages on set K but lost 3–4 on the development set, whatever the reserved size. Not kept. The better fix is
for the planner itself to suggest tighter ranges at quick depth (a prompt change, which needs the small paid test
below to measure).

**Precision.** With the planner on, curated-topic and search passages are capped at two. Some of those are unrelated
(K-023 was given Deuteronomy 6:4–9 and Proverbs 22:6; K-031 1 Corinthians 11:23–26). Dropping them entirely was
measured: recall fell (development 85.9% → 83.6%, set K 60.0% → 58.9%), so the cap of two stays. Removing the rest
needs a relevance check that understands the question (see section 6).

## 5. Fixed in this investigation (no cost)

**Unrelated original-language passages.** When the router alone guessed a question might be about the original
languages, English words were looked up as Greek or Hebrew. "Don't break character" (K-154, a question about two job
offers) sent Revelation 16:1–3 for *charagma*, the mark of the beast, and Hebrews 1:2–4 for *charaktēr*. Now an English
word is looked up only when the question itself asks about the languages; transliterations ("agape", "tetelestai",
"shalom") are still looked up without one.

| Measured (offline) | Before | After |
|---|---|---|
| Development, planner on | 85.9% | 85.9% |
| Set K, planner on | 60.0% | 60.4% |
| Language questions given verified words (development / set K) | 27/27, 14/15 | 27/27, 14/15 |
| Questions with no language cue given original-language passages (development / set K) | 12 / 15 | 10 / 13 |

A unit test covers it, and fails without the fix. Remaining: a made-up surname can still match a transliteration
(K-107, "Fitch"), recorded as an open issue.

## 6. Combining the planner with hybrid retrieval, semantic search, cross-references and reranking

- **Hybrid retrieval** (full-text ranking, curated topics, the cross-reference graph, named and quoted passages) is
  already combined with the planner: its suggestions rank just below passages the member named, and the rest fill the
  remaining room. Measured above.
- **Cross-reference discovery** runs after assembly on the chosen passages (standard and deep). It already uses the
  planner's passages when it is on.
- **Semantic embeddings: benchmarked, not adopted** (docs/biblical-ai/EMBEDDINGS.md, 30 November). See section 7.
- **Contextual reranking.** The no-cost local rerankers (co-occurrence semantics, feedback, consensus) were tried in
  rounds 2 and 3 and did not raise blind recall. The planner is in effect a reranker that understands the question,
  which is why it works. A further model-based relevance check (dropping sent passages that do not bear on the
  question) would cost about the same as the planner again; worth testing only after the planner is on.

## 7. Embedding options

| Option | Licence | Infrastructure | Measured gain | Running cost |
|---|---|---|---|---|
| Small open model run on the server (bge-small-en-v1.5, benchmarked 30 November) | MIT; runtime Apache-2.0 / MIT | 300 MB native runtime (above a typical 250 MB serverless function), 133 MB model, 48 MB of vectors, about 35 ms a question | +0.3 to +0.9 points without the planner; 0 to +0.3 with it | None per question; hosting or build changes |
| Larger or Bible-specific open model | Varies; must be checked before download | Larger still, probably a separate service | Not measured | Hosting fees (the founder does not want new hosting fees) |
| Hosted embedding service | Commercial terms | An outside service receives every question | Not measured | A small fraction of a cent a question |

Recommendation: **do not add embeddings now.** The measured gain on top of the planner is within noise, and the server
cost and new dependencies are real. Revisit only if the planner is shown to fall short in the paid test.

## 8. Can the planner choose books, chapters and passages across all 66 books first?

It already does: the model may suggest any passage in the Bible, and each is checked against the BSB. Across the 1,522
questions with saved suggestions (7,301 suggestions, 4.8 a question) it suggested passages from **64 of the 66 books**
(replayed count). This is the main reason it helps: most misses without it were in books the member's wording never
reached (round 3: 72 of 119 misses were in a book retrieval gave nothing from).

Possible extensions (not built; each changes the prompt and needs a paid measurement):

- tighter ranges at quick depth (the main cause of lost suggestions above);
- a "book and chapter first" plan for deep studies, then passages within them;
- more suggestions at deep depth (today at most 6, while deep sends up to 14 passages).

## 9. Safety, accuracy and relevance

Unchanged by the planner: the model returns references only; text is always the BSB's; the quotation check and repair,
the theological framework, crisis handling and the per-request ceiling all apply as before. The planner does not add
Scripture for its own sake: with it on, fewer verses are sent and precision@5 rises on every set.

## 10. Recommendations

1. **Run the $20 independent evaluation with the planner on**, since it is the configuration intended for members. On
   336 items the planner adds about $0.04 (estimate). This needs a re-priced request and the founder's approval; the
   prepared request has not been changed.
2. **Approve the small paid planner test below first** (at most $0.40), to confirm the planner's live behaviour on
   today's code before the $20 evaluation.
3. **Planner latency.** It adds about 0.8 s (median) before the answer starts. Running it at the same time as the
   small-model safety check would hide most of that. Built and tested without cost on 10 December
   (`biblical-ai-before-answer.ts`); the saving is not measured live.
4. Keep embeddings out; keep the cap of two non-planner passages.

## Small paid-testing proposal (not run; needs approval)

**Purpose:** confirm the planner on today's code and models, before the $20 evaluation.

| Part | What | Questions | Estimate | Hard cap |
|---|---|---|---|---|
| A (recommended) | Live planner suggestions only (no answers) on the development set, A/B/C, E, F, G and set K, then recall measured offline as in November | 1,522 | about $0.19 (1,522 × $0.000124) | **$0.40** |
| B (optional) | 18 set K questions answered twice on today's code, planner on and off; automatic checks (BSB quotations, key passages cited, cost, time), answers kept for the founder and John to read side by side | 36 answers | about $0.93 (36 × about $0.026, from the set K pilot) | **$1.00** |

- Both fit within the $41 cap together with the $20 evaluation's strict maximum: $21.43 is left, so $1.43 is spare.
  Part A alone leaves $1.03 spare; A and B together leave $0.03.
- Sets E, F and G would again be reported as totals only.
- Success for Part A: recall within 2 points of the replayed figures above, under 2% of suggestions rejected by the BSB
  check, and a median planner time under 1.5 s.
- The paid workflow needs a small stage definition for Part A that writes to the Phase 5 ledger (the November tool
  wrote to an older ledger). It will be built, rehearsed with a stand-in and priced before any request file is pushed.

## 11. Stage N: the paid test, run (10 December 2026)

The founder approved Parts A and B together with a strict maximum of $1.40 (run 48430781819, results at `427b6902`).
**$1.2564 was spent.** Full results and the side-by-side report: `STAGE-N-RESULTS.md`.

- **Part A, live (measured).** The planner was asked afresh for all 1,522 questions: 0 errors, 60 suggestions rejected
  by the BSB check (about 1%), 11 questions with no suggestion; $0.000136 a question (November: $0.000124); median
  time 0.93 s, 90th percentile 1.16 s. Recall with the fresh suggestions: development 85.6%, A/B/C 86.9%, E 85.7%,
  F 78.6%, G 81.5%, set K 62.9% (planner off: 63.3 / 67.2 / 53.2 / 47.4 / 54.1 / 41.7%). Against the success test
  (within 2 points of the November replay above), five sets pass and one narrowly fails: G is 2.2 points lower
  (81.5% against 83.7%); set K is 2.9 points higher. The BSB rejections (under 2%) and the median time (under 1.5 s)
  pass. Fewer verses are sent with the planner on, and
  precision rises on every set. E, F and G were read as totals only.
- **Tighter ranges (measured, rejected).** A variant asking for shorter ranges sent fewer verses (development 50.9 →
  43.7 a question; set K 44.3 → 40.4) and raised development recall to 87.3%, but lowered set K to 60.5% (quick
  single questions 56.8% → 53.7%), because it also asked for fewer passages. The default ranges stay. Untested next
  idea: shorter ranges without fewer passages.
- **Set K (multi-turn and hard questions).** Only 10 of its 160 questions are follow-ups; with the fresh planner they
  reach 72.5% (29 of 40 key passages), above the 62.4% of single questions. The weakest group is quick single
  questions (56.8%). Set K's answer key lists about 3.9 passages a question against about 2.0 on development, which is
  most of the gap. Of the 232 key passages still missed on set K, 202 were never suggested and 30 were suggested but
  not sent: the remaining gains are in what the planner proposes, not in what retrieval does with it.
- **Part B (complete answers).** 18 set K questions answered with the planner on and off: key passages given 39 of 66
  against 25 of 66, no final answer failing the app's checks in either arm, a blind review of both answers to each
  question, and +$0.0013 a question. Details and the review in `STAGE-N-RESULTS.md`.
