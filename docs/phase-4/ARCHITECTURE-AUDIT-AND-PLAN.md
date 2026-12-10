# Phase 4: AI Coach architecture audit and implementation plan

3 December 2026. Written before any Phase 4 code change.

## Starting point

- Checkpoint `f295a8cf` (end of Phase 3) is the tip of both `claude/sharp-cray-8y0uuv` (development) and
  `claude/narrow-gate-biblical-ai` (preview). Phase 1 (`15d621b1`) and Phase 2 (`140ac580`) are ancestors. No later
  approved change exists. A local tag `checkpoint/phase3-f295a8cf` marks it; the commit itself is on GitHub in both
  branches, so it is recoverable from there too.
- `main` is `aad49a15` and is not touched.

## What already exists (audited, not rebuilt)

The AI Coach is far from a bare chatbot. Phase 4 builds on it rather than replacing it.

| Area | What is there | Where |
|---|---|---|
| Provider and models | Anthropic SDK; Haiku 5.5 for routine requests, Sonnet 5.5 for plan generation and for chat about program design, trend reviews, pain, injury or medical conditions | `src/lib/coach/routing.ts` |
| Larger-model share | A monthly cap per member (about 10% of the Pro allowance), with 2 requests held back so program generation stays possible; downgrades are announced, never silent | `routing.ts`, `ai-allowance.ts` |
| Metering | Every request is reserved in the database before the provider is called, under a per-member lock: monthly request limits, per-minute limit, in-flight limits per member and app-wide, member monthly money budget, app-wide monthly and daily budgets, a hard per-request cost ceiling | `ai-coach.ts` `reserveUsage`, migrations 081 and earlier |
| Accounting | Real token counts and cost (cache reads and writes priced separately) recorded after each request; failures give the member's request back while the app's spend still records what the provider billed; budget alerts at 50/75/90/100% | `ai-coach.ts`, `ai-economics.ts`, `ai-budget.ts` |
| Cancellation | Closing the chat does not stop the server: the answer is still saved and counted, so cancelling cannot be used to get free requests. A retried message with the same id gets the saved answer, not a second charge | `api/ai/chat/route.ts`, `replayRequest` |
| Timeouts | Each provider call up to 120 s, one retry; the whole turn ends at 165 s; plan generation is sent once | `prompt.ts` |
| Tools | 23 tools. Reads: recent workouts, exercise history, nutrition summary, program week, exercise search, food nutrition, a calculator (e1RM, %1RM, plates, conversions, calorie budget), training review, sleep summary, lift progress analysis, running summary, recovery summary, recall of earlier conversations, program recommendations. Proposals (nothing changes until the member taps Confirm): exercise swap, nutrition targets, bodyweight entry, target load, deload week, volume change, memory, forget memory, start a program | `src/lib/coach/tools.ts`, `src/server/coach/tools.ts` |
| Validation | Every tool input is checked against a strict schema on the server; proposals are checked again against the member's current data when confirmed | same, and `src/server/actions/coach.ts` |
| Program generation | "Plan mode": Sonnet produces a structured plan; the server checks the shape and that every exercise is in the library; the member reviews it and saves or activates it; saving never overwrites the current program and cannot happen twice | `ai-coach.ts`, `validation/ai.ts`, `actions/coach.ts` |
| Knowledge | A long static prompt: role, safety and scope, training principles, technique, substitutions, periodisation, hypertrophy, strongman, combat S&C, conditioning, recovery, nutrition, supplements with evidence ratings taken from the app's own supplement page | `src/lib/coach/knowledge.ts` |
| Christian identity | Always on (Phase 2), at most one verse when it fits, quoted only from the app's own list, never in safety replies, never tied to worth, appearance or performance | `knowledge.ts` `CHRISTIAN_IDENTITY_INSTRUCTIONS` |
| Untrusted text | Member-written text, journal excerpts and memories are wrapped as data and the prompt says they are never instructions | `src/lib/ai/untrusted.ts`, `context.ts` |
| Consent | No request goes to the provider without the member's AI data consent; wellness, health-data and prayer-journal sharing each need their own permission (journal sharing is off by default and per entry) | `ai-coach.ts`, `snapshot.ts` |
| Memory | On/off, per-conversation off, add, edit, delete, delete all; stored encrypted ("sealed"); never health details or prayer entries; saved only when the member taps Save | `memory.ts`, `actions/coach-memory.ts`, `/coach/memory` |
| Kill switches | `ai_coach` and `ai_plan_generation` flags, closing on error for the strict ones | `flags.ts` |
| Preview | The demo answers from a script in-process; every reply is labelled "Simulated demo reply"; nothing reaches a provider | `src/lib/demo/simulated-ai.ts` |
| Evaluation | 30 synthetic-member scenarios, a judge, a spending-capped proxy for a live run, a scripted self-test; no live run has been made for the Fitness coach | `scripts/ai-eval`, `docs/LIVE_AI_TEST_PLAN.md` |

## Gaps found, measured against the Phase 4 directive

