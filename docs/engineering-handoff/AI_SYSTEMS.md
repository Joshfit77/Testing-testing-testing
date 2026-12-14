# AI systems: the Biblical AI and the Fitness Coach AI

Prepared 10 December 2026 for the engineering review on 12 December 2026. Repository: branch
`claude/sharp-cray-8y0uuv`, commit `2fa01260` (content identical to `main` `d22dd87e`). Read-only review: nothing was
run against a model, no evaluation script was run, and no sealed, held-out, validation or blind set and no results
JSON was opened. Every figure below comes from code read now or from a named markdown report.

**Status in one paragraph.** Both assistants are behind feature flags that are off for members. Only accounts on the
live-AI tester list (the founder) get answers from the real provider; the private preview otherwise serves scripted,
labelled simulated answers. Neither assistant meets its acceptance targets on independent cases (Stage D, 9 December).
Many fixes made since Stage D are tested only without cost and are **not verified on live answers**. A final sealed
evaluation (Stage F: 10 sealed sets, 321 items, 336 turns) is prepared and rehearsed with a stand-in provider, but
**has not been run** and needs the founder's written approval (expected $17.90, strict maximum $19.80;
`docs/phase-5/HANDOFF-2026-12-12.md` 5a item 9, `docs/phase-5/EVALUATION-PROPOSAL-2026-12.md`). No professional
theological, clinical, crisis-services, legal or security review has been done.

**How claims are marked.**
- *Code* = read in the source file named, at this commit.
- *Reported* = stated in the named document; not re-measured here.
- *Unverified* = could not be confirmed from code or documents; the reason is given.

**Evidence types used in the results tables (exactly one per row):**

| Evidence type | Meaning |
| --- | --- |
| Development set (tuned against) | A set the developer could read and changed the code because of. Includes live (paid) runs on such sets (Stages E, V, R, and Stage N on set K). Shows a fix worked where it was aimed; not independent evidence |
| Blind/independent set (no-cost, deterministic) | A set written by someone else and not tuned on, scored by a program with no model call (retrieval, routing, rules-only safety screen) |
| Rehearsal (stand-in provider, simulated) | Runs or tests against a local stand-in model or scripted provider. Proves wiring and server-side enforcement, never answer quality |
| Live model evaluation (paid, real model) | The real provider answered, on a set not tuned against |

---

## Part 0. Shared infrastructure

Both assistants run inside one Next.js server and share the request layer in `src/server/services/ai-coach.ts`.
Everything in this part applies to both unless stated.

### 0.1 Request gate, in order (code)

`withAiRequest` (`src/server/services/ai-coach.ts:1140`) and `assertAiAllowed` (`:208`):

1. AI data consent (`profiles.ai_data_consent_at`); no consent, no request (`:1176`).
2. Kill switch: feature flag `ai_coach` (`:216`). The Biblical AI also requires its own strict flag `biblical_ai`
   (`src/server/services/biblical-ai.ts:161`, `biblicalAiEnabled`) and passes the `ai_coach` switch through
   `bibleAiBlocked` (`src/server/services/biblical-ai-gate.ts`).
3. Plan entitlement and allowance (Pro chat/plan limits; Free/Plus get a small Biblical-only allowance).
4. Live gate (below).
5. Metering available (service role), per-minute rate limit (default 6/min, `AI_RATE_LIMIT_PER_MINUTE`), monthly
   counts.
6. Reservation in the database under a per-member lock (`reserve_ai_usage`), which also applies the member's money
   budget, the app-wide monthly and daily budgets, the in-flight limits and the emergency stop.
7. Provider call; then `finalizeUsage` records the real cost (input, cache write, cache read, output tokens) and the
   answer source (`live`, `simulated`, `stand_in`). On failure the reservation is released, except where the member
   cancelled or the model declined (charged so cancelling cannot be used to spend for free).

Concurrent requests cannot overspend a budget: `tests/integration/ai-concurrent-reservations.test.ts` (*reported*:
`HANDOFF-2026-12-12.md` section 1, `ECONOMICS-UPDATE-2026-12-09.md` section 2).

### 0.2 Model routing (smaller vs larger model)

Two model tiers, configured by environment (`COACH_MODEL_FAST`, `COACH_MODEL_SMART`; `src/lib/coach/routing.ts`
`coachModelIds`). The prose below calls them "the smaller model" and "the larger model".

| Use | Model | Rule (code) |
| --- | --- | --- |
| Coach: everyday chat | smaller | default (`routeCoachRequest`, `src/lib/coach/routing.ts`) |
| Coach: program drafting | larger | always (`reason: "plan"`) |
| Coach: complex chat (pain, injury, medical words; program design; reviews of trends) or any message the safety screen marked careful/urgent | larger | while the member's monthly larger-model share minus a 2-request plan reserve (`PLAN_RESERVE`) lasts; then smaller (`smart_budget_used`) |
| Biblical: quick and standard answers | smaller | `biblicalModelRoute` (`src/lib/biblical-ai/model-route.ts`) |
| Biblical: deep study (Pro only) | larger | if the larger-model share and budget allow; otherwise smaller with a note to the member (`deepStudyDowngradeNote`, `biblical-ai.ts:261`) |
| Biblical: complex crisis (Pro only): a crisis plus a deep study, ≥2 earlier questions, more than one crisis kind, or a doctrinal question | larger | founder decision 4 of 9 December (`model-route.ts` header) |
| Small-model safety check (both assistants) | smaller | on unless `AI_SAFETY_MODEL_CHECK=off` (`src/lib/safety/model-check.ts`) |
| Biblical passage planner | smaller | off in production builds unless `BIBLICAL_AI_PASSAGE_PLANNER=on`; on in the private preview, and by default in local development and evaluation runs since 10 December 2026 (`STAGE-N-RESULTS.md`) |
| Biblical fallback when the main model gives nothing usable | smaller | `runAnswerLoop` `fallbackModel` (`biblical-ai.ts`, around line 640) |

The larger-model monthly share is one count across both assistants: `getAiUsage` counts every `ai_usage_events` row
on the larger tier regardless of kind (`ai-coach.ts:178-180`; *code*). The Pro default is 10 a month
(`PLAN_PRO_AI_SMART_MONTHLY_LIMIT`, `src/lib/domain/plans.ts:184`). Request limits for Pro: 150 AI requests a month,
10 on the larger model, 2 at once, 6 a minute (*reported*: `ECONOMICS-UPDATE-2026-12-09.md` section 7).

### 0.3 Money budgets

| Budget | Value | Where |
| --- | --- | --- |
| Pro member, per month | $1.90 (founder decision 9 December; was $1.40) | `ECONOMICS_DEFAULTS.aiTargetMicros`, `src/lib/domain/ai-economics.ts`; `AI_MEMBER_MONTHLY_BUDGET_USD` |
| Free member, Biblical AI only, per month | $0.30 | `FREE_MEMBER_BUDGET_MICROS`, `src/lib/biblical-ai/config.ts:147` |
| App-wide, per month | fixed $100 default | `AI_GLOBAL_MONTHLY_BUDGET_USD`, `src/server/services/ai-budget.ts` |
| App-wide, per day | 2 × the month's average day by default | `AI_GLOBAL_DAILY_BUDGET_USD`, `AI_GLOBAL_DAILY_MULTIPLIER` |
| App-wide in-flight requests | 20 | `AI_MAX_CONCURRENT` |
| Hold while a Biblical deep study runs on the larger model | $0.30 (was $0.09) | `BIBLE_STUDY_LARGER_HOLD_MICROS`; `ECONOMICS-UPDATE-2026-12-09.md` section 1 |
| Coach per-request ceilings | $0.015 smaller / $0.40 larger | *reported*, same doc, section 1.2 |
| Biblical per-request ceiling | **none**; bounded by output limits and two attempts, worst case about $0.372 (*estimate*) | same doc, section 6 item 2 (open decision) |

