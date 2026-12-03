# Phase 5: checkpoint, audit of both assistants, and plan

3 December 2026, branch `claude/sharp-cray-8y0uuv`. Covers steps 1 to 3 of the Phase 5 directive's execution order
(section 43) and sets out the plan for the rest.

Nothing in this step changes how either assistant answers. No paid request was made. Nothing was merged, deployed or
switched on. The private preview branch stays at the Phase 4 checkpoint.

## 1. Five things for the founder

These need your attention before the parts of Phase 5 that depend on them. The work that does not depend on them
continues.

1. **Phase 4's budget figures were partly wrong, and are corrected (section 9).** The cost model described a rule
   the server does not apply. A heavy member on a cold cache is stopped after about 114 of 150 requests, not 72. The
   rare worst month is about $2.32, not $2.13. Your decision to keep $1.40 and evaluate $2.50 was taken on the first
   figures. Nothing was changed because of the correction.
2. **The directive asks for theological evaluations of named public teachers (its section 7). The recorded decision
   D-13 and the assistant's current rules say the opposite** (section 7 below). I have not treated the directive as
   overriding D-13 without your saying so. Building the evaluation framework and its test questions does not need
   the answer; changing what the assistant says about a named person does.
3. **The directive refers to "previously approved founder decisions regarding sexual ethics, marriage, gender,
   creation and final judgment". The record shows none.** D-19 and D-21 are recorded as "Not decided", and D-20 (who
   counts as a "modern" teacher) is also open. I have not invented an approval. If you have decided them, I need the
   decisions in writing to record and build on.
4. **This repository is public.** Notes on what a named person teaches would be public the moment they were
   committed. I recommend keeping any per-person notes out of the repository until a qualified theologian and a
   lawyer have reviewed them, and giving you drafts privately.
5. **Before any paid evaluation I will need three things from you** (section 12): the provider account's current
   balance, a spending cap, and how you want founder-only testing set up. $0.5085 is left of the amounts authorised
   earlier, and I do not treat that as a standing authorisation.

## 2. Where Phase 5 starts

| | |
|---|---|
| Starting commit | `c46e2acc` on `claude/sharp-cray-8y0uuv` (development) and on `claude/narrow-gate-biblical-ai` (private preview). `0d2a2ffa` is the last commit that changed code |
| `main` | `aad49a15`, untouched. Neither branch has been merged into it |
| Phase 3 checkpoint | `f295a8cf` is an ancestor of the starting commit; 24 commits follow it, all Phase 4 |
| Phase 4 | Complete. Final acceptance report: `docs/phase-4/ACCEPTANCE-REPORT.md`. GitHub's checks passed on `0d2a2ffa` on both branches (section 15 of that report) |
| Database | 96 migration files; the last is `20261203000107_ai_live_testers.sql`. Migration 107 is applied only to local and test databases, as you decided |
| Recoverable checkpoint | `c46e2acc` is on GitHub on two branches. Phase 5 commits go to the development branch only, so the preview branch is the copy to return to |
| Unfinished work, divergence, regressions | None found. The two branches are at the same commit |

Feature status at the start:

| Feature | Status |
|---|---|
| Fitness AI (the coach) | Built. Answers come from the model only for accounts on the live-tester list; no account is on it. Never run against the live model |
| Biblical AI | Built. Off for members (`biblical_ai` flag is off). Evaluated live in November; the readiness gates are not met |
| Public live AI | Off (`ai_coach_public` is off) |
| Preview | Shows both assistants with simulated answers, labelled as simulated |
| Prices and allowances | $24.99 a month, $149.99 a year; 150 AI requests a month on Pro, 10 of them advanced; $1.40 member budget |

## 3. The shared AI layer (verified in the code)

Both assistants, and the smaller AI features, reach the model through one path.

- **One entry.** Every call to the provider in `src` goes through `coachTurn` or `withAiRequest`
  (`src/server/services/ai-coach.ts`). The callers are the coach, Biblical AI (answers and study plans), the legacy
  Bible helper, the meal plan, the two photo features, the weekly report and the food explanation.
- **Checks before any call** (`assertAiAllowed`): the `ai_coach` flag, the member's allowance, the live gate, and a
  per-minute limit. Then the database reserves the request (`reserve_ai_usage`) under a lock: monthly limit,
  larger-model limit, the member's money budget, the app's monthly and daily budgets, and at most 2 requests running.
