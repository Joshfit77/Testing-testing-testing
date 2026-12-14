# Biblical AI: Scripture retrieval (2026-11-30, third round: live planner test)

**What was tested how.** Retrieval: locally, with no model. The passage planner: **live** on Haiku 5.5 (GitHub run
46428447942, owner-approved, $0.1118 of a $0.25 cap), suggestions only, no answers generated. **The effect on answers
was tested live afterwards** (fifth round, below, and EVAL_FINDINGS.md "Phase 5"). The curated topic index is
**pending qualified theological review** (the condition on D-17); a separate reviewing agent's 27 findings on it were
applied (`reviews/`), which is not that review. Nothing here is human approval of any kind. Spent on Biblical AI
evaluation in total: $10.7202 (the first $10 budget plus $1.4295 of a further $2.00 the owner approved).

## Current figures (14 December 2026)

**Stage D is the latest independent evidence** (`docs/phase-5/STAGE-D-RESULTS.md`): on 62 questions drawn from the
sealed validation set, answered live with the planner off, the model was given **91 of 227 key passages (40%)**. The
target stays 90%; it is **not met on any set**, development included. The rounds below are earlier and were measured
mostly on sets that were tuned on or already seen; read their figures as history, not as current performance.

| Key passages given to the model | Development (tuned on) | Independent |
| --- | --- | --- |
| Planner off (the app's setting for members) | 439 of 694 (63.3%), development set, re-run with no model on 14 December 2026 (Stage N part A: the same 63.3%); set K 41.7% | **Stage D: 91 of 227 (40%)**; earlier independent and blind sets 47.4% to 67.2% (Stage N part A) |
| Planner on (retrieval only, live planner suggestions) | 85.6% development; set K 62.9% (Stage N part A) | 78.6% to 86.9% on earlier independent and blind sets (Stage N part A); never measured on a sealed set |

In complete live answers (Stage N part B, set K, 18 questions) the key passages given in the answer rose from 25 of 66
(38%) with the planner off to 39 of 66 (59%) with it on. Accuracy and completeness are in READINESS.md ("Current
figures"): AI-judged only, below target, and not yet judged by a qualified reviewer.

## Summary (third round, 2026-11-30)

| Question | Answer |
|---|---|
| Does the planner work? | **Yes, on retrieval.** Key-passage recall on a fresh blind set (E, 160 questions written by a separate agent and frozen unread before the test, measured once): **51.7% → 84.2%**; independent set 62.3% → 86.5%; development set 61.5% → 85.9%. Ranking and precision rose too, with the same passage budget (below) |
| Is recall at 90%? | **No.** In this round, with the planner, 84–87% on the development, independent and blind E sets; on the latest independent evidence (Stage D, planner off) 40%, above. A second careful annotator, choosing from memory, covered 89.4% of a key; the planner alone reaches 83.3–83.5%. The combination is close to what agreement between careful people allows against one answer key |
| Cost and speed | $0.000124 a question (773 input and 92 output tokens on Haiku); median 0.78 s, 90th percentile 0.88 s, added before the answer starts. 57 of 4,462 suggestions (1.3%) were not real BSB passages and were dropped; the text always comes from the BSB |
| Is it on? | **Not for members.** Biblical AI stays off for members, and `BIBLICAL_AI_PASSAGE_PLANNER` stays off in production builds. Since 10 December 2026 (founder's approval) the planner is on by default in local development (`next dev`) and in evaluation runs (`--no-planner` to leave it out), and on in the private preview. The owner has approved switching it on together with Biblical AI once the engineering, answer-quality and human theological approval requirements are met |
| Without the planner | 52–63% on independent questions; more passages can't fix it (a budget 2.5 times larger reaches only 67.9%). The limit is knowledge of which passages answer which questions, which the planner supplies |
| Is 100% possible? | Not against one answer key: two careful annotators agree on only part of each other's lists |

## Sixth round (2026-12-07): after the live pilot (no model, no cost)

**What the pilot showed.** The live pilot (Phase 5 stage P, planner off, as the app is configured today) answered two
questions from the wrong passages. "How do I become a Christian?" was given two gospel passages and then three verses
that only contain the word "Christian". A question about a friend's child with leukaemia ("If God is good and
all-powerful…") was given passages on friendship and on God's power ahead of the passages on suffering. Both were
traced to how a question's wording reaches the curated topics, not to those two questions, and corrected at the cause.
Nothing in this round is a live result: retrieval is measured locally, and **no improvement in live answers is claimed
until it is shown live** (stage R and the essential evaluations).

**Causes and corrections** (`lib/biblical-ai/topic-match.ts`, `topic-index.ts`, `retrieval-text.ts`,
`server/bible/person-names.ts`, `spelling.ts`, `server/services/biblical-ai-retrieval.ts`):

| Cause | Correction |
|---|---|
| The words of a question's setting matched whole topics: "my friend says…", "our pastor mentioned on Sunday…", "my best friend's son" | Someone who only said something, or whose something it is, and the day it happened, name no topic by themselves or as one word of a longer wording. A person who is the subject still counts ("My kids won't listen to me" is about parenting) |
| A second, weaker reading of the same words was treated as a second subject and took half the room: "good and all-powerful" gave both the problem of evil and God's power; "my job" gave Job | The longest reading wins: a topic matched only by words a stronger match uses in a longer phrase is dropped |
| One topic named, and the rest of the room filled by word search (verses that share a word with the question) | A question that names one topic is given more of that topic's passages (4 quick, 7 standard, 9 deep) before search adds anything. A second topic keeps a full share only when the question names it nearly as strongly (80%); otherwise half |
| A passage the planner chose, or the member named, that was longer than the room left was dropped and the next, shorter one sent | It is cut to the room left (when at least 4 verses remain), as a long passage already was at the start of the list |
| An alias's words in two different sentences matched ("I might lose my job. Does salvation depend on works?" matched "lose salvation") | An alias's words must stand close together in one sentence; a three-word alias matches by its words alone only when they are distinctive together |
| "John 1:1" matched 1 John; "he'll" matched hell; "every single morning" matched singleness (the stemmer drops "-ness") | A book and number is read as the reference it is; a contraction is its first word; an alias can be marked as counting only in exactly its own form (`exact`) |
| A tired member was given the fourth commandment first; "came back to church" matched the return of Christ | "Rest for the weary" is its own topic, apart from the Sabbath; the return of Christ needs "Jesus/Christ comes back" |
| A preacher's name was searched for: "Joel Osteen" brought the book of Joel, "Paul Crouch" brought Paul's journeys, and spelling correction turned "Jakes" and "Hinn" into Bible words | Names of people of today are recognised (two or more capitalised words whose last is not a BSB word, or follows a given name and is not a BSB name) and left out of topic matching, search and spelling correction. "John Mark", "Mary Magdalene", "King James Bible" and Title Case questions are untouched |
| Spelling correction changed ordinary words into Bible words two letters away ("creatine" → "creation", "legacy" → "leafy") | Two letters are changed only towards a Bible name or in a word of nine letters or more; one letter as before |
| Questions weighing a teacher, a ministry or the prosperity message had no passages of their own | New topics (pending theological review, with the whole index): testing teachers and what they teach; health, wealth and faith; healing and prayer for the sick. A question that weighs a teacher or teaching is given the first passages on testing teaching (Acts 17:10–12, 1 Thessalonians 5:19–22) ahead of the other curated passages |
| "Why did my son die?" was given the passages on the death of Christ ("son", "die") | Wordings for a named relative who has died lead to the passages on grief; they count only as a phrase ("my son died"), so "Why did the Son of God have to die?" is unchanged |
| The answer a member said they did not want was searched for ('don't just say "God has a plan"') | Quoted words straight after "don't say / tell me / give me" are left out of the search |

The index now has 470 topics and 1,898 passages (466 and 1,842 before); every passage is checked against the BSB by a
unit test, and the whole index remains **pending qualified theological review** (`TOPIC_INDEX_REVIEW.md`, regenerated,
with the additions listed at its head).

**Measured, key passages found, without the planner** (totals only; the frozen sets were not read or tuned on; set K is
the development set these changes were worked out on, so its gain is not evidence):

| Set | Questions | Before | Now | Precision@5 before → now | Verses sent before → now | Routing before → now |
|---|---|---|---|---|---|---|
| Set K (development; tuned on) | 160 | 204 of 628 (32.5%) | 240 (38.2%) | 21.0% → 25.3% | 51.3 → 51.3 | 154 → 154 of 160 |
| Retrieval development set (tuned on in earlier rounds) | 352 | 427 of 694 (61.5%) | 428 (61.7%) | 19.9% → 21.0% | 60.4 → 60.5 | n/a |
| Independent | 390 | 614 of 983 (62.5%) | 641 (65.2%) | 27.8% → 28.8% | 58.9 → 58.7 | 329 → 331 of 390 |
| Independent 2 | 300 | 363 of 846 (42.9%) | 375 (44.3%) | 20.9% → 21.6% | 57.7 → 57.5 | 269 → 267 of 300 |
| Blind | 160 | 274 of 434 (63.1%) | **269 (62.0%)** | 29.6% → 29.6% | 56.7 → 56.5 | 138 → 139 of 160 |
| Blind 2 | 160 | 210 of 412 (51.0%) | 215 (52.2%) | 22.2% → 22.5% | 57.7 → 57.3 | 140 → 140 of 160 |
| Blind 3 | 160 | 219 of 453 (48.3%) | 232 (51.2%) | 21.9% → 23.4% | 58.1 → 57.3 | 142 → 143 of 160 |
| **Wording set W (new, frozen unread)** | 160 | 264 of 560 (47.1%) | 274 (48.9%) | 24.9% → 26.2% | 52.4 → 52.0 | 151 → 151 of 160 |

Two results went the wrong way and are not explained away: the blind set lost 5 key passages (1.1 points), and routing
on independent 2 lost 2 questions. Neither set was inspected (they stay unread), so the cause is not known. No set is
sent more verses than before, so the gains do not come from sending more Scripture.

**Natural wording (set W).** Two separate agents, which did not see these changes, each wrote 40 intentions twice,
once plainly and once as a member might type it, with a list of key passages for each; the set was checked, frozen
with a recorded hash, and its questions have not been read by the engineering work
(`tests/biblical-ai-eval/wording-2026-12-07.json`). It is not a human-written set. Plain wording: 172 → 180 of 280
(61.4% → 64.3%). Natural wording: 92 → 94 of 280 (32.9% → 33.6%). **Word matching does not close this gap**: the same
intention loses about half its key passages when it is worded naturally, before and after this round. The passage
planner is the part designed for it (it reads the question's meaning, and reached 81–84% on blind sets in the earlier
rounds above); whether it does so on natural wording is a live question, to be measured on this set in stage R.

**With the planner (a replay, not a new live result).** Stage B recorded the planner's live suggestions for set K.
Replaying those recorded suggestions through retrieval locally: 361 of 628 (57.5%) on the code before this round, 370
(58.9%) now, with 42.5 verses a question (43.8 before), precision@5 44.3% (43.1%), and at least one key passage for
96.3% of questions. Of the key passages missed with the planner, counted partway through this round, 27 of 264 had
been suggested by the planner and then trimmed by retrieval; the rest the planner did not suggest.

**The pilot's two questions now** (locally): the gospel question is given 1 Corinthians 15:1–8, Romans 1:16–17, John
3:16–18 and Ephesians 2:1–10; the question about a child's illness leads with Genesis 50:15–21 and Romans 8:18–28 and
has no passage on friendship. Both are in the unit tests, with questions written for the tests on every rule above
(`tests/unit/biblical-ai-topic-matching.test.ts`).

**Known limits after this round.** A name typed without capitals ("joel osteen") is not recognised; a surname that is
also a topic word or a Bible name ("Prince", "Jeremiah") is not treated as a name. A question that names no topic and
gets no planner suggestions still fills its room from word search, which can return passages that share only a word
(a relevance floor for search results was considered and not built in this round). A teacher question without any
weighing words ("Who was …?") gets search results only. Retrieval's time is unchanged in practice (a median of
8–40 ms a question across the sets, measured while other work ran).

## Fifth round (2026-11-30): planner on the newest sets, precision cap, answers

**Planner on sets F and G** (live, run approved by the owner, $0.0614). Blind G was measured once, on the final code:

| Set | Questions | Recall without → with the planner | Every key passage | At least one | MRR | Precision@5 | Verses sent |
|---|---|---|---|---|---|---|---|
| Set F (development for this round) | 300 | 42.6% → 77.7% | | | | | |
| **Blind G (one run)** | 160 | **48.1% → 80.8%** | 58.1% | 99.4% | 0.886 | 43.5% | 47.7 |

Weakest kinds on blind G: pastoral 61.5%, ethics 69.2%, adversarial 72.4%. Planner cost $0.000124–0.000133 a question,
median about 0.75 s. Full results: `eval-results/2026-11-30-blind3-planner-results.txt`.

**Precision cap.** When the planner gives three or more passages, at most two passages from the topic index and word
search are added. A second independent relevance assessment (same method as below) rated 49.0% of passages directly
relevant, up from 45.2%, and 19.6% unrelated, down from 23.6%. The cost in recall against the keys is 0.5–1.2 points
(development 85.9% → 84.7%, independent 86.5% → 85.8%, blind E 84.2% → 83.7%), and about 11 fewer verses are sent.

**Answers with the planner** were tested live this round: EVAL_FINDINGS.md, "Phase 5". Expected passages cited in
answers rose from 53% to 72–83%.

**Still not at 90%.** Recall with the planner is 78–86% across the sets (81–84% on the two blind sets).

## Fourth round (2026-11-30): embeddings, relevance, original languages

**Embedding search: benchmarked, not adopted** (EMBEDDINGS.md). The verified BAAI bge-small-en-v1.5 model, run
locally, changed planner-enabled recall by at most 0.3 points (development 85.9% → 86.2%, independent 86.5% →
86.7%, blind E 84.2% → 84.2%) and would add a 300 MB native runtime, a 133 MB model and 48 MB of vectors. No embedding
code remains in the app.

**Independent relevance assessment** (`eval-results/relevance-2026-11-30/`). Four separate judges, who never saw the
systems, the answer key or the code, rated every passage the two systems gave for 80 questions of blind set E (876 of
887 pooled, shuffled passages rated: 2 directly relevant, 1 related, 0 unrelated). This counts passages that answer a
question legitimately though they are not in the key:

| System | Directly relevant | Related | Unrelated | Mean (of 2) | Judges' precision@5 | Questions with a directly relevant passage |
|---|---|---|---|---|---|---|
| Retrieval without the planner | 25.0% | 23.6% | 51.5% | 0.73 | 29.5% | 75.0% |
| **With the planner** | **45.2%** | 31.2% | **23.6%** | **1.22** | **59.3%** | **98.8%** |

The planner roughly doubles the share of passages a careful teacher would open and halves the unrelated ones. Still,
about a quarter of the passages sent are unrelated: these come from the other sources filling the budget; trimming them
is the next precision step (it needs care, since recall against the key would drop).

**Fresh sets, frozen before this round** (`9d03783c`): independent set F (300 questions, two separate agents) and blind
set G (160, a third agent, unread until measured once at `27f70304`). Neither has planner suggestions (that would be a
paid run of about $0.06), so both are measured without the planner:

| | Recall | Every / at least one | MRR | Precision@5 | Without the index | Entries | Language questions given words | Routing |
|---|---|---|---|---|---|---|---|---|
| Set F (development for this round) | 42.4% | 31.0% / 66.7% | 0.519 | 20.6% | 24.1% | 76.5% → 79.0% | 96.0% → 100% | 89.3% → 90.0% |
| **Blind G (one run)** | **48.6%** | 33.8% / 73.8% | 0.520 | 21.1% | 30.7% | **64.1%** (25/39) | 92.6% | 88.1% |

These newer sets were written to be harder (indirect wording), so recall without the planner is lower than on the
earlier sets; the planner gained 32–33 points on every set where it was tested live.

**Original languages this round**: cross-language equivalents from shared BSB renderings (nephesh ↔ psychē,
ruach ↔ pneuma), required both ways and used only when a question links the languages; a meaning filter that drops
same-consonant Hebrew words with unrelated meanings (racham "womb" keeps "compassion", drops "carrion"); "in the
original", the Septuagint and a choice between two renderings as language cues; quoted phrases up to 60 characters;
quoted words found in the passages retrieved. Blind G's 64.1% shows the limit plainly: of its 14 missed entries, most
are words the question doesn't name or other-language equivalents without a shared rendering.

**Licensed sources for the missing knowledge**: no openly licensed Septuagint–Hebrew alignment was found. CATSS (the
standard alignment) is CC BY-NC-SA, not usable in a paid app; STEPBible (CC BY 4.0, the app's current source) lists a
tagged Septuagint (TAGOT) as forthcoming. When it is released it would give verified equivalents.

**Routing**: 88–90% on the new sets, with no area added to raise the score. The router already chooses about 3.2 of 6
areas a question; the remaining misses are mostly judgement differences (a miscarriage question that one annotator
says needs doctrine), plus a few real gaps (textual variants such as 1 John 5:7 not routed to history). Closing them
properly needs more independently labelled training questions, not tuning to the test sets.

## Live planner test (run 46428447942)

| Set | Questions | Recall without → with | Every key passage | At least one | MRR | Precision@5 | Verses sent |
|---|---|---|---|---|---|---|---|
| **Blind E (one run)** | 160 | **51.7% → 84.2%** | 35.6% → 70.0% | 74.4% → 99.4% | 0.569 → 0.869 | 22.4% → 40.8% | 57.8 → 58.9 |
| Independent ¹ | 390 | 62.3% → 86.5% | 50.0% → 75.9% | 80.8% → 99.2% | 0.686 → 0.919 | 27.8% → 40.7% | 58.8 → 60.0 |
| Development | 352 | 61.5% → 85.9% | 53.4% → 77.3% | 74.4% → 95.5% | 0.567 → 0.821 | 20.0% → 32.7% | 60.7 → 64.0 |

¹ Its misses were read in the previous round, so it is not fully independent; blind E is the clean measure.

- Planner suggestions on their own: 83.5% (E), 83.3% (independent), 83.3% (development).
- **Without the curated index**, with the planner: 82.3% on E (35.2% without either). The planner makes retrieval
  largely independent of the curated index.
- The way suggestions are combined was decided on the development set before E was measured: moving them ahead of
  every other source changed recall by 0.1 point; 33% more verses added 2 points, so the budget was left unchanged.
  Retrieval code was frozen at `bb0e7521` before E was first measured.
- Blind E without the planner (51.7%) is lower than the earlier independent sets: its author was asked for questions
  that share few words with the passages that answer them.
- Original languages on E (one run): expected entries 69.6% (32/46) without the planner, 71.7% with it; language
  questions given verified words 100%; routing 87.5%. After reading E's misses, two general fixes (several "word for
  X" phrases in one question; Hebrew roots across a feminine ending or noun prefix) raised entries to 73.9% / 76.1%
  (not blind). Full results: `eval-results/2026-11-30-blind2-results.txt`.

## How it works now

One retrieval for every question, over all 66 books and 1,189 chapters of the BSB, from the app's own verified data
(nothing fetched from the web). Candidates, in order of trust:

| # | Source | What it does | Files |
|---|---|---|---|
| 1 | Named references | "Jn 3:16", "First Peter 5:7", "II Timothy 2:15", "Romans chapter 12", "Ps. 51", the passage being studied | `lib/biblical-ai/references.ts`, `lib/bible/reference.ts` |
| 2 | Follow-ups | "verse 28", "the next verse", "what happened after that", resolved against the passage the earlier question named. The passages the member named earlier in the conversation are given again: at most two, from the last question, or the one before when the last followed it up (Phase 5). Only a question that points back to the earlier one gets anything from it (its passages, words and topics, the next or earlier verses, parallels); a question on a new subject is retrieved exactly as if it were asked alone (Phase 5, QC-1). A verse or chapter number ("Verse 12?") always counts | `server/services/biblical-ai-retrieval.ts`, `lib/biblical-ai/follow-up.ts` |
| 2b | Passage planner (**off**; `BIBLICAL_AI_PASSAGE_PLANNER=on`) | One small request to the everyday model suggests up to 6 passages; each is checked against the BSB (real book, chapter and verses, at most 40 verses) and its text always comes from the BSB. Its cost is counted with the answer. A failure or timeout (15 s) falls back to retrieval without it | `server/services/biblical-ai-passage-planner.ts` |
| 3 | Curated topic index (**pending theological review**) | 470 topics, 1,898 passages (sixth round, above: how a question's wording reaches a topic, and how much of each topic is sent). Topics the question names (an alias), then topics whose names and passages cover most of the question's distinctive words (new); then single curated passages matched through their descriptions: the titles and aliases of the topics that list them and their BSB text (new) | `lib/biblical-ai/topic-index.ts`, `topic-match.ts`, `server/bible/annotated-passages.ts` |
| 4 | Original-language words | 79,342 typed forms of Hebrew, Aramaic and Greek words and English glosses (STEPBible data). Verified words of the verses where they occur, in a passage already found where possible | `server/bible/original-terms.ts`, `original-languages.ts` |
| 5 | Ranked full-text search | BM25 over every verse, stemmed; modern wording mapped to BSB vocabulary; words weighted by how distinctive they are in both the Bible and members' questions. New: scores spread along the OpenBible.info cross-reference graph (a verse pointed to by verses that match gains 0.4 of their score) and verses readers point to most rank slightly higher among those that match. References are left out of the search words | `server/bible/verse-index.ts`, `cross-reference-graph.ts`, `question-vocabulary.ts` |
| 6 | Cross references | Of the passages the question is about | `server/bible/original-languages.ts` |

Before any of this, spelling is corrected **for retrieval and routing only** (the model always sees the member's own
words): "trinty" → trinity, "devorce" → divorce, "Pharoah" → Pharaoh. The vocabulary is the BSB, the topic names and
the routing training questions; book abbreviations, words next to a number ("1 Thess 4:13") and typed
original-language words are never changed. Since the sixth round, the names of people of today are never changed, and
a word is changed by two letters only towards a Bible name or when it has nine letters or more.

Budgets are unchanged: quick 30 verses / 5 passages, standard 60 / 10, deep 100 / 14. A long passage is cut to the
window that best matches the question's own words; a whole chapter the member named also keeps its opening verses
(up to three) when that window leaves them out (Phase 5).

**Earlier questions in a conversation (Phase 5, QC-1, 5 December 2026).** Before, almost every later question in a
conversation kept the earlier question's passages, words and topics: in the development set's conversations, 117 of
119 questions on a new subject were retrieved with passages from the question before. Now only a question that points
back gets them (`follow-up.ts`: "Tell me more", "Verse 12?", "Is it used anywhere else?", "Why did he say that?",
"No, I meant Romans 8:38"): 0 of 119, and no question lost a key passage to an unrelated earlier one (7 of 135
before). The follow-ups' key-passage recall in the development set is unchanged (12 of 40). The router carries a word
study into a follow-up only (before, every later question in a conversation that began with one kept it); the second
part, below, takes the earlier question's other areas off a question on a new subject too.

Measured on the frozen sets in totals only, and not tuned on them (key passages, set 5 → now): development 427 of 694
and held-out 426 of 453 unchanged; independent 615 → 614 of 983; blind 274 of 434 unchanged; blind 2 213 → 210 of
412; independent 2 365 → 363 of 846; blind 3 218 → 219 of 453. Against set 6's first version, which gave every later
question the passages named before it, independent is 620 → 614 and blind 275 → 274. Routing, totals: the held-out
half of the unseen set 128 → 127 of 139 (follow-ups 22 → 21 of 24; 133 → 132 as the app routes, with its data); its
development half and the other routing sets unchanged.

**Second part: the router (Phase 5, QC-1, 6 December 2026).** The router had its own, looser test for a follow-up (an
opening such as "why", "is it" or "what if"; twelve words or fewer with any pronoun, possessives and "there"
included; or four words or fewer), and every other later question kept a little (0.3) of the earlier question's
areas. In a conversation, a question on its own subject therefore often got areas it doesn't get when asked alone,
original-language data among them ("What is grace?" after a question about the Hebrew word chesed;
"How should a church choose its elders and deacons?" after a question about Romans 8:38, found by the new
conversation test). Now a question keeps the earlier question's areas only when it points back (the test retrieval
uses) or is short (twelve words or fewer) with a personal or demonstrative pronoun other than "it" as a dummy subject
("Did they believe that too?", but not "Is it wrong to be cremated?"); every other question is routed exactly as if it
were asked alone (`lib/biblical-ai/routing.ts`). Measured on development data only, as the app routes (the learned
router with the app's topic and original-language data), each question on its own subject asked after each of seven
unrelated earlier questions:

| Questions on their own subject | Pairs | Areas changed by the earlier question, before → now | Original-language data added, before → now |
|---|---|---|---|
| Routing development set | 812 | 28.6% → 7.3% | 27 → 9 |
| Retrieval development questions | 2,464 | 37.7% → 2.9% | 82 → 11 |
| Development set K | 1,050 | 4.7% → 0.8% | 7 → 0 |
| New-subject questions written for this check | 350 | 66.3% → 6.0% | 35 → 4 |

Follow-ups keep their subject as before: 24 of the routing development set's 24, 9 of K's 10, 11 of the earlier
routing cases' 11. Retrieval's test alone would bring the changed pairs under 1%, but it loses 2 of those 24
follow-ups (91.7%, below the 93% floor for follow-ups); the small carry (0.3) kept no follow-up on any set.

Routing, totals, measured once on the final version and not tuned on (set 6 → now): as the app routes, with its
data, every set is unchanged (the held-out half of the unseen set 132 of 139 with follow-ups 21 of 24, its development
half 139 of 140, the second unseen set 215 of 220, the earliest set 67 of 70). The learned router alone loses one
follow-up on the held-out half, 127 → 126 of 139 (follow-ups 21 → 20 of 24); its development half (134 of 140), the
second unseen set (206 of 220) and the earliest set (64 of 70) are unchanged, and so is every other kind of question
on the held-out half; fewer unneeded areas are added on every set. Across both unseen sets the learned
router alone keeps 78 of 83 follow-ups (94.0%; 79 before). Three of the unit tests' floors now have no question to
spare: the first unseen set overall (260 of 279, floor 93%), its held-out half (126 of 139, floor 90%) and follow-ups
(78 of 83, floor 93%). The floors are unchanged.

**Known gaps:** a question that follows up without pointing back ("Honestly which soil am I?") is retrieved alone; of
the routing development set's 24 follow-ups, retrieval's test recognises 11, and the other 13 are retrieved as if they
were asked alone, though all 24 are routed to their subject; a short question whose pronoun stands for something in
the question itself still keeps the earlier question's areas (the changed pairs that remain above; areas only, not
passages).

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

## Why lexical retrieval alone stops at about 62%: every remaining miss, by cause (second round)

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

## Original languages (third round)

Built this round, from the app's own verified data (no model):

| Feature | How | Example |
|---|---|---|
| English → original | `english-map.json.gz`: for each BSB English word, the entries that occur in the same verses most consistently (Dice over verses), built by `scripts/build-english-original-map.ts` | "the Hebrew word translated atonement" → kaphar; "grace" (Old Testament) → chen |
| Word families | Greek: the root the lexicon names after the headword, its derivatives and siblings, and Hebrew origins the lexicon cites in Hebrew script; Hebrew: the same consonants, also across a feminine ending or noun prefix. Used for root, origin and "related" questions and in deep word studies | metanoia → metanoeō; hilastērion → hilaskomai, hilasmos; hallelujah → halal, Yah; tsedaqah → tsedeq |
| Grammar lookup | A word or phrase the question quotes from a passage it names comes first, with its parsing (searching up to 40 verses) | "what tense is 'was' in John 1:1" → ēn, imperfect; "son of man" in Daniel 7 → bar enash |
| Fixes | Book names in references are not looked up as words; loanwords are looked up however common; several "word for X" phrases in one question | "Romans 3:25" no longer adds "Roman" |

Expected entries: held-out 93.3% → 100%; independent 84.0% → 94.3% (not independent); blind E 69.6% in its one run
(73.9% after the two post-blind fixes).

What remains, by cause:

| Cause | Examples | Kind |
|---|---|---|
| The Greek or Hebrew equivalent of a word in the other Testament | nefesh → psychē, ruach → pneuma, almah → parthenos | **Not in the data** (no Septuagint alignment); the planner and the answering model know them, but the app can't verify them from its data |
| Words the question doesn't name | "the writing on the wall" (mene, tekel, peres); "Eloi" when only "sabachthani" is typed | Knowledge; the planner finds the passage, whose word data then comes from the tagged text if the passage is named |
| Language not named | "the word for 'daily' in the Lord's Prayer" (Greek implied) | Engineering possible: infer Greek or Hebrew from the passages found. Not done |
| Numbering convention | The key expects G2258 (ēn); STEPBible tags the same word under eimi (G1510), with the same parsing | Data convention, not an error |
| Families noise | Same-consonant words with unrelated meanings (racham "womb" and racham "carrion") | Lexical relationships only; the answer judges relevance |

No linguistic information is invented: every word given comes from the STEPBible lexicon and the tagged text of a
verse that is given, and the instructions say not to state what the data doesn't show.

## Projected operating cost

Retrieval sends about 57–61 verses per question (about 1,600–2,800 more input tokens than before round 1). Against
that, fewer corrective second requests are expected. At measured prices:

| | Before (retest) | Projected, planner off | Planner on (measured live: $0.000124 a question) |
|---|---|---|---|
| Haiku, standard answer | $0.0019 | $0.0017–$0.0022 | $0.0018–$0.0024 |
| Sonnet, deep study | $0.062 | $0.055–$0.071 | $0.055–$0.071 (the planner always uses Haiku) |
| Free member at the limit (60 a month) | about $0.11 | $0.10–$0.13 (Free cap $0.30) | +$0.01 at most |
| Pro, typical (40 everyday + 5 deep a month) | about $0.39 | $0.34–$0.44 | +$0.01 at most |
| Pro, heavy (300 everyday + 40 deep) | about $3.05 before caps | $2.71–$3.50 before caps; held to the $1.40 monthly AI budget | +$0.07 at most |

Pricing is unchanged (Free $0; Pro $24.99 a month or $149.99 a year). The caps already in the app bound the worst
case. Haiku stays the everyday model and Sonnet the deep-study model.

## What needs live testing or human approval

- **Done (live, approved): the planner's suggestions** (run 46428447942, $0.1118). Results above.
- **Not yet tested live: answers.** Whether answers with the planner quote the key passages, need fewer corrective
  requests, keep theological consistency and stay within time. A small answer retest with the planner on (for
  example Haiku 60 questions and Sonnet 10, about $0.75 including the planner) is the next paid step, and would need
  a new approval: $0.7093 of the $10 remains, so it fits only at a slightly smaller size (for example Haiku 60 and
  Sonnet 8).
- **Embedding search**: benchmarked and not adopted (EMBEDDINGS.md).
- **Human approval.** The curated index (TOPIC_INDEX_REVIEW.md) and FRAMEWORK.md by a qualified theologian (G-13;
  the condition on D-17). The planner's system instructions (`biblical-ai-passage-planner.ts`) should be part of that
  review: they ask for the passages "a careful, conservative evangelical pastor or Bible teacher would open first".