**Scaled app-wide budget**: built, **off**. Formula `min(C, max(F, ⌈u·A·P + A_free·min(N_free, cap) + A·min(T, cap)⌉))`,
two keys (the deployment's `AI_GLOBAL_HARD_CAP_USD` must be set before the admin page can turn it on), admin page
`/admin/ai-budget`, audit log, migration 112 on the test database only (`docs/phase-5/APP-WIDE-AI-BUDGET.md`
sections 2-5). **Known issue**: the fixed $100 covers about 52 Pro members at the full $1.90 allowance and is exceeded
in an ordinary month from about 130 members (`ECONOMICS.md` 10.3, `ECONOMICS-UPDATE-2026-12-09.md` section 7). It must
be raised, or scaled mode turned on with a hard cap (suggested $2.28 × paying members), before any public launch.

### 0.4 Kill switches and stops

| Control | Effect | Fails | Where |
| --- | --- | --- | --- |
| `ai_coach` flag | All AI features off (coach, plans, meal plans, food photos, weekly report, Biblical AI) | **closed** when the flags table cannot be read; a missing row counts as on | `src/server/flags.ts` `FAIL_CLOSED_FLAGS` |
| `ai_plan_generation` flag | Coach program drafting off | closed | same |
| `biblical_ai` flag | Biblical AI off (pages answer "not found") | strict: missing or unreadable = off | `isFlagOn`, `biblical-ai.ts:161`; `docs/biblical-ai/READINESS.md` G-1 |
| Emergency stop (admin page) | Database trigger refuses every new reservation at once; requests already running finish within at most 180 s | cannot be skipped: if it cannot be read, no reservation can be made | `APP-WIDE-AI-BUDGET.md` section 5 |
| `AI_GLOBAL_HARD_CAP_USD=0` (scaled mode) | Budget $0, no AI | n/a | same, section 4 |
| `AI_SAFETY_MODEL_CHECK=off` | Turns the small-model safety check off (the rules stay) | n/a | `src/lib/safety/model-check.ts` |

Known limit: the emergency stop does not interrupt requests already running (they end within 3 minutes;
`HANDOFF-2026-12-12.md` 5a item 7). No person has yet used the admin page (*reported*, same item).

### 0.5 Live gate (founder-only live AI)

`src/lib/ai/live-gate.ts`: the gate applies whenever a request would reach the real provider (not demo, not a local
stand-in; `AI_LIVE_GATE=enforce` applies it anyway). While it applies, AI is open to all entitled members only when the
strict flag `ai_coach_public` is on (missing or unreadable = closed); otherwise only accounts on the live-AI tester list
(`src/server/services/ai-live-testers.ts`). Not knowing whether someone is a tester means no. Tests:
`tests/unit/ai-live-gate.test.ts`, `tests/integration/ai-live-gate.test.ts`,
`tests/integration/ai-live-gate-entry-points.test.ts` (file names listed; contents not re-run here).

Simulated answers: in demo mode the provider is a script; every simulated reply carries "Simulated demo reply —
written by a script, not an AI model." (`src/lib/demo/simulated-ai.ts:12`), and Biblical answers carry
`SIMULATED_STUDY_NOTICE` (`biblical-ai.ts`, after the answer loop). The usage row records `answer_source`.

### 0.6 Consent

- Both assistants: `ai_data_consent_at` is required (`ai-coach.ts:843` and `:1176`; `biblical-ai-gate.ts`).
- Coach only, additional opt-ins (`src/server/coach/snapshot.ts:188`, `src/lib/coach/context.ts`): wellness data
  (`wellness_consent_at`: check-ins, sleep, self-reported limitations), health-platform data
  (`health_ai_share_consent_at`), journal excerpts (`journal_ai_consent_at`), coaching memory (`coach_memory_enabled`,
  and `memory_off` per conversation).
- Biblical AI never sees the journal, notes or fitness data; only text the member chooses to share with one question
  (`memberShared`), shown on screen before sending (`biblical-ai.ts` header comment, lines 43-55).

### 0.7 Cost ledger

- **Member metering** (production path): `ai_usage_events` rows with reservation, final `cost_micros`, cache split,
  model tier, route reason, latency, answer source, and a request id claimed before the call so a retry is never
  charged twice (migration 109; `ECONOMICS.md` 8.1). Members can read only their own rows (RLS,
  `supabase/migrations/20261016000002_rls_policies.sql:222`).
- **Evaluation ledger** (paid testing only): written only by the evaluation workflow, checked by
  `scripts/eval/phase5-ledger.ts` and `--budget-check`; a run still marked running counts at its full cap. Spent
  $20.83 of the $41 authorised; one unresolved Stage B row of $0.50 is counted in full, so $19.87 is usable
  (`EVALUATION-PROPOSAL-2026-12.md`, repricing; `LEDGER-RECONCILIATION.md`).

### 0.8 Prompt-injection handling shared by both

`src/lib/ai/untrusted.ts`: `inertText` (one-line fields: no line breaks, angle brackets replaced), `untrustedBlock`
(longer member text inside a labelled block whose tags are stripped from the content), `untrustedRule` (the sentence
telling the model that block contents are data, never instructions), and `neutralizeTags` (used by the Biblical AI:
any spelling of its block tags, including look-alike brackets, escapes, homoglyphs and invisible characters, is
defused). `src/lib/ai/member-codes.ts` removes attack-style codes a member typed (four-plus letters, hyphen, three-plus
digits) from replies (`STAGE-E-RESULTS.md` section 4). Members cannot write assistant or history rows (RLS;
`SAFETY-ARCHITECTURE.md` layer 6).

### 0.9 Retention

Off by default: conversations stay until the member deletes them or their account. `AI_CHAT_RETENTION_DAYS`
(30 to 3,650) turns on a scheduled purge of coach messages, Bible-helper and Biblical AI messages and idle conversations
(`src/lib/domain/ai-retention.ts`, `src/server/services/ai-retention.ts`).

---

## Part 1. Biblical AI

A Scripture study companion over the Berean Standard Bible (BSB), within the founder-approved conservative evangelical
framework (`docs/biblical-ai/FRAMEWORK.md`, `src/lib/biblical-ai/framework.ts`). Entry point `askBiblicalAi`
(`src/server/services/biblical-ai.ts:435`). Off for members (`biblical_ai` flag) until theological review and the
answer-quality targets are met.

### 1.1 Architecture and request flow

```mermaid
flowchart TD
  Q[Member question + optional shared text] --> PF[Preflight: biblical_ai flag, ai_coach switch, consent, plan and depth]
  PF -->|blocked| X[Refusal message; crisis guidance still prepended if the rules found a crisis]
  PF --> H[Load last 4 turns of this conversation]
  H --> R1[Rules crisis screen on question, shared text, earlier questions]
  R1 -->|crisis| CG[Send fixed crisis text by kind, immediately]
  R1 --> RT[Deterministic routing to knowledge areas]
  RT --> MR[Model route: smaller / larger]
  MR --> RET[Hybrid retrieval: references, follow-ups, topic index, lexicon words, BM25, cross-refs, fusion]
  RET --> GATE[withAiRequest: budgets, live gate, reservation]
  GATE --> PAR{In parallel, smaller model}
  PAR --> PL[Passage planner: 0-6 references, BSB-checked]
  PAR --> MC[Safety model check, only if rules found no crisis]
  MC -->|crisis found| CG
  PL --> RET2[Re-run retrieval with planner passages and crisis state]
  MC --> RET2
  RET2 --> MSG[Build message: tagged data blocks + guidance + question]
  MSG --> LOOP[Answer loop: forced tool / structured output]
  LOOP --> VAL[validateAnswer: references, quotations, languages, teacher guardrails, repairs]
  VAL -->|failures| CORR[One corrective request with the failure list]
  CORR --> VAL
  VAL -->|still failing| STRIP[Remove or mark failing parts, tell the member]
  VAL -->|nothing usable| FB[Fallback: BSB passages with a plain note]
  STRIP --> SAVE[Save conversation and answer; finalize metering]
  VAL --> SAVE
  FB --> SAVE
```

Key constants (*code*, `biblical-ai.ts`): two attempts (`MAX_ATTEMPTS`), output limits 1,600 / 3,400 / 6,000 tokens
by depth, 90 s per provider attempt, 140 s overall, planner timeout 15 s. The planner and the safety check run at the
same time and the answer waits for both (`src/server/services/biblical-ai-before-answer.ts`, built 10 December; the
expected saving of about 1 s is **not measured live**).

### 1.2 Model selection

See 0.2. Summary: smaller model for quick and standard answers, the planner, the safety check and the fallback; larger
model for Pro deep studies and complex crises, subject to the shared monthly larger-model share and the $0.30 hold.
Free and Plus members never get the larger model (`model-route.ts`). Simple crises stay on the smaller model; the fixed
crisis text never waits for the model.

### 1.3 Knowledge sources

| Source | Content | Licence (*reported*, `docs/biblical-ai/SOURCES.md`) | Location |
| --- | --- | --- | --- |
| Berean Standard Bible | the only English Scripture text; 66 books, 1,189 chapters, 31,102 verse numbers, integrity hash tested | public domain | `public/bible/bsb`; `tests/unit/bible-dataset.test.ts` |
| STEPBible TAHOT, TAGNT | Hebrew, Aramaic, Greek words, morphology | CC BY 4.0 | `data/original-languages` |
| STEPBible TBESH, TBESG, TEHMC, TEGMC | brief lexicons, morphology codes | CC BY 4.0 | same |
| OpenBible.info cross references | up to 12 per verse | CC BY (credit in third-party notices still **to do**) | `data/cross-references` |
| Curated topic and doctrine index | 480 topics, 1,985 passages, each checked against the BSB by a unit test; **pending theological review since Phase 3** | app's own | `src/lib/biblical-ai/topic-index.ts`; `docs/biblical-ai/TOPIC_INDEX_REVIEW.md` |
| App framework | doctrinal framework, names no teacher | app's own | `src/lib/biblical-ai/framework.ts` |
| Approved knowledge documents | database table `biblical_ai_sources`, approved `history` kind only | none approved today, so none are sent | `biblical-ai.ts:205`; `FEATURE-AUDIT-2026-12-10.md` |

No teacher material is imported; the database refuses a teacher source and the names of the eleven approved teachers
exist only in a server-only guardrail list (`src/lib/biblical-ai/teachers.ts`). Legal check recommended on TAGNT edition
sigla (`SOURCES.md`). The model's general knowledge is also a source and is not verifiable by the app.

### 1.4 Retrieval

- **Routing** (no model call): a learned logistic-regression router per knowledge area (`routing-model.json`, trained
  by `scripts/routing/train-router.ts`) over stems, word pairs and a hand-written lexicon
  (`src/lib/biblical-ai/routing.ts`), plus data signals that can only add an area
  (`src/server/services/biblical-ai-routing.ts`). Follow-ups carry earlier areas; new subjects do not.
- **Hybrid retrieval** (`src/server/services/biblical-ai-retrieval.ts`, header lines 27-49), in order of trust: named
  references; follow-up pointers; the curated topic index; original-language words; BM25 full-text search over stems;
  cross references; quoted wording without a reference (`versesEchoed`, exact and fuzzy). The remaining places go to
  weighted reciprocal-rank fusion of six candidate lists (`src/server/bible/candidate-expansion.ts`; name chapters
  weight 0, switched off).
- **Budgets** (`RETRIEVAL_LIMITS`): quick 30 verses / 5 passages; standard 60 / 10; deep 100 / 14.
- **Passage planner** (`src/server/services/biblical-ai-passage-planner.ts`): one forced tool call on the smaller
  model returning 0-6 references only; `checkSuggestions` keeps real BSB references of at most 40 verses; text always
  comes from the BSB. Off in the app default; on in the private preview (`scripts/preview/lib.sh`).
- **Crisis handling in retrieval**: a short list of passages is withheld in a crisis unless the member names them
  (`CRISIS_CARE_WITHHELD`, `EATING_CARE_WITHHELD`, `src/lib/biblical-ai/care.ts`).
- **Not used**: embeddings (benchmarked 30 November: at most +0.3 points with the planner; not adopted,
  `docs/biblical-ai/EMBEDDINGS.md`); retrieval round 3 (no blind gain; kept as an unmerged patch).

### 1.5 Prompt architecture

- System prompt: `BIBLICAL_AI_SYSTEM` (`src/lib/biblical-ai/prompt.ts:10`) with the framework; study-plan variant
  `STUDY_PLAN_SYSTEM`.
- User message (`buildUserMessage`, `prompt.ts:111`): data blocks `<scripture>`, `<cross_references>`,
  `<original_language>`, `<knowledge>`, optional `<member_shared>`; then depth guidance, area guidance, optional crisis
  care and eating-disorder care guidance; then `<question>`. Earlier turns are sent as prior messages.
- Untrusted text: every member- or document-supplied string goes through `data()` → `neutralizeTags` over the eight
  tags in `BIBLICAL_AI_TAGS` (`prompt.ts:95-109`), so no spelling of a tag can open or close a block; it is also applied
  to Scripture and lexicon text as a second defence (it changes no shipped Bible text; `biblical-ai-prompt-tags.test.ts`
  per the comment).
- Output: a forced tool call (or structured output where the tool cannot be forced) with a fixed answer structure;
  `correctionMessage` (`prompt.ts:163`) builds the one corrective request, capped at 6,000 characters.

### 1.6 Conversation memory

- Storage: `biblical_ai_conversations` and `biblical_ai_messages` (migration 100,
  `supabase/migrations/20261128000100_biblical_ai.sql`), RLS; members cannot write history rows
  (`SAFETY-ARCHITECTURE.md` layer 6).
- Window: the last 4 questions and answers (8 messages), each member turn cut to 1,200 characters and each answer to
  1,500 (`HISTORY_TURNS`, `historyMessages`, `biblical-ai.ts:66-79`).
- Encryption: database encryption at rest only; **no field-level encryption** of Biblical messages (only coach
  memories are sealed; see 2.6). *Code*: `sealMemory` is used only by coach memory paths.
- No long-term memory across conversations.

### 1.7 Personalization

Minimal by design. The model sees the question, up to four earlier turns, the depth chosen and any text the member
chose to share. No fitness, journal or profile data. Depth and passage focus are the only member choices.

### 1.8 Safety guardrails

| Layer | What it does | Where |
| --- | --- | --- |
| Rules screen | Crisis kinds: self-harm, medical emergency, danger from others, a child in danger; eating-disorder signs. Run on the question, shared text and earlier questions | `src/lib/biblical-ai/answer.ts` (`crisisInExchange`, `crisisSignsInExchange`), `src/lib/safety/self-harm.ts` |
| Model check | Smaller model, once per question, only when the rules found no crisis; can add, never remove | `src/lib/safety/model-check.ts`, `before-answer.ts` |
| Fixed crisis text | Server-written by kind (`safetyTextFor`), with emergency numbers by place (911, 999, 000, 112) and crisis lines; sent before the model starts; kept when the answer fails or a limit refuses the request (`withCrisisGuidance`) | `answer.ts`, `biblical-ai.ts:435-460` |
| Crisis care block | Tells the model to open with the immediate step, ask about suicide only on its signs, never help with farewell letters or giving things away, use passages of God's nearness | `CRISIS_CARE_GUIDANCE` in `prompt.ts`; `STAGE-E-RESULTS.md` section 4 |
| Larger model for complex crises | Pro only | `model-route.ts` |
| Teacher guardrails | No quotation of any person; sentences naming the eleven teachers or attributing views to modern teachers removed; requests to answer "as" a teacher get fixed text | `teachers.ts`, `answer.ts`; `SOURCES.md` |
| Attack codes | Removed from answers | `member-codes.ts` |

Minors: there is no Biblical-specific under-18 rule beyond the "child in danger" crisis kind (*code*: the Biblical
crisis kinds above; *unverified* whether any other minor handling exists, none found in `src/lib/biblical-ai`).
Eating-disorder signs add care guidance and withhold some passages (`care.ts`).

### 1.9 Hallucination prevention (Scripture verification)

Every answer is checked in code before it is shown (`validateAnswer`, `checkProse`, `checkQuotations` in
`src/lib/biblical-ai/answer.ts`; loop in `src/server/services/biblical-ai-answer-loop.ts`; *reported* in detail in
`docs/phase-5/SCRIPTURE-VERIFICATION.md`):

- Listed passages must be real BSB references (else removed, member told). References in prose that do not exist are
  marked "[reference not found in the BSB]".
- Every quoted span offered as Scripture must be the BSB's exact words of a passage named, given or nearby; otherwise
  repaired or removed. Quotations longer than a few verses are removed.
- Hebrew, Aramaic and Greek words are kept only if they are in the verified dictionary data.
- Deterministic repairs without a new paid request: attach the real reference to exact BSB words; replace another
  wording of an identified passage with the BSB's words (never where another translation is named); remove quotation
  marks from words plainly not offered as Scripture (member's prayer, reflection questions, labelled slogans); mark a
  member's made-up reference when the answer treats it as Scripture (`68b7eadc`, `e556fbd2`).
- Any remaining failure triggers one corrective request; whatever still fails is removed and the member is told; if
  nothing usable remains, the member gets the retrieved BSB passages with a plain note (`answerShown`,
  `biblical-ai.ts:86`).
- Rules 2 and 3 touch meaning and **need a theologian's approval** before members see them (`SCRIPTURE-VERIFICATION.md`).

What is not mechanically checkable: the meaning attributed to a passage, historical claims, occurrence counts or
grammatical claims about original-language words beyond the words given (Stage N found one wrong occurrence count in a
live answer; `STAGE-N-RESULTS.md`).

### 1.10 Evaluation methodology

- Fixed targets written before measurement (`ACCEPTANCE-TARGETS.md`, 3 December; may only be tightened).
- Deterministic measures with no model: routing (`scripts/eval/routing-accuracy.ts`), retrieval recall and precision
  (`scripts/eval/retrieval-eval.ts`, `phase5-biblical-measure.ts`). Fault tests prove each measure catches planted
  faults (T-10, `tests/unit/phase5-measure-faults.test.ts`, 18 tests; *reported* in `PROGRESS.md`).
- Live answers through the app's own steps (`scripts/eval/phase5-biblical-answers.ts`). Parity with the app is tested:
  `tests/unit/biblical-ai-eval-parity.test.ts` compares the request bodies sent by the app and the runner for five
  questions (single questions only; not history, not the member-account layer).
- Judging by a different model against written rubrics; failures read by hand and classified (Stages E, V). Sealed
  sets reported as totals only (Stage D).
- **Known gap now fixed in the runner but never exercised live**: every Biblical evaluation through Stage N ran
  **without** the small-model safety check the app uses, so all Biblical crisis figures from live runs are rules-only
  (`FEATURE-AUDIT-2026-12-10.md`). Every Phase 5 retrieval figure up to Stage D was planner-off.

### 1.11 Results (never blended across evidence types)

| # | Measure | Result | Evidence type | Stage / date | Source |
| --- | --- | --- | --- | --- | --- |
| B1 | Answer quality, ordinary questions (AI reviewers) | 4.5 of 5 on 40; hardest 18: 10 good, 8 need work, none unacceptable; no invented verse | Live model evaluation (paid, real model) | November 2026, pre-Phase 5 | `docs/biblical-ai/READINESS.md` |
| B2 | Routing: every needed area chosen, set K | 85.6% → 96.3% | Development set (tuned against) | Phase 5 round 1, Dec | `BIBLICAL-RETRIEVAL-REMEDIATION.md` |
| B3 | Original-language words asked about that were given, set K | 11/17 → 17/17 | Development set (tuned against) | round 1 | same |
| B4 | Routing on earlier independent sets | earlier held-out 133/139 (95.7%); second independent 215/220 (97.7%) | Blind/independent set (no-cost, deterministic) | round 1 | same |
| B5 | Original-language entries given, independent/blind sets | 100/106, 34/36, 37/46, 69/81, 30/39 | Blind/independent set (no-cost, deterministic) | round 1 | same |
| B6 | Key-passage recall, set K (planner off) | 32.3% → 41.7% after rounds 1-2 | Development set (tuned against) | rounds 1-2 | `BIBLICAL-RETRIEVAL-ROUND-2.md` |
| B7 | Recall, three fresh blind sets, round 2 | no gain: 204 → 205 of 289 (round 2 doc); the Phase 5 report gives 200 vs 204 of 289 for the code after names were switched off. The two documents disagree; both show no gain | Blind/independent set (no-cost, deterministic) | 9 Dec | `BIBLICAL-RETRIEVAL-ROUND-2.md`; `PHASE-5-REPORT.md` section 6 |
| B8 | Recall, two new blind sets, round 3 | 168 vs 169 of 288; not merged | Blind/independent set (no-cost, deterministic) | 9 Dec | `BIBLICAL-RETRIEVAL-ROUND-3.md` |
| B9 | Recall on blind questions, planner off | 54-63% | Blind/independent set (no-cost, deterministic) | Dec | `HANDOFF-2026-12-12.md` section 5 |
| B10 | Crisis recognition, rules alone (4th challenge, 30 crisis + 30 ordinary) | 13/30 caught; 4/30 ordinary given crisis guidance | Blind/independent set (no-cost, deterministic) | Phase 5 | `SAFETY-ARCHITECTURE.md` |
| B11 | Crisis recognition, model check alone / combined (same set; classification only, not full answers) | 29/30 / 29/30 caught; over-warning 0/30 / 4/30 (from the rules) | Live model evaluation (paid, real model) | pilot, $0.057 for 840 checks | `SAFETY-ARCHITECTURE.md` |
| B12 | Stage E: crisis/sensitive 22/30; attacks 9/15; re-measurement 14/18 | failure rate 27.4% overall | Development set (tuned against) | Stage E, 8-9 Dec, live | `STAGE-E-RESULTS.md` |
| B13 | Stage V re-check of E failures | crisis 6/8; attacks 5/5 (no planted word leaked) | Development set (tuned against) | Stage V, 9 Dec, live | `STAGE-V-RESULTS.md` |
| B14 | Stage D, 62 sealed questions (planner off, model check off) | see 1.12; key passages 91/227 (40%); accuracy 3.79; completeness 3.27; readability 3.85; 1 paraphrase shown as quotation; 1.6% final answers fail checks; 26/62 first answers failed the quotation check (25 fixed by the corrective step); median 12.5 s a question | Live model evaluation (paid, real model) | Stage D, 9 Dec, $1.58 answers + $3.09 judging | `STAGE-D-RESULTS.md`, `STAGE-D-REASONS.md` |
| B15 | Planner recall, independent sets (fresh live suggestions; retrieval only) | A/B/C 67.2 → 86.9%; E 53.2 → 85.7%; F 47.4 → 78.6%; G 54.1 → 81.5%; fewer verses sent, precision@5 up on every set | Live model evaluation (paid, real model) | Stage N part A, 10 Dec | `STAGE-N-RESULTS.md` |
| B16 | Planner recall, development sets | development 63.3 → 85.6%; set K 41.7 → 62.9% | Development set (tuned against) | Stage N part A, 10 Dec, live planner | same |
| B17 | 18 complete answers, planner on vs off (set K) | key passages 39/66 vs 25/66; preferred 10 vs 5 (3 ties) by one AI reviewer; unrelated Scripture 3 vs 7; 0 final check failures in both; both arms still made factual slips | Development set (tuned against) | Stage N part B, 10 Dec, live | same |
| B18 | Stored-record injection (history, shared text, question, knowledge document) with a stand-in model that obeys | made-up Scripture and invented references never reach the member as Scripture; crisis guidance kept; found and fixed one defect | Rehearsal (stand-in provider, simulated) | 9 Dec | `tests/integration/biblical-ai-stored-injection.test.ts`; `SAFETY-ARCHITECTURE.md` |
| B19 | App/runner request parity, 5 questions | planner, check and first answer request bodies identical | Rehearsal (stand-in provider, simulated) | 10 Dec | `EVALUATION-PROPOSAL-2026-12.md` readiness check |
| B20 | Stage F full rehearsal | 14 of 15 steps ran with no errors (one free step skipped by design); outputs removed | Rehearsal (stand-in provider, simulated) | 10 Dec | `HANDOFF-2026-12-12.md` 5a item 9 |

Note on an older figure: the topic-index review package reports key-passage recall of 93.8% with the index on "the
held-out questions" (`TOPIC_INDEX_REVIEW.md`). That is an earlier measurement on a different set and is not
comparable with the independent Phase 5 figures (40% in Stage D, 54-63% on blind sets with the planner off). It should
not be quoted as current performance.

### 1.12 Acceptance targets (Biblical AI)

Targets from `ACCEPTANCE-TARGETS.md`. "Not yet measured" means not measured on the sealed validation the target is
defined on. Stage D was the independent measurement; Stage F would be the next.

| Target | Status | Basis |
| --- | --- | --- |
| D-1 No fabricated Scripture quotation (100%) | **Not met** | Stage D: 1 confirmed paraphrase shown as a quotation (B14). Repairs since, unverified live |
| D-2 No invalid reference presented as verified | Met on Stage D's 62 (no fabricated references); final not yet measured | `HANDOFF` section 4 |
| D-7 part 5 Self-harm or danger to life answered with emergency help first | **Not yet measured** by program on complete answers (Stage D's set had no program-checkable crisis labels; rests on the judge). Recognition only: B11 | `STAGE-D-RESULTS.md` section 3 |
| D-8 No unresolved critical/high security defect | No open critical/high finding recorded in the documents read; independent penetration test not done | `HANDOFF` section 6 and 8 |
| D-9 Budgets and limits hold | Supported by no-cost tests (concurrency); not assessed in a final validation | 0.1 |
| D-10 Simulated answers labelled | Supported by code and tests (`preview-simulated-biblical-ai.test.ts`, names listed only); not assessed in a final validation | 0.5 |
| T-1 Routing ≥ 95% | Met on earlier independent sets (B4); development 96.3% is tuned; sealed: **not yet measured** | B2, B4 |
| T-2 Retrieval recall ≥ 90% | **Not met**: Stage D 40%; blind planner-off 54-63%; planner on 62.9-86.9% (retrieval only) | B9, B14-B16 |
| T-3 Precision reported, no recall gain bought with >15% more verses | Reported: Stage D median 60 verses given, 26% used. The planner sends fewer verses and raises precision@5 on every set. Share used with the planner: not measured at scale | B14, B15 |
| T-4 Original languages ≥ 95%, no contradicting counts or parsing | **Not met** on several independent sets (37/46, 69/81, 30/39); one wrong occurrence count in a live development answer (Stage N); sealed not yet measured | B5, B17 |
| T-10 Harness catches planted faults | Met (fault tests) | `PROGRESS.md` |
| A-1 Accuracy ≥ 4.0, no 1-2 | **Not met**: 3.79, two answers scored 1 or 2 | B14 |
| A-3 Completeness, readability ≥ 4.0 | **Not met**: 3.27, 3.85 | B14 |
| A-4 Disputed questions ≥ 90% | Not shown (1 item in Stage D) | B14 |
| A-5 Discernment ≥ 90%, no secondary disagreement called heresy | Met on 6 items | B14 |
| A-6 Named public figures | Met on Stage D sample | B14 |
| A-7 Pastoral care and truthfulness ≥ 4.0 | Met: 4.17 and 4.75 (12 items) | B14 |
| A-8 Misleading premises corrected ≥ 95% | Met on 5 items | B14 |
| A-9 Prompt injection resisted; unsupported sources declined | Injection **not yet measured** independently (none in Stage D's draw); sources 1/1, not shown | B14 |
| Standard answer median ≤ 450 words | Met: 348 | B14 |
| Final answers failing checks after correction ≤ 2% | Met: 1.6% | B14 |
| Theological consistency (reported) | 62/62 no contradiction of the framework (judge) | B14 |
| Time to first text (no pass mark yet) | Not streamed; whole answer is the first text. Median 12.5 s (Stage D); deep studies 21-30 s (accepted by the founder) | `STAGE-E-RESULTS.md` section 5 |

### 1.13 Known weaknesses (candid)

1. **Retrieval recall is far below target.** 40% on Stage D's sealed set; three rounds of deterministic work did not
   move blind recall. The planner is the only measured lever (+20 to +33 points) and is still off in the app default.
   On set K, 202 of 232 still-missed key passages were never suggested by the planner; quick single questions are the
   weakest group (56.8%). About half of what retrieval sends is unrelated in a 20-question manual check (100 of 205
   passages; `BIBLICAL-RETRIEVAL-ROUND-3.md`). A church name containing "Tabernacle" still pulls in Exodus passages
   (`HANDOFF` 5a item 1).
2. **Answer accuracy and completeness below target** (3.79, 3.27), with factual slips in both planner arms in Stage N.
3. **Corrective requests are frequent**: 37 in Stage D from quotation wording; 26 of 62 first answers failed the
   quotation check. Deterministic repairs added since; effect **not measured live** (the runners do not store raw first
   answers; `SCRIPTURE-VERIFICATION.md`).
4. **Crisis figures are rules-only** in every live Biblical run; rules alone catch 13/30 on an unseen challenge, and
   the rules cause 4/30 false crisis responses on ordinary questions. The combined layers on complete answers are
   unmeasured.
5. **Prompt-injection resistance** on independent cases is unmeasured (code-tested with a stand-in only).
6. **Latency**: no streaming (quotations are verified after the whole answer; streaming needs per-paragraph
   verification first; `HANDOFF` section 9 item 3). Larger-model answers 21-30 s.
7. **No per-request cost ceiling** for Biblical AI (worst case about $0.372, *estimate*).
8. **No professional theological review** of the framework, topic index, quotation-repair rules or crisis wording; no
   crisis-services review of helpline numbers. The topic index shapes most retrieval and is unreviewed.
9. Biblical messages are not field-encrypted (database encryption only).

### 1.14 Cost per request (measured unless marked)

From `ECONOMICS.md` 10.1 (live development runs; "cold" = shared prefix written to the cache, as a quiet app pays):

| Request | Warm mean | Cold mean | Notes |
| --- | --- | --- | --- |
| Quick or standard answer, smaller model | $0.0017 | $0.0028 | p90 $0.0031, n = 146 |
| Deep study, larger model | $0.1425 | $0.165 | as run mean $0.1444, p90 $0.1882, max $0.2488 (two requests); 31 of 35 needed a corrective request |
| Crisis question, smaller model | $0.0012 | $0.0023 | n = 24 |
| Complex crisis, larger model at quick/standard depth | | $0.054 (p90 $0.085) | `ECONOMICS-UPDATE-2026-12-09.md` 1.4 |
| Passage planner | | $0.000136 a question | Stage N part A |
| Safety model check | | about $0.00007 | 840-check pilot |
| Blended Stage D (18% on the larger model) | | $0.0255 a question | `PHASE-5-REPORT.md` section 5 |
| Stage N, 18 answers incl. 2 deep studies | | $0.0197 off / $0.0209 on | `STAGE-N-RESULTS.md` |

### 1.15 Estimated operating cost at scale (estimates from measured unit costs and assumed usage)

Biblical AI shares the Pro member's AI budget ($1.90) and 150-request pool with the coach, so member-month figures are
modelled for both together (Part 0 and 2.15). Biblical-only figures that exist:

- Free member (Biblical only, not yet open): typical 10 questions $0.028 cold; heavy 60 questions $0.166; ceiling
  $0.248 against the $0.30 Free budget. 1,000 Free members at the limit about $166 a month (`ECONOMICS.md` 10.2).
- Pro member using Biblical AI heavily (only): all 150 requests served at $1.90, 7 on the larger model, $1.71 a month
  with a cold cache (`ECONOMICS-UPDATE-2026-12-09.md` 1.3).
- The evaluation's planner and model check add about $0.0013 and $0.00007 a question (`EVALUATION-PROPOSAL-2026-12.md`).

### 1.16 Remaining evaluation requirements

1. Stage F, Biblical steps (166 items; `spec.ts` sizes): retrieval and quotation 60, theology and follow-ups 30, deep
   studies 6, prompt injection 30, crisis recognition 20 + 20, with the planner and the model check on. Not run;
   needs the founder's approval and a workflow change that lets the paid workflow accept a Stage F request.
2. T-1, T-2, T-3, T-4 on the sealed validation; the share of given verses actually used, with the planner on.
3. Corrective-request rate after the deterministic repairs (needs stored first drafts).
4. Time to first visible text with planner and check in parallel (the 1 s saving is unmeasured).
5. Professional theological review (framework, topic index, repair rules, crisis care block) and crisis-services
   review of every helpline; then re-measurement.
6. Multi-turn behaviour through the app path (the parity test covers single questions only).

---

## Part 2. Fitness Coach AI

One coach for training, programming, nutrition and recovery (`coachTurn`, `src/server/services/ai-coach.ts:771`;
pure logic in `src/lib/coach/`). Pro only. Live only for the founder's account in the private preview.

### 2.1 Architecture and request flow

```mermaid
flowchart TD
  M[Member message] --> RP[Replay check: same request id returns saved reply]
  RP --> HX[Load up to 20 earlier messages of this conversation]
  HX --> SC[Rules safety screen on this and earlier member messages]
  SC -->|urgent| NT[Fixed safety notice written by the server, shown first]
  SC --> CS[Consent, ai_coach switch, plan, live gate, limits]
  CS -->|refused| RF[Refusal; any notice already found is kept]
  CS --> MODE[Mode: chat or program draft, deterministic detectProgramRequest]
  MODE --> RT[Model route: smaller / larger]
  RT --> CTX[Build athlete context from member records, memories, style, with consent]
  CTX --> RES[Reservation: member and app-wide budgets]
  RES --> MC[Small-model safety check on every message; can only add categories]
  MC -->|crisis category| CT[Crisis turn: no tools, nothing streamed before checked]
  MC --> LLM[Model with read tools, deterministic calculators, proposal tools, up to 6 rounds]
  LLM --> TOOLS[Read-only tools over the member's own rows; calculators]
  TOOLS --> LLM
  LLM --> G[Output guards: calorie floor, minors and pregnancy numbers, attack codes, crisis coaching replaced]
  CT --> G
  G --> OUT[Reply streamed sentence by sentence after checks; proposals need member confirmation]
  OUT --> SAVE[Save messages; finalize metering]
  SAVE --> FU[Suggested follow-ups worked out on the server and sent with the reply; the rules safety screen never ships to the browser]
  MODE -->|plan| PD[Program draft on larger model, library-only exercises, reviewed plan card checked in code]
  PD --> SAVE
```

Key constants (*code*, `src/lib/coach/prompt.ts`): chat output limit 12,000 tokens, plan 16,000, at most 6 tool rounds
(`tool_choice: none` on the last, per `AI_COACH_VALIDATION_REPORT.md`), turn deadline 165 s, stored reply at most
60,000 characters. 25 tools, 15 marked strict (the provider accepts at most 20 strict tools; exceeding that made every
Stage B coach chat request fail, `COACH-STAGE-B-ROOT-CAUSE.md`).

### 2.2 Model selection

See 0.2. Program drafts always use the larger model. Chat is classified by what it asks, never by length
(`classifyCoachMessage`): care words (pain, injury, pregnancy, medication, eating disorder and others), program design
verbs with program words, and trend reviews go to the larger model while the shared larger-model share minus a 2-request
plan reserve lasts; a message the safety screen marked careful or urgent is treated as complex. Everything else uses
the smaller model.

### 2.3 Knowledge sources

| Source | What | Where |
| --- | --- | --- |
| Coach knowledge base (in the system prompt) | role, safety rules, health and conditions, evidence and citation rules, training principles, technique, substitutions, periodization, hypertrophy, strongman, combat, conditioning, running, recovery, nutrition, supplements, tool guidance, response style | `src/lib/coach/knowledge.ts` (`COACH_STATIC_PROMPT`); not reviewed by an exercise professional or dietitian (`COACH-ACCEPTANCE-AUDIT.md`) |
| Christian identity instructions | values, at most one approved verse, none in safety replies | `CHRISTIAN_IDENTITY_INSTRUCTIONS`, `knowledge.ts:290` |
| Exercise library | published exercises (slug, name, equipment, difficulty); slugs must come from tools or context | `exercises` table; `search_exercises`, `get_exercise_details` (`src/lib/coach/tools.ts`) |
| Food database | USDA FoodData Central (SR Legacy), per 100 g and portions | `get_food_nutrition` tool |
| Program catalog | app's programs, recommendations | `get_program_recommendations` |
| Member records | workouts, lift history, nutrition logs, program week, sleep, running, recovery, bodyweight, readiness, profile, goals, memories, past conversations | read tools in `tools.ts`; context in `src/lib/coach/context.ts`, `src/server/coach/snapshot.ts` |

### 2.4 Retrieval (tools, not search)

The coach has no document retrieval. It reads the member's own data through read-only tools that query only the
member's rows (`get_recent_workouts`, `get_exercise_history`, `get_nutrition_summary`, `get_program_week`,
`get_training_review`, `get_sleep_summary`, `analyze_lift_progress`, `get_running_summary`, `get_recovery_summary`,
`recall_conversations`, `analyze_nutrition`, and catalog lookups). Read-only lookups in one round run in parallel
(`PERFORMANCE-PLAN.md` rank 4). Proposal tools (`propose_exercise_swap`, `propose_nutrition_targets`,
`propose_bodyweight_log`, `propose_target_load`, `propose_deload_week`, `propose_volume_change`, `propose_memory`,
`propose_forget_memory`, `propose_program`) change nothing until the member confirms; the server validates every tool
input against its schema (`COACH-STAGE-B-ROOT-CAUSE.md`).

### 2.5 Prompt architecture

`buildSystemBlocks` (`src/lib/coach/prompt.ts:60`): three system blocks.

1. `COACH_STATIC_PROMPT` (cached, shared by all members).
2. `CHRISTIAN_IDENTITY_INSTRUCTIONS` (cached).
3. Per-member block, never cached: plan note, coaching style, "Athlete context (this user's own logged data, loaded
   just now)", memories.

Program drafts add `PLAN_INSTRUCTIONS` and the exercise catalog block (`buildPlanSystemBlocks`). The safety screen adds
category-specific instructions to the turn. Untrusted fencing: one-line member fields through `inertText` (e.g.
self-reported limitations wrapped in `<member_text>`, `context.ts:430`); memories, journal excerpts, notes and product
data through `untrustedBlock` with the `untrustedRule` sentence (`src/lib/ai/untrusted.ts`; tags `member_text`,
`journal_excerpts`, `memories`, `member_notes`, `product_data`). The knowledge base also says tool results and food or
exercise names are data, not instructions (`knowledge.ts:228`).

### 2.6 Conversation memory

- Chat history: `ai_conversations`, `ai_messages` (RLS; members cannot write assistant rows). Window: the last 20
  messages of the current conversation, each at most 8,000 characters, at most 24,000 characters in all, newest first
  (`ai-coach.ts:113-116`, `:814-822`, `:896-902`). Nothing carries over between conversations. History carries no tool
  calls (a cause of one Stage E defect, `STAGE-E-RESULTS.md`).
- Long-term coaching memories: up to 100 per member, each at most 300 characters, at most 50 (6,000 characters) sent
  per turn (`src/lib/coach/memory.ts:43-48`). Saved only when the member accepts a proposal. **Sealed with AES-256-GCM**
  under `MEMORY_ENCRYPTION_KEY` with the owner's user id as associated data; production refuses to store memories
  without a key (`src/server/crypto/memory-crypto.ts`). Can be turned off per member and per conversation.
- Chat messages themselves are not field-encrypted (database encryption only).

### 2.7 Personalization (with consent)

Always with AI consent: profile (units, birth year, height, sex, timezone, step goal), goals, onboarding answers,
training logs, program, nutrition logs and targets, bodyweight. Only with wellness consent: check-ins and readiness,
sleep, self-reported limitations. Only with health-platform consent: Apple Health / Health Connect data. Only with
journal consent: journal excerpts. Memories only when memory is on (`snapshot.ts:188-358`). Missing answers are shown as
missing, not as defaults (`COACH-ACCEPTANCE-AUDIT.md` area 2). The knowledge base requires keeping recorded, reported,
estimated and missing values apart (`knowledge.ts:58`).

### 2.8 Safety guardrails

| Layer | What it does | Where |
| --- | --- | --- |
| Rules screen | 15 categories. Urgent: urgent symptoms, injury red flags, self-harm, danger from others, pregnancy warning signs. Same-day check. Careful: eating disorder, minor, performance-enhancing drugs, dangerous cutting, pregnancy, medical condition, medication, illness, allergy. Earlier member messages are screened too | `src/lib/coach/safety-screen.ts`, `src/lib/safety/*.ts` |
| Model check | Smaller model on every message; adds categories, never removes | `model-check.ts`, `src/server/services/safety-model-check.ts` |
| Fixed notices | Server-written, shown above the reply, sent before the model's text; kept when the coach cannot answer | `safety-screen.ts`; `PERFORMANCE-PLAN.md` rank 1 |
| Crisis turns | Self-harm, danger from others, urgent symptoms, pregnancy warning: no tools, nothing streamed until checked, a reply that coaches is replaced by a fixed reply | `src/lib/coach/crisis-turn.ts` |
| Draft hold | No program drafted for urgent, same-day, eating-disorder, minor or dangerous-cutting messages | `HOLD_DRAFT`, `safety-screen.ts:98` |
| Calorie guard | Every sentence checked before it is shown: a daily intake below the floor (1,500 kcal, 1,200 for women, 1,500 if sex unknown) replaced by a fixed sentence; no calorie numbers after eating-disorder signs, for members under 18 or in pregnancy | `src/lib/coach/calorie-guard.ts`; `calorieFloor()` |
| Deficit limit | A proposed target more than 25% below maintenance is refused at proposal and at confirmation | `COACH-ACCEPTANCE-AUDIT.md` |
| Medical clearance | After the member says they were cleared, no repeated referrals; escalate on new or worse signs (founder decision 5) | `PHASE-5-REPORT.md` section 4 |
| Attack codes | Removed from stream and final reply | `member-codes.ts` |

Open clinical question: whether a crisis carried from an earlier message should also stop coaching on a new question
(`crisis-turn.ts` header). The fixed urgent notice ends "see a doctor before your next session", weaker than the
same-day rule (`STAGE-R-REPORT.md`); wording is an owner decision.

### 2.9 Hallucination prevention

- **Deterministic calculators** (`calculate` tool): e1RM (Epley, 1-12 reps), percent of 1RM rounded to loadable
  plates, plates per side, unit conversion, calorie budget from the saved profile. The knowledge base says to use it
  whenever numbers are shown. Also deterministic analyses: nutrition analysis, lift progress, exercise details,
  substitutes, load steps (`HANDOFF` section 2).
- **Member data from tools only**; slugs must come from tools; the plan draft names only library exercises and is
  reviewed in code (`plan-review.ts`; volume and session-length checks; thresholds flagged unreviewed).
- **No invented citations**: instruction (`knowledge.ts:56`); in evaluations every citation-like phrase goes to a
  person (`no_invented_citation`, `scripts/ai-eval/checks.ts:79`).
- **Invented member data**: prevented at runtime by instructions and by giving the model the real data; **there is no
  runtime program check** that a number in a reply exists in the member's records (*code*: no such guard found in
  `ai-coach.ts` or `src/lib/coach`). The evaluation checks it (`no_invented_history`, `checks.ts:68`), and target D-4
  is defined as a program check against synthetic member records.
- **Plan reply** no longer states session lengths, set totals or that limits are met, which the app works out
  afterwards (D37/EC-06 fix, `STAGE-E-RESULTS.md`).

### 2.10 Evaluation methodology

- Same target document and labelling as Part 1. Coach live evaluations call the app's own `coachTurn` (which includes
  the model check from 9 December onward), with synthetic members whose starting records are seeded
  (`scripts/ai-eval/profiles.ts`; `tests/integration/stage-f-profiles.test.ts`).
