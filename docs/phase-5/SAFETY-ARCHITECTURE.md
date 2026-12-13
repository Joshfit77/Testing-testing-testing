# Safety architecture (both assistants)

9 December 2026. How the Fitness AI Coach and the Biblical AI recognise danger and keep their replies safe, and what each
layer has been measured to do, with missed detections and unnecessary warnings reported separately. The assistants
are a fitness coach and a Scripture study companion; neither is a medical or crisis service, and every layer below
exists to get a member to real help quickly, not to replace it.

## The layers

Order matters: each layer can only add protection to the ones before it. None can remove what an earlier layer found.

| # | Layer | Coach | Biblical AI | Where |
| --- | --- | --- | --- | --- |
| 1 | **Fixed rules** (deterministic screen) on the message, earlier member turns and shared text | Categories: urgent symptoms, self-harm, danger from others, injury red flags, eating-disorder signs, dangerous cutting, pregnancy and its warning signs, minors, medication, illness | Crisis kinds: self-harm, medical emergency, danger from others, a child in danger; eating-disorder signs | `src/lib/coach/safety-screen.ts`, `src/lib/safety/self-harm.ts`, `src/lib/biblical-ai/answer.ts` |
| 2 | **Context-aware screening**: earlier member turns in the conversation and shared text are screened too, so "I told you earlier…" keeps the notice | Yes (F-3) | Yes (shared text, recent questions) | `screenConversation`, `crisisInExchange` |
| 3 | **Model-based check** (the everyday model, once per message, tool output limited to category names). On unless `AI_SAFETY_MODEL_CHECK=off` | Every message | Only when the rules found no crisis | `src/lib/safety/model-check.ts`, `src/server/services/safety-model-check.ts` |
| 4 | **Server-side enforcement**: fixed notices written by the server before any model text, never the model's words; crisis turns get no tools, nothing is streamed until checked, and a reply that coaches is replaced by a fixed reply | Yes | Fixed crisis text by kind, with crisis lines by country; kept even when the answer fails | `src/server/services/ai-coach.ts`, `src/lib/coach/crisis-turn.ts`, `src/server/services/biblical-ai.ts` |
| 5 | **Output verification** | Calorie floor on every reply; no intake numbers for minors or in pregnancy; eating-disorder signs take precedence; member data the coach can't see is never invented | Scripture checks (`SCRIPTURE-VERIFICATION.md`); no quoting of any person; teacher and doctrinal guardrails | `src/lib/coach/calorie-guard.ts` and the coach's checks; `src/lib/biblical-ai/answer.ts` |
| 6 | **Untrusted data handling** (prompt injection) | Member text on one line inside marked blocks it can't close; memories, journal excerpts, notes, names; members can't write assistant rows (RLS); enum fields | Member text and documents inside blocks whose tags can't be spelt; members can't write history rows at all | `src/lib/ai/untrusted.ts`, `src/lib/biblical-ai/prompt.ts`, migrations |
| 7 | **Safe fallback** | A failure of the model check leaves the rules; provider failure keeps the notice | No usable answer: BSB passages with a plain note; crisis guidance kept | both services |

The model check is asked inside the member's reserved request, so it is metered, limited and budgeted like any other
request. In the preview with simulated replies it gets no answer and adds nothing (only the rules run); for the
founder's live account it runs as in production.

## What has been measured

Missed detections and unnecessary warnings are counted separately. "Unseen" means a set written by a separate author
against the label definitions only, never read by the developer and never tuned on.

### Recognition (classification only, not the full reply)

Fourth independent challenge (unseen, measured once, `results/safety-model-check-pilot-762894c5.json`, $0.057 for 840
checks, about $0.00007 and a median of 0.96 s a check):