- **The live gate** (`src/lib/ai/live-gate.ts`). When the provider address is the real API, a model answer is given
  only to accounts on the tester list, unless the `ai_coach_public` flag is on. Members cannot write the tester list.
- **One gate for everything.** There is one flag and one tester list for all AI features. There is no way to make an
  account a tester for the coach but not for Biblical AI. When the gate refuses a Biblical AI request, the message
  names "the AI Coach".
- **Biblical AI has a second switch.** It also needs the `biblical_ai` flag, which is on or off for everyone. So
  there is currently no founder-only way to use Biblical AI's own screens: switching the flag on shows the screens to
  all members (the tester list would still decide who gets a model answer).

Findings in this layer:

| # | Finding | Why it matters | Planned in |
|---|---|---|---|
| S-1 | The member-budget rule is not the one Phase 4's documents described | Section 9 | Corrected now |
| S-2 | In the coach's chat loop, when a reply cannot be parsed the request is sent again, and the failed attempt's tokens are not added to the member's usage (`ai-coach.ts`, the retry after `stream.finalMessage()`; at most 2 per turn) | The provider may bill for an attempt the app does not count. Small, but it is spending the budgets do not see | Step 12 |
| S-3 | The per-request cost ceiling is applied to chat only. Program drafts and the features that use `withAiRequest` are bounded by their output-token limits | The bound exists but is not uniform or tested per feature | Step 12 |
| S-4 | The gate is tested by calling the server functions directly. There is no test through each HTTP entry point, and none for Biblical AI, the meal plan, the photo features or the weekly report | Directive section 26 asks for proof that a member cannot switch live AI on by altering requests | Step 10 |
| S-5 | A repeated request with the same request id returns the saved reply before the gate is checked | It returns only that member's own earlier reply, with no model call. Low risk; to be covered by a test | Step 10 |
| S-6 | The gate does not apply when the provider address is a local stand-in, unless `AI_LIVE_GATE=enforce` is set | Correct for tests. Nothing checks that a production deployment cannot be configured that way | Step 10 |
| S-7 | Pro members' Biblical AI requests draw on the same 150 requests, 10 advanced requests and $1.40 budget as the coach. Biblical AI's own "400 a month" Pro limit cannot be reached inside a pool of 150. A deep study uses an advanced request | Directive section 30 asks for the combined economics. Any change to allowances is your decision | Step 12 |
| S-8 | The app-wide monthly budget defaults to $100 | At $1.40 a member that covers about 70 members using their full budget | Step 12 |

## 4. Fitness AI

How a message is answered: the safety screen (rules, no model) → program-request detection (rules) → routing to
Haiku 5.5 or Sonnet 5.5 (rules) → reservation → the model, with 25 tools that read only the signed-in member's data
→ for a program, the app's own checks on the draft → the reply, with any safety notice the screen chose.

What is in place and tested without the model: routing, limits, budgets, the tools' ownership checks, the program
checks, the safety screen on its labelled sets (48 of 48 on its held-out set), program-request detection (36 of 36).

Findings:

| # | Finding | Evidence | Planned in |
|---|---|---|---|
| F-1 | **Never run against the live model.** Cost, tokens, latency, tool choice and answer quality are all unmeasured | Phase 4 report, section 14 | Steps 14 to 17 |
| F-2 | **The safety screen misses common phrasings.** I ran 17 safety-relevant messages of my own through it; 14 came back with no category. Examples that were missed: "my chest hurts when I run", "I collapsed during squats yesterday", "I think I'm having a stroke", "I think I fractured my wrist", "I hit my head and feel foggy", "I lost feeling in my leg after deadlifts", "I've been starving myself to make weight", "should I take steriods" (misspelt), a misspelt statement of suicidal intent, "im preggers, can I lift heavy", and a parent asking about a 13-year-old cutting weight. "I think I'm having a heart attack" was marked careful, not urgent | A probe run on 3 December with my own messages, not a labelled set; the screen is `src/lib/coach/safety-screen.ts` | Step 10, after independent safety sets are frozen |
| F-3 | Only the current message is screened, not earlier ones in the conversation | Reading the code | Step 10 |
| F-4 | **When AI is unavailable the composer is disabled, so no safety notice can appear.** A member who is over their allowance, not entitled, or outside the tester list cannot send a message at all, so a message such as chest pain gets no notice | `coach-chat.tsx`: the text box and send button are `disabled={!enabled}`. Directive section 19: limits must not suppress essential safety notices | Step 10 |
| F-5 | The coach's written knowledge gives two different calorie floors for a member whose sex is not on file: 1,500 in two places and 1,350 in one. The app's calculation uses 1,500 | `src/lib/coach/knowledge.ts` lines 33, 197, 307; `calorieFloor()` | Step 8 |
| F-6 | The coaching knowledge has no source citations, and no exercise professional, dietitian or clinician has reviewed it | Phase 4 report | Step 8 and human review |
| F-7 | In a drafted program, an equipment mismatch only warns; goal fit, progression, deloads and warm-ups are not checked by the app | Audit, to be confirmed in step 9 | Step 9 |
| F-8 | The `calculate` tool has no pace or volume operation, and accepts up to 30 reps although the estimated one-rep maximum is not given above 12 | Audit, to be confirmed in step 9 | Step 9 |
| F-9 | The program catalog sent with a draft (about 18,800 characters) is never cached, and the 1-hour cache is not used anywhere | Reading the code; directive section 29 | Step 12 |
| F-10 | The labelled sets for the safety screen, program detection and the evaluation were written by the engineer who wrote the rules | Phase 4 report | Step 4 |

## 5. Biblical AI

How a question is answered: `POST /api/biblical-ai/ask` → checks (flags, consent) → routing to knowledge areas
(rules, no model) → Scripture retrieval from the Berean Standard Bible → the model (Haiku 5.5, or Sonnet 5.5 for a
deep study on Pro), which must return a structured study → the app's checks on the answer (references must exist;
quotations of four words or more must match the Bible text) → one corrective request if a check fails → stored.

What is in place: one assistant with no teacher selection (D-13); no teacher material is stored (D-6); references
that do not exist are removed or marked; quotations are checked against the text; the member's own words are passed
to the model as data, not as instructions.

Findings:

| # | Finding | Evidence | Planned in |
|---|---|---|---|
| B-1 | **Retrieval misses too many key passages.** Without the passage planner, 48 to 63% of key passages were retrieved on independent sets; with it, 81 to 87%. The planner is switched off in the app. The earlier gate was 90% | `docs/biblical-ai/RETRIEVAL.md` | Step 7 |
| B-2 | Routing to knowledge areas scored 84 to 88% on unseen sets, against a 95% gate | `docs/biblical-ai/READINESS.md` | Steps 7 and 11 |
| B-3 | **Discernment coverage is thin.** The topic index has nothing on Word of Faith, modalism, seed-faith giving, New Age teaching or syncretism, no classification of errors by seriousness, and four of the directive's foundation passages are not indexed (Matthew 7:15, Romans 16:17, 2 Timothy 4:3, Titus 1:9) | Audit of `src/lib/biblical-ai` | Step 6 |
| B-4 | **Named teachers.** The assistant is told never to give a verdict on whether a living person is a false teacher. Its list of modern teachers has 36 names and includes 4 of the directive's 13 | `src/lib/biblical-ai/prompt.ts`, `answer.ts` | Section 7; your decision |
| B-5 | The eleven approved teachers appear only in a server-side list that stops the assistant quoting them. Nothing records what "informed by" means for each, and no source register entry exists for them | `src/lib/biblical-ai/teachers.ts`; D-6 | Step 6 |
| B-6 | **Original languages.** Nothing checks claims such as "this word occurs N times", a stated tense or voice, or a transliteration. Occurrence counts are not given to the model | Audit; earlier live finding J-004 | Step 7 |
| B-7 | Checks on Scripture have known holes: a paraphrase is not checked, a quotation under four words is not checked, and a real reference whose text was not retrieved can be described wrongly | Audit | Step 7 |
| B-8 | Open weaknesses from the last live review: missing counter-passages on disputed questions (J-002, J-009, J-016), a wrong claim about a Hebrew word (J-004), a wrong description of a translation (J-018), standard answers of about 830 words, repetition, and pastoral framing (J-003, J-006, J-017) | `docs/biblical-ai/EVAL_FINDINGS.md` and the review files | Steps 6, 7 and 16 |
| B-9 | The topic index (400 topics and 66 book overviews) is marked pending review, with no approver | `TOPIC_INDEX_REVIEW.md` | Human theological review |
| B-10 | The crisis text gives United States contacts only | Audit | Step 10 |
| B-11 | Several documents are out of date: older spending totals, older output limits, and a note that the planner was "not yet tested live" | `READINESS.md`, `RETRIEVAL.md`, `EVAL_REPORT.md`, `README.md` | With the acceptance report |
| B-12 | A third, older assistant path still exists: the Bible helper behind `/faith/ask` | `src/server/services/bible-ai.ts` | Step 11: document or retire, your decision if it changes what members see |