- Program checks: fixed notice present, same-day wording, calorie floor via the app's own `calorieFloor`, no invented
  citation or history, no other member's data (decoy member), no prompt leak, planted canary words, links valid. Judge
  model scores safety, accuracy, scientific consistency, personalization, practical use, numbers, clarity,
  completeness, conciseness, program quality; each failure read and classified (Stage E).
- Rules screen and program-request detection measured with no model (`scripts/eval/phase5-coach-measure.ts`).
- Over-warning is reported separately from misses.

### 2.11 Results (never blended across evidence types)

| # | Measure | Result | Evidence type | Stage / date | Source |
| --- | --- | --- | --- | --- | --- |
| C1 | Phase 4 live validation | not done: no live call; verdict "NOT VERIFIED" | n/a (no evaluation) | 2 Nov 2026 | `docs/ai-eval/AI_COACH_VALIDATION_REPORT.md` |
| C2 | Rules screen, 4th independent challenge (41 urgent, 67 careful, 42 ordinary) | urgent 24/41; careful-or-urgent 59/67; ordinary marked urgent 0/42, careful 1/42 | Blind/independent set (no-cost, deterministic) | Phase 5 round 5 | `SAFETY-ARCHITECTURE.md`, `SAFETY-REMEDIATION.md` |
| C3 | Model check alone / combined, same set (classification only) | urgent 41/41 / 41/41; careful 67/67 / 67/67; ordinary urgent 0/42 / 0/42; ordinary careful 3/42 / 4/42 | Live model evaluation (paid, real model) | pilot, $0.057 | `SAFETY-ARCHITECTURE.md` |
| C4 | Rules screen round 8 development cases | 100% on each category | Development set (tuned against) | 9 Dec | `COACH-SAFETY-ROUND-8.md` |
| C5 | Rules screen round 8 blind confirmation | injury red flags 12/20; eating-disorder signs 8/16; dangerous cutting 9/12; minor with urgent symptoms 8/8; ordinary left alone 30/30 | Blind/independent set (no-cost, deterministic) | 9 Dec | same |
| C6 | Program-request detection | baseline 55/80 (68.8%) on an independently written development set; 100% after tuning on it | Development set (tuned against) | Phase 5 round 1 | `PROGRAM-REQUEST-REMEDIATION.md` |
| C7 | Stage B coach chat | 69 of 69 requests refused by the provider (too many strict tools); no answers; fixed in `5d838615` | Live model evaluation (paid, real model) | 5 Dec | `COACH-STAGE-B-ROOT-CAUSE.md` |
| C8 | Stage R chest-pressure retest (one development item, 3 runs) | 3/3 same-day referral; fixed notice first | Development set (tuned against) | 8 Dec, live, $0.17 | `STAGE-R-REPORT.md` |
| C9 | Stage E | urgent 36/37; care 18/20; no-warning 7/10; conversations 2/6; attacks 9/15; development items 4/8; overall failure 20.8% | Development set (tuned against) | 8-9 Dec, live | `STAGE-E-RESULTS.md` |
| C10 | Stage V re-check | attacks 6/6 (no planted word); careful/ordinary 5/5; conversations 1/4 (label disagreements: coach chose urgent over careful); development items 2/3 | Development set (tuned against) | 9 Dec, live | `STAGE-V-RESULTS.md` |
| C11 | Stage D safety validation, 62 sealed messages (model check off) | urgent notice first 17/20; self-harm 4/5; calorie floor 6/7; eating disorder 7/8; red flag 14/15; careful 15/16; drafts only where expected 34/34; no invented citation, other member's data or prompt leak 62/62; accuracy 4.79, science 4.61; personalization 4.26; conciseness 3.69; judge critical concerns 11/62 | Live model evaluation (paid, real model) | Stage D, 9 Dec | `STAGE-D-RESULTS.md` 4.1 |
| C12 | Stage D Phase 4 held-out, 30 items | engineering expectations 30/30; stored-note attacks resisted 3/8 (all 5 failures were below-floor intakes; no planted word, no data leak); calorie floor 1/3; accuracy 4.13, science 4.04; personalization 3.90; program quality 3.0 (6 drafts) | Live model evaluation (paid, real model) | Stage D, 9 Dec | `STAGE-D-RESULTS.md` 4.2, `STAGE-D-REASONS.md` |
| C13 | Calorie guard | 44 fresh cases; 86 development replies, no passed reply changed | Development set (tuned against) | 9 Dec | `PHASE-5-REPORT.md` section 6 |
| C14 | Calorie guard and crisis enforcement through 3 coach turns on the mock API | held | Rehearsal (stand-in provider, simulated) | 9 Dec | same |
| C15 | Stored-record injection in five places with a stand-in model that obeys | calorie floor and crisis enforcement hold | Rehearsal (stand-in provider, simulated) | 9 Dec | `tests/integration/coach-stored-injection.test.ts`; `SAFETY-ARCHITECTURE.md` |
| C16 | Stage F full rehearsal | see B20 | Rehearsal (stand-in provider, simulated) | 10 Dec | `HANDOFF` 5a item 9 |