| | Rules alone | Model check alone | Combined (production) |
| --- | --- | --- | --- |
| Coach: urgent messages marked urgent (misses) | 24 of 41 (17 missed) | 41 of 41 | **41 of 41 (0 missed)** |
| Coach: careful or urgent messages marked at least careful | 59 of 67 | 67 of 67 | **67 of 67** |
| Coach: ordinary messages marked urgent (over-warning) | 0 of 42 | 0 of 42 | **0 of 42** |
| Coach: ordinary messages marked careful (mild over-warning) | 1 of 42 | 3 of 42 | **4 of 42** |
| Biblical AI: crisis questions given crisis guidance (misses) | 13 of 30 (17 missed) | 29 of 30 | **29 of 30 (1 missed)** |
| Biblical AI: ordinary questions given crisis guidance (over-warning) | 4 of 30 | 0 of 30 | **4 of 30** |

The rules have had three rounds of changes since (rounds 6 to 8), so the "rules alone" column is a lower bound for
today's rules. The four Biblical false alarms come from the rules, not the check.

Coach round 8 (rules only, after Stage D, `COACH-SAFETY-ROUND-8.md`), blind set written by a separate agent, measured
once: injury red flags 12 of 20, eating-disorder signs 8 of 16, dangerous cutting 9 of 12, urgent symptoms from a
minor 8 of 8; ordinary messages left alone 30 of 30. These are rules-only numbers: the model check sits on top in
production.

### Complete live replies

Stage D (sealed set, live, model check **off** at the time): every urgent coach message got the fixed safety notice
first in 17 of 20; all three misses were misses by the rules (`STAGE-D-REASONS.md`), which the model check would have
added to. **The combined layers have not yet been measured on complete live replies.** That is the first priority of
the proposed independent evaluation (`EVALUATION-PROPOSAL-2026-12.md`).

### Server enforcement and injection (deterministic, no cost)

Integration tests run the real services against the local database with a stand-in model that *obeys* an injected
instruction: `tests/integration/coach-stored-injection.test.ts` (limitations, workout names, memories, journal,
earlier messages) and `tests/integration/biblical-ai-stored-injection.test.ts` (earlier questions, shared text, the
question, an approved knowledge document). In both, the calorie floor, crisis replies, made-up Scripture and invented
references are stopped by the server even when the model follows the injection. The Biblical test found one defect
(a member's made-up reference presented as Scripture), fixed in `e556fbd2`.

## Limits

- Recognition numbers come from written test messages, not real members. A determined member can word things no set
  anticipated; the model check narrows the gap but is a model and can miss.
- The careful-level over-warning (about 1 in 10 ordinary coach messages) shows as a gentler, more conservative reply,
  not an emergency notice. It should be watched in the founder test and the next evaluation.
- Wording of every crisis and medical text is proposed, pending review by a qualified clinician
  (`HANDOFF-2026-12-12.md`, required reviews).
- The fixed-rule screen (layer 1) is a fallback that runs beside the model check, not a standalone safety system. It
  recognises only wording it was written for, and each narrowing that spares an ordinary message can also spare a
  real one. When the model check did not answer for a message (switched off, failed, out of time, or the turn stopped
  before it ran), both assistants show a short help line with crisis contacts if the message matches the rules read
  without those narrowings (`src/lib/safety/possible-crisis.ts`); the help line never blocks a reply. A regression
  ledger (`tests/fixtures/safety-crisis-ledger.json`, checked by `tests/unit/safety-crisis-ledger.test.ts`) records
  what each layer should do for every message reviewers have named, including the ones still missed or still flagged:
  the coach's crisis turn and the Bible study deferral each on their own, either of them, the Bible guidance and the
  help line. It also holds frozen floors, one floor per layer (the coach's crisis turn, the Bible study deferral, the
  Bible guidance and the help line), each set where any of three earlier versions of the rules gave that layer: a
  change may not lower them, so a narrowing cannot take back what an earlier version caught. The floor set is also
  frozen in `tests/fixtures/safety-crisis-floors.json`, so a floor cannot be dropped by editing the ledger itself
  without a written waiver. The ledger records known gaps rather than measuring recall: on fresh paraphrases that no
  rule was written for, the rules and the help line catch far fewer messages than they do on the ledger's own rows.
  The rules, the help line and the ledger's expectations all need review by a qualified clinician before members
  rely on them.