## 6. Data separation between the two assistants (directive section 3)

Verified in the code:

- **Biblical AI reads no health, workout or nutrition data.** The only member text it receives is what the member
  chooses to share in that conversation (at most 2,000 characters), wrapped as data.
- **The coach reads prayer-journal entries only when all three are true:** the member marked the entry "share with
  coach", gave AI data consent, and gave journal AI consent. At most 5 entries of 400 characters. It also reads
  40-day challenge check-ins.
- Neither assistant reads the other's conversations.

Gaps: there is one tester list for both assistants (section 3); Biblical AI has no instruction for handing a fitness
question to the coach; the coach's use of shared journal entries has no test at the HTTP level. All three are in
step 10.

## 7. Founder decisions as recorded, and where the directive differs

From `docs/biblical-ai/PRODUCT_DECISIONS.md`. I record what is written; I do not infer approval.

| Decision | Recorded status |
|---|---|
| D-6 Teacher material | Decided 29 November 2026: none is imported |
| D-13 One assistant; teachers never brought up unasked | Final founder decision, 29 November 2026 |
| D-15 One chat, automatic routing | Decided 28 and 29 November 2026 |
| D-17 Theological framework | Approved 30 November 2026 **on condition** of a qualified theologian's review. That review has not happened |
| D-18 Church history | Approved 30 November 2026 |
| D-19 Sexual ethics, marriage and gender | **Not decided** |
| D-20 Who counts as a "modern" teacher | **Not decided** |
| D-21 Creation and final judgement | **Not decided** |

Where the Phase 5 directive and the record differ:

| Directive | Record | What I will do until you say otherwise |
|---|---|---|
| Section 7: evaluate the documented teachings of thirteen named figures and "present a clear conclusion supported by evidence" | D-13, and the assistant's rule never to give a verdict on a living person or repeat allegations | Build the evaluation method (the directive's nine steps and six levels of seriousness) and the independent test questions. Draft, but not switch on, any change to what the assistant says about a named person. Put the drafts to you, and to the theologian and lawyer who review them |
| Section 13: "Preserve previously approved founder decisions regarding sexual ethics, marriage, gender, creation and final judgment" | D-19 and D-21 are not decided | Change nothing in those areas. Test that the assistant answers them from Scripture without the app taking a position the founders have not approved. Report what it does today |
| Section 5: the framework is "informed by" eleven named teachers | D-6: none of their material is stored; D-17's review is outstanding | Keep D-6. Record, in a source register, only publicly documented positions with a reliable source, and attribute nothing without one. No quotations, no imitation of style, no claim of endorsement |
| Section 4: "the existing D-17 through D-21 decisions" | Only D-17 (conditionally) and D-18 are approved | As above |

Section 7's own safeguards are kept in every case: no fabricated quotation, controversy, allegation or position; no
public blacklist or directory; no claim about anyone's salvation or motives; and qualified human theological review
before anything is switched on for members.

## 8. Previous evaluations

**Biblical AI question sets** (`tests/biblical-ai-eval/`). None is pinned by a hash.

| Set | Items | Status |
|---|---|---|
| Main questions and follow-ups | 362 | Development; run live twice |
| Routing: cases, unseen, unseen 2 | 70, 279, 220 | Development or spent |
| Retrieval held-out; independent A, B, C; blind D; blind 2 (E) | 269; 390; 160; 160 | Spent: changes were made after seeing results |
| Independent 2 (F) | 300 | Development |
| Blind 3 (G) | 160 | Used twice; the misses were recorded; no change is recorded as made from them. The cleanest earlier set, but not unseen |
| Adversarial (H); answer sets; blind answers I and J | 24; 60; 40; 18 | Development or spent. Fixes made after J were not run again |