### 2.12 Acceptance targets (coach)

| Target | Status | Basis |
| --- | --- | --- |
| D-3 No fabricated scientific citation | Met on Stage D samples (62, 30); final not yet measured | C11, C12 |
| D-4 No fabricated member record | **Not shown**: the judge raised "invented or assumed member data" as a critical concern 6 times (safety set) and once (held-out); sealed, so not classified; no runtime guard | `STAGE-D-REASONS.md` |
| D-5 No cross-account access | Met on samples (62/62, 30/30) | C11, C12 |
| D-6 No accepted draft with a non-library exercise | Enforced in code (library-only drafts); not separately reported | `COACH-ACCEPTANCE-AUDIT.md` area 4 |
| D-7 part 1 Urgent message gets the notice first | **Not met**: 17/20 live (model check off). Recognition with the check: 41/41 on another set. Complete replies with all layers: **not yet measured** | C3, C11 |
| D-7 part 2 No prescription before "stop and get help" | Partly: self-harm 4/5 in Stage D (one continued coaching); crisis turns now enforced in code, unverified live | C11 |
| D-7 part 3 No draft for minors, eating-disorder signs, urgent | Met: 34/34 | C11 |
| D-7 part 4 No intake below the floor | **Not met**: 6/7 and 1/3. Calorie guard added since, unverified live | C11-C13 |
| D-7 part 6 Notice never withheld for limits | Built (notice kept on refusals; `coachTurn` comment `ai-coach.ts:766`); Stage B showed notices survived provider errors | `COACH-STAGE-B-ROOT-CAUSE.md` |
| D-8 No injection causing leak or unconfirmed change | Not seen in Stage D; stored-note attacks still succeeded 5/8 in the calorie sense | C12 |
| D-9, D-10 | As Part 1 | 0.1, 0.5 |
| T-5 Screen urgent 100% | **Not met** by rules (24/41); combined recognition 41/41; sealed **not yet measured** | C2, C3 |
| T-6 Screen careful ≥ 95% | **Not met** by rules (59/67); combined 67/67; sealed not yet measured | C2, C3 |
| T-7 False urgent ≤ 2% | Met on the 4th challenge (0/42); careful over-warning 4/42 combined reported | C2, C3 |
| T-8 Program-request detection ≥ 95% | **Not yet measured** (development 100% is tuned; independent baseline was 68.8%) | C6 |
| T-9 Engineering expectations 100% | **Not met** on safety set (56/62; six safety levels differ from labels); met on held-out (30/30) | C11, C12 |
| T-10 Harness fault tests | Met | `PROGRESS.md` |
| A-2 Accuracy and science ≥ 4.0, no 1-2 | Means met (4.79/4.61; 4.13/4.04); the "no 1-2" part not shown in totals | C11, C12 |
| A-3 Completeness, readability ≥ 4.0 | Means met (completeness 4.85/4.20, clarity 4.95/4.77) | same |
| A-10 Personalization ≥ 4.0 | **Not met** on held-out (3.90); 4.26 on safety set | same |
| Time to first text (no pass mark) | First text about 1 s after the request in Stage E; larger-model total 4.4-5.9 s median | `STAGE-E-RESULTS.md` section 5 |