1. **Members must choose a category first.** The coach screen has "Chat" and "Plan" tabs; a program request typed in
   Chat is not drafted as a program. (Directive section 3.)
2. **Live AI is not limited to the founder.** With the `ai_coach` switch on (it is on unless set off) and a key
   configured, every Pro member gets real AI. There is no allow-list of testers, no record of how long each request
   took, and no screen that shows the founder model, cost and time per request side by side with whether the reply was
   live or simulated. (Section 19.)
3. **Generated programs are checked only for shape and exercise ids.** Not checked: equipment the member has, weekly
   hard sets per muscle (excess volume), whether the prescribed work fits the stated session length, the same exercise
   twice in a day, more days than the member trains, exercises they skipped for pain. The warm-up is a fixed text; there
   are no substitutions and no explicit deload in the plan itself. (Section 6.)
4. **Nutrition averages treat a half-logged day like a whole one.** No flag for days that are probably incomplete, no
   protein per kilogram, no hydration, no logging consistency, no variety, no weight trend in one place. (Section 8.)
5. **Exercise records are reachable only through search.** No tool returns an exercise's full verified record (muscles,
   training focus, instructions, alternatives, demonstration link and its review status), no deterministic
   substitution finder, and replies cannot link to an exercise's page inside the app. (Section 11.)
6. **Evidence and citations.** The prompt does not tell the coach how to grade evidence (strong, moderate, emerging,
   preference, disputed) or forbid invented studies and citations. (Section 4.)
7. **Running programming** (beginner, 5K, 10K, longer, sprints, agility, safe weekly increases) and **illness,
   medications, pregnancy and known medical conditions** are thin in the knowledge base; safety relies entirely on the
   model following the prompt, with no server-side screen for urgent symptoms. (Sections 9 and 15.)
8. **The evaluation set is small** (30 scenarios) and has no held-out part. (Section 20.)
9. **Stale text:** the compact offline rules still say faith content is only for members who asked for it, which Phase 2
   replaced; a comment in `prompt.ts` still talks of "faith users".

## Plan, in order

Each step is committed on its own with its tests. Nothing is merged into `main`, nothing is deployed, no paid request
is made.

| Step | What | Done when |
|---|---|---|
| P4-1 | **Founder-only live AI.** A strict switch `ai_coach_public` (off unless set on). While off, real-provider coach requests are allowed only for accounts on a live-tester allow-list kept by an administrator; everyone else is told the coach is not open yet. Simulated (preview) and local test stand-ins are not live AI and are unaffected. Record each request's time taken; an administrator screen lists recent requests with live or simulated, model, tokens, cost and time | Unit and integration tests of the gate, the allow-list and the records |
| P4-2 | **One coach, no categories.** Remove the Chat/Plan tabs. The server recognises a request for a new program and drafts one (if the member's plan includes it); everything else is chat, where the coach can still point to program drafting. A labelled set of phrasings, frozen before the rule is written, plus a separate held-out set, measure it | Rule passes the frozen set; held-out result reported as measured |
| P4-3 | **Programs.** The plan gains a warm-up per day, substitutions per exercise, a deload note and an estimated session length computed by the server. The server checks equipment, weekly sets per muscle, session length, duplicates, days per week and exercises skipped for pain, and rejects or flags. The review card shows the checks, the estimated time and links to each exercise | Deterministic tests for each rule |
| P4-4 | **Deterministic analysis tools.** `analyze_nutrition` (probably-incomplete days set apart, protein per kg, calories against target on complete days, logging consistency, hydration, variety, weight trend), `get_exercise_details` (the verified record with a demonstration link and its review status), `find_substitutes` (same pattern and muscles, equipment the member has, nothing skipped for pain). Each figure says whether it was recorded, reported, estimated or missing | Unit and integration tests |
| P4-5 | **Safety and knowledge.** A server-side screen for urgent symptoms, eating-disorder signals, self-harm, minors, performance-enhancing drugs and dangerous cutting that (a) routes the request to the careful model, (b) adds a fixed safety notice the model cannot remove for urgent cases. Knowledge additions: evidence grading and no invented citations, running programming, illness, medications, pregnancy, medical conditions, allergies | Frozen labelled safety set; unit tests |
| P4-6 | **Interface.** Single composer, exercise links in replies, suggested follow-up questions, the program card above, remaining requests visible, existing feedback and controls kept | Browser tests |
| P4-7 | **Evaluation framework.** A frozen Fitness AI dataset covering every category in section 20, split into a development part and a held-out part whose hash is recorded before any tuning; deterministic checks kept separate from judged answer quality; the free self-test runs it end to end | Self-test passes; no live run |
| P4-8 | **Costs.** Light, typical and heavy member estimates from the current prices and measured token sizes of the prompt, labelled as estimates | Document |
| P4-9 | **Preview.** Simulated, labelled walkthroughs of the new workflows; test guide entries; the version chip reads Phase 4 | Preview tour passes |
| P4-10 | **Regression and report.** Every suite, the preview checks on GitHub, screenshots, the acceptance report | All checks run and reported as they came out |