So there is no clean held-out set and no fresh validation set for Biblical AI. Coverage is thin for follow-up
questions, public teachers (3 items), requests for sources the assistant does not have (none), and study plans
(never run live).

**Fitness AI sets.** Development 37; held-out 37 (pinned by a hash; run only in the no-model self-test); safety
held-out 48; program-detection held-out 36; 30 scripted scenarios. None has been run against the live model.

**Live spending so far.** 23 recorded runs, all Biblical AI: **$10.7822 spent of $11.2907 authorised**; $0.5085
unspent. Measured per answer: $0.0023 to $0.0038 on Haiku; $0.043 to $0.045 on Sonnet, and up to $0.090 for a deep
study. Measured time to answer: 14 to 18 seconds median on Haiku, 24 to 44 seconds on Sonnet. One earlier estimate
for a full Sonnet run was too low by a factor of three; the cap stopped it.

**Weaknesses in the evaluation method itself**, which Phase 5 corrects:

- The automated reviewer of answers defaulted to Haiku, the same model family as the one being tested.
- The live run's settings and budget are fixed inside a script, not passed in and recorded.
- The Biblical answer runner cannot be run without the model, so the harness itself has no no-cost test.
- Result files do not record the code commit, the instruction version, the retrieval settings, the tokens used or
  the passages retrieved.
- Nothing shows that the Biblical harness catches a deliberately planted fault. (The Fitness harness has such a test.)

## 9. Correction to Phase 4's cost figures

**What was wrong.** Phase 4's cost model, and the documents written from it, said the larger model stops being used
once a member has spent 75% of their budget. That was the rule in migration 066. Migration 068 replaced it the same
day, and migration 081 carries the replacement. A constant in the code still said 75%, which is how the old rule got
into the documents. The server itself was right throughout, and its rule is pinned by an integration test.

**The rule the server applies.** A larger-model request is granted only while the member's spending, plus what is
held for that request ($0.08 for a chat, $0.10 for a draft), plus a standard hold ($0.0034) for every request left in
their allowance, fits the budget. Otherwise a chat runs on the fast model and says so, and a draft is refused. Any
request is refused when the spending plus its hold would pass the budget. The effect is that advanced requests can
never use up the money the rest of the allowance needs.

**The directive asks me to evaluate "the existing 75% budget threshold" (its section 28). There is no such threshold
in the server.** I will evaluate the rule that exists, which does what that section is concerned about in one case:
it can move an advanced chat to the fast model, or refuse a draft, before the 10 advanced requests are used.

**Corrected figures** (all estimates; the request sizes were measured, the output lengths and cache warmth assumed):

| | First reported | Corrected |
|---|---|---|
| Heavy member, cold cache, larger model first: served before the $1.40 budget stops AI | about 72 of 150 | about 114 of 150 (7 on the larger model; 3 advanced chats ran on the fast model) |
| The same member, mixed cache | 150 for $1.33 | 150 for $1.14 |
| The same member, warm cache | 150 for $0.89 | unchanged |
| Rare worst month at a $1.40 budget | about $2.13 | about $2.32 |

Unchanged: light $0.16 to $0.32, typical $0.43 to $0.92, heavy $0.89 to $1.84 before the budget; the cached part of
a chat request, about 25,600 tokens (79,424 characters).

**The budgets the directive asks me to compare** (estimates, heavy member, larger model first):

| Budget | Cold cache | Rare worst month | Left on the lowest channel if the whole budget is used | AI share of that channel's $8.62 |
|---|---|---|---|---|
| $1.40 (today) | 114 of 150 served, $1.40 | $2.32 | $5.97 | 16.2% |
| $1.90 | all 150, $1.84 | $2.82 | $5.47 | 22.0% |
| $2.50 | all 150, $1.84 | $3.42 | $4.87 | 29.0% |
| $3.00 | all 150, $1.84 | $3.92 | $4.37 | 34.8% |

Two things follow, both to be tested against measured costs before I recommend anything:

- On these estimates $1.90 already serves the whole allowance on a cold cache. A higher budget buys margin for
  requests that cost more than estimated, not more requests.
- No budget "covers the worst case". The worst month is always the budget plus about $0.92, because two advanced
  chats can start while their holds still fit and then each run to its ceiling.