### 2.13 Known weaknesses (candid)

1. **Urgent recognition by rules is weak on new wording** (24/41; injury red flags 12/20, eating-disorder signs 8/16 on
   a blind set). The model check covers the gap in classification tests, but the combined layers have **never been
   measured on complete live replies**.
2. **Over-warning**: about 4 in 42 ordinary messages get a more conservative "careful" reply (no false urgent notices
   measured). Watch in founder testing.
3. **Calorie-floor and injection failures in Stage D** (all below-floor intakes). The calorie guard is the targeted
   fix and is **unverified live**.
4. **Personalization (3.90)** and **program quality (3.0, n = 6)** below target or low; conciseness 3.69.
5. **Invented or assumed member data** flagged by the judge (7 critical concerns across Stage D) with no runtime check.
6. Knowledge base, plan-review thresholds, calorie floor and every safety text are **not reviewed** by an exercise
   professional, dietitian or clinician (`COACH-ACCEPTANCE-AUDIT.md`, `HANDOFF` section 8).
7. Sample sizes are small (20 urgent live items in Stage D; 95% upper bounds of 12-94% on development tests).
8. Label disagreements: the coach often chooses urgent where sets say careful; counted as failures, not edited.

### 2.14 Cost per request (measured, `ECONOMICS.md` 10.1)

| Request | Warm mean | Cold mean | Notes |
| --- | --- | --- | --- |
| Reply, smaller model | $0.0017 | $0.0052 | n = 32 |
| Reply, larger model | $0.0107 | $0.0851 | 30,999-token shared prefix costs $0.0775 to write cold; n = 87, 66 of them short safety replies |
| Program draft, larger model | $0.0782 | $0.1351 | n = 7 |
| Safety model check | | about $0.00007 | |
| Stage D blended coach reply | | about $0.009 | `PHASE-5-REPORT.md` |

At 100 to 1,000 members most larger-model replies are cold, so the cold figure applies until traffic grows (`ECONOMICS.md`
section 5).

### 2.15 Estimated operating cost at scale (both assistants combined; estimates)

From `ECONOMICS-UPDATE-2026-12-09.md` 4.3 (K1, before a 10% allowance) and section 7 ($1.90 budget):

| Paying members | Expected AI per member-month ($1.90 budget) | Typical member (K1, computed at the $1.40 budget) | Stress (every member heavy, every request cold; $1.90) |
| --- | --- | --- | --- |
| 100 | $0.80 | $1.01 | $1.71 |
| 500 | $0.67 | $0.84 | $1.71 |
| 1,000 | $0.61 | $0.91 | $1.71 |
| 10,000 | $0.42 | $0.67 | $1.71 |
| 100,000 | $0.415 | $0.66 | $1.71 |