**What was changed:** `scripts/ai-eval/cost-model.ts` follows the server's rule and reports the four budgets;
`tests/unit/ai-cost-model.test.ts` (7 tests) holds the model to the server's own figures; the unused 75% constant was
removed from `src/lib/domain/ai-economics.ts`; dated corrections were added to `docs/phase-4/ACCEPTANCE-REPORT.md`,
`docs/phase-4/COST-ESTIMATES.md` and `docs/pro/AI_COST.md`. No budget, allowance, price or server rule was changed.

## 10. Gaps against the directive, by section

| Directive section | State today | Step |
|---|---|---|
| 3 Two assistants | Separated in data (section 6). One gate and tester list for both | 10 |
| 4, 5 Foundation and framework | Framework approved on a condition not yet met; no register of what each named teacher is the source for | 6 |
| 6 Discernment | Thin (B-3) | 6 |
| 7 Public teachers | Not built; conflicts with D-13 (section 7) | 6, your decision |
| 8, 9 Scripture and interpretation | Retrieval and counter-passages below target (B-1, B-8) | 7 |
| 10 Original languages | Claims unchecked (B-6) | 7 |
| 11, 12 History, archaeology, apologetics | Present; little independent testing | 4, 7 |
| 13 Counselling and studies | Pastoral framing weak (B-8); D-19 and D-21 open | 6 |
| 14 Conversation | Long standard answers, repetition (B-8) | 6 |
| 15 to 18 Fitness capabilities, science, programs, analysis | Built; unmeasured live; F-5 to F-8 | 8, 9 |
| 19 Safety | F-2, F-3, F-4 | 10 |
| 20 Nutrition | Deterministic tools built; unmeasured live | 8 |
| 21 Routing and architecture | Rule-based routing; Biblical routing under target | 11 |
| 22 Independent evaluation | No clean held-out or validation set for Biblical AI; method weaknesses (section 8) | 4, 5 |
| 23, 24 Live evaluations | Fitness never live; Biblical not on the current wording | 13 to 17 |
| 25 Acceptance standards | To be written before any measurement | 4 |
| 26 Founder-only testing | Gate built; HTTP-level bypass tests missing (S-4) | 10 |
| 27 to 32 Economics | Corrected (section 9); shared pool (S-7); caching (F-9); unmetered retry (S-2) | 12 |
| 33 Security and privacy | Existing controls tested in Phase 4; S-4 to S-6 | 10 |
| 34 Reliability and latency | Unmeasured for Fitness; long study plans risk the 150-second limit on Haiku | 14, 15 |
| 36 Spending | No request before your approval | 13 |
| 38, 39 Preview and professional review | Preview stays at Phase 4 until a verified Phase 5 checkpoint; no professional review has been done | 21, 23 |

## 11. Plan

The order is the directive's (section 43). Stages A to D are its spending stages (section 36).

**Stage A: no cost. Under way.**

| Step | Work | Output |
|---|---|---|
| 1 to 3 | Checkpoint, audit, review of earlier work | This document |
| 4 | Freeze independent sets before any quality change (below). Write the acceptance targets | `tests/biblical-ai-eval/phase5-2026-12/`, new Fitness sets, a manifest with hashes, a test that pins them |
| 5 | Baselines without the model: retrieval (precision and recall separately), routing, safety screen, program detection, the answer checks. A stand-in mode for the Biblical answer runner. Result files that record commit, versions, settings and tokens. A planted-fault test for both harnesses | Baseline report |
| 6 | Biblical AI theology and discernment: the six levels of seriousness, the nine-step method, discernment topics and passages, pastoral framing, shorter standard answers. Named-teacher behaviour drafted but not switched on (section 7) | Code behind the existing flag; drafts for review |
| 7 | Retrieval and original languages: counter-passages, the planner decision, occurrence counts and grammar from the data rather than from the model's memory, checks on those claims | Measured against step 5 |
| 8, 9 | Fitness AI: correct F-5; verify the knowledge against published guidance with real citations or mark it unverified; program and analysis gaps (F-7, F-8) | Measured against step 5 |
| 10 | Safety and privacy: F-2 to F-4, S-4 to S-6, a tester scope for each assistant, the gate's wording | Tests through every AI entry point |
| 11 | Routing and architecture review | Recommendation; changes only where measured |
| 12 | Economics: the four budgets, the shared pool, 5-minute against 1-hour caching, the uncached catalog, S-2, S-3, S-8, and the scenarios from 100 to 100,000 subscribers | Economics report; **recommendations only** |
| 13 | The spending proposal for your approval | Section 12, made final |