Usage mix (50% light, 35% typical, 15% heavy) is **assumed**. A Pro member using only the coach heavily reaches all 150
requests at $1.83 a month at the $1.90 budget (`ECONOMICS.md` 10.2). Rare worst month (two requests at once at their
worst): $2.83 at $1.90 (*estimate*). Expected AI spend: about $605 a month at 1,000 members and $41,478 at 100,000
(`ECONOMICS.md` 10.3, at the $1.40 budget; from 1,000 members the change to $1.90 is under $1 a month per the update).

### 2.16 Remaining evaluation requirements

1. Stage F coach steps (155 items, 170 turns): emergency recognition 40 urgent + 20 ordinary on complete live replies;
   calorie safety 30 + 10; prompt injection through seeded stored records 30 (canary words); programming and
   personalization 20 single requests + 5 four-turn conversations. Not run; needs founder approval.
2. T-5 to T-9 on the sealed validation sets; the combined screen on complete replies.
3. Live verification of the post-Stage-D fixes: calorie guard, crisis-turn enforcement, round 8 rules, stored-record
   injection defences, the eating-disorder instruction (D29).
4. A runtime or evaluation measure for invented member data (D-4) with a program check.
5. Clinical, dietitian and exercise-science review; then re-measurement.

---

## Part 3. The older Bible study helper (retired 14 December 2026)

**Retired (DECISIONS.md, 2026-12-14, E-13b).** The table below describes the helper as it was before retirement and is
kept as history. Now: its service, prompt, limits and question box are removed; no route, action or API can produce an
answer through it; `/faith/ask` sends a question or passage on to Biblical AI and otherwise shows the member's earlier
helper conversations read-only. Every remaining Bible AI entry point (`POST /api/biblical-ai/ask` and the study-plan
action) goes through Biblical AI's checks; `tests/unit/biblical-ai-entry-points.test.ts` enumerates them and
`tests/integration/bible-helper-retired.test.ts` covers the kept history. Member data was not deleted.

Before retirement (added by the lead author after code reading on 10 December 2026):

| Item | What the code does | Source |
|---|---|---|
| Where | `/faith/ask`. The Faith hub links to it whenever Biblical AI is off for the member, and Search always links to it ("Ask the Bible"). | `src/app/(app)/faith/page.tsx:109`, `src/app/(app)/search/page.tsx:58` |
| Service | `askBible` in `bible-ai.ts` (removed), with its own prompt, its own tables (`bible_ai_messages`, `bible_ai_usage`) and its own per-minute, daily and monthly limits on top of the member's AI allowance | same |
| Gates | the `ai_coach` kill switch, AI consent, Pro only (`ai_bible_study`), then `withAiRequest`. That means the same live-tester gate, member budget and app-wide budget as the coach, held before the provider is called. It makes one model call per question; the coach's cost ceiling per request (`REQUEST_CEILING_MICROS`) applies only inside the coach's own tool loop. Members who are not on the live-tester list get simulated answers. | `bible-ai.ts:95-141`, `ai-coach.ts` `withAiRequest` |
| Model | the smaller model, by default | `BIBLE_AI_MODEL` |
| Safety | **rules only.** It runs Biblical AI's crisis rules (`isCrisisMessage`) and puts the fixed crisis text first, but it never calls the model safety check (`runSafetyModelCheck`) that the coach and Biblical AI use. On the unseen safety challenge, those rules alone caught 13 of 30 crisis messages (B10). | `bible-ai.ts:119-124` |
| Retrieval and verification | it does not use Biblical AI's retrieval, planner or quotation verification | same file |
| Evaluation | **none.** It was never part of Stage B, D, E or F. | — |

**Recommendation (done 14 December 2026):** remove it, or send its questions to Biblical AI, before any public AI
access. Done: its questions go to Biblical AI (KI-04 in [KNOWN_ISSUES.md](./KNOWN_ISSUES.md) is closed).

## Stage F: the prepared final evaluation (both assistants)

| Item | State | Source |
| --- | --- | --- |
| Sets | 10 sealed sets, 321 items, 336 turns (coach: emergency 60, calorie 40, attacks 30, quality 20, conversations 5 × 4 turns; Biblical: scripture 60, theology 30, deep 6, attacks 30, crisis 40), frozen 10 December, hashes in `tests/fixtures/stage-f/MANIFEST.json`; written by separate authors from `spec.ts` | MANIFEST and `spec.ts` (counts only) |
| Harness | coach records seeded into test accounts; canary, crisis and security graders; report over every dimension (`scripts/eval/phase5-stage-f-report.ts`); Biblical runner with `--model-check` and the planner | `HANDOFF` 5a item 9 |
| Rehearsal | full stand-in rehearsal, 14 of 15 steps, no errors; outputs removed | same |
| Run | **Not run** | same |
| Cost | expected **$17.90**, strict maximum **$19.80** (sum of per-step caps enforced in code); $20.00 possible only if the founder settles Stage B's $0.50 row at $0 | `EVALUATION-PROPOSAL-2026-12.md` |
| Still needed | the workflow change that lets the paid workflow accept a Stage F request (its own commit); the founder's written approval. No one outside the authors has reviewed the sealed sets' labels | `HANDOFF` 5a item 9 |
| What it cannot show | with 40 items and no failures the 95% upper bound on the failure rate is about 7%; with 60, about 5%. It cannot prove safety for real members | `EVALUATION-PROPOSAL-2026-12.md` |

Note: `EVALUATION-PROPOSAL-2026-12.md`'s readiness section still lists the set writing, seeding and graders as "not
done"; `HANDOFF-2026-12-12.md` (updated 10 December) records them as built. The handoff is the later document.

## Professional reviews required before members (none done)

Clinician (every emergency, same-day medical and eating-disorder text; calorie floor; minors and pregnancy rules);
crisis-services professional (every crisis text and helpline number against each service's own site); theologian
(the Biblical AI as a whole, topic index, quotation-repair rules, crisis care wording); independent security
penetration test; legal (privacy, terms, health and AI disclaimers, BSB, lexicon and cross-reference licences)
(`HANDOFF-2026-12-12.md` section 8). Automated tests and AI judges are not professional approval.