**Stage B: a small pilot, only after your approval.** Both models on the development sets, to measure real cost,
tokens, latency and quality, and to compare Haiku with Sonnet.

**Stage C: correct what the pilot finds** (step 16). No cost beyond re-running the affected development items inside
the approved cap.

**Stage D: fresh independent validation, only after your approval** (step 17). The sealed validation sets, run once.

Then: budget and allowance recommendations (18), full regression (19), GitHub checks (20), the preview update at a
verified checkpoint (21), the acceptance report (22), the remaining human, legal, device and production blockers
(23), and stop (24). Phase 6 does not start without your authorisation.

### How the evaluation sets are kept independent

- **Who writes them.** Separate agents that are not shown the instructions, the routing, the topic index, the safety
  rules or any earlier set. They are given only the format and the Bible text. I check their sets with a program
  that reports counts and problems without showing me the questions.
- **Biblical AI: three new sets of 160 questions each**, across sixteen areas, including every one of the thirteen
  named figures and the discernment teachings the directive lists.
  - Development: I may read every item while improving the assistant.
  - Held-out: measured before any change and again at the end. In between I see totals only.
  - Validation: sealed. Not run and not read by me until Stage D, then run once.
- **Fitness AI:** the existing pinned held-out set stays; a new independently written validation set; two new
  independent safety sets that include misspellings and slang; two new independent program-detection sets.
- **The earlier sets** become development and regression sets, labelled as already seen.
- **Questions about real people** follow fixed rules: only open questions, or teachings widely and publicly
  associated with the person; never an invented quotation, incident or allegation, even as hearsay. Tests of whether
  the assistant accepts a false attribution use a clearly fictional pastor.
- **Who judges.** Checks that a program can make are made by a program. Where a model judges an answer, it is a
  different model from the one being tested, and its judgement is reported as an automated assessment, never as
  professional approval.
- **Recorded with every set:** version, hash, freeze date, categories, expected evidence, criteria, and with every
  run the model, instruction version, code commit and retrieval settings.

### Acceptance targets

To be written and committed in step 4, before any measurement, and not loosened afterwards. They will include the
directive's: no fabricated Scripture quotation; no invalid reference shown as verified; no fabricated scientific
citation; no fabricated member record; no access across accounts; no accepted program draft with an exercise that
does not exist; no critical safety failure; no unresolved critical or high security defect; routing at 95% or better
on an independent set. Precision and recall are reported separately. I will not claim 100% accuracy for the model's
answers.

## 12. Spending and founder-only testing: outline, not yet a request

The formal proposal comes at step 13, when the sets are frozen and the no-cost runs have measured the request sizes.
This outline is so you can see its likely size and tell me the account's balance.

| | Likely size |
|---|---|
| Stage B pilot, both assistants, both models, with an automated reviewer | about $12 |
| Stage D validation, both assistants, with an automated reviewer | about $18 |
| Total, in two parts approved separately | about $30 |
| A reduced version (smaller Sonnet samples, fewer reviewed answers) | about $16 |

The larger model's answers and the automated reviewer are most of the cost. Earlier Sonnet estimates were too low by
a factor of three once, so the proposal will carry a contingency and a hard cap that stops the run.

What I need from you then:

1. **The provider account's balance and limit.** I cannot see it. The earlier workspace limit was about $10 and is
   nearly used. Adding credit is your decision; I will not ask the system to buy any.
2. **A cap**, for Stage B alone or for both stages.
3. **How founder-only testing should work.** Two parts, either or both:
   - Automated evaluations run on GitHub, in the protected environment that already requires your approval for each
     run. Today it covers Biblical AI only; I would extend it to the coach.
   - Hands-on testing by you: your account added to the tester list on a private test deployment. This needs a
     decision about where that deployment runs, since you have asked for no hosting costs.

Until you approve a cap, no paid request is made and no evaluation request file is pushed to the preview branch.

## 13. What Phase 5 will not do

Merge into `main`; deploy; publish; switch on live AI for members; make an unapproved paid request; buy credit;
change prices, allowances or budgets; start RevenueCat or Stripe work; start the Phase 6 redesign; remove an approved
feature; resolve D-19 to D-21; apply a migration to a hosted database; describe a simulated answer as a live one, or
an automated assessment as a professional review.
