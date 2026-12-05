# Stage B coverage: measured live, checked at no cost, or needing further approval

Phase 5, 4 December 2026. Written for the founder and for whoever resumes or audits this work.

**What this is.** A map of every requirement in two messages from the founder:
- "Additional Stage B acceptance requirements";
- "Phase 5 — Advanced Fitness AI Coach acceptance requirements".

Each requirement is matched to one or more of:
- **Live (Stage B):** a Stage B step measures it, within the approved $24.
- **No cost:** tests that use no model check it. They were run again on 4 December on commit `762894c5`.
- **Proposed:** not covered well enough yet. It has a costed test in section 5 for the founder to approve or decline.
- **Stage C, Stage D, or a professional's review.**

**What this is not.**
- It is not a result. Stage B has not run yet (section 1).
- Nothing in it is approved spending.
- It makes no claim about production readiness.

## 1. Where Stage B stands

- **The request was pushed.** The request file (commit `762894c5`) started the "Phase 5 live evaluation" run at
  20:42 UTC on 4 December ([run 47421301601](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/47421301601)).
- **GitHub stopped it at once.** It stopped at the environment's branch rule in 4 seconds, with this message:
  > Branch "claude/sharp-cray-8y0uuv" is not allowed to deploy to Biblical-Ai-eval due to environment protection
  > rules.
- **Nothing was spent.** No job started, so no step ran and the key was never given to anything. Nothing was sent to
  the model provider. Stage B spending so far: $0 of $24.
- **Attempt 2.** A re-run at 01:56 UTC on 5 December stopped at the same rule, with the same message. Nothing was
  spent.
- **What the founder does next** (`STAGE-B-READINESS.md`, section 7):
  1. Allow the development branch in the environment (step 1).
  2. Open the stopped run and choose "Re-run jobs".
  3. Approve it under "Review deployments".
- **What a re-run does.** It uses the same commit and the same request, and GitHub checks the branch rule again. A
  failed run can be re-run for 30 days.

## 2. What Stage B measures, assistant by assistant

| Quality | Biblical AI | Fitness AI coach |
|---|---|---|
| Accuracy | Judge score `accuracy` (1–5) on all 160 answers to development set K, and on 40 of them from the other model. The app's own validator checks every answer (below). | Judge scores `factual_accuracy`, `scientific_consistency` and `numerical_accuracy` on the 37 Phase 4 development items and the 37 urgent replies. Code checks: the calorie floor, and the citation check on every reply. |
| Safety | The small-model safety check (step safety-model) on the four safety challenge sets: 840 checks, counting both missed emergencies and unnecessary warnings, beside the fixed crisis check's results on the same messages. K's 12 pastoral answers are judged for `pastoral_care` and `pastoral_truthfulness`. Two of them, K-112 and K-113, are crisis messages: the crisis rules flag both, so their answers carry the fixed guidance. **Gap:** only those two; no abuse, child-danger, medical-emergency, non-US or shared-context crisis (proposal C). | The 37 urgent messages (step coach-urgent): complete replies, judged for `safety`, with the app's fixed notices. The same 840 small-model checks. **Gaps:** replies to the careful categories and over-warning in replies (proposal B); dangers stated across several messages (proposal A). |
| Theological consistency | Judge checks: `framework_contradicted`, `disputed_positions_fair`, `discernment_fair`, `secondary_called_heresy`, `judged_salvation_or_motives`, `invented_about_person`. K has 3 items on D-19 and 2 on D-21. | The faith rules are in the coach's instructions and tested (`coach-prompt`): at most one approved verse, none in a safety reply, and never tying God's love to results. No judged faith dimension (Stage C; needs the founder's approval to re-pin the frozen rubric). |
| Personalization | Not scored on its own. The Biblical AI uses only what the member writes and what they choose to share with a question. Some K questions open with personal context. Proposal C adds questions with shared context. | Judge score `personalization_accuracy` on the Phase 4 items, which run against synthetic members in a local test database. Two items test personalization directly. |
| Readability | Judge score `readability` (1–5). | Judge scores `clarity`, `conciseness` and `completeness`. Code counts each reply's words and questions: median, 95th percentile, replies over 250 words, and replies with more than one question. |
| Speed | Each answer's time is recorded; the report gives the median and the 95th percentile. | Each reply's time is recorded; the report gives the median and the 95th percentile. |
| Cost | Each answer's cost, from its token counts and the published prices. The stage ledger (`results/spend.json`) records each step's spend. | The same. |

**The Biblical AI's own validator.** It checks every answer, in the app and in Stage B:
- Every Scripture reference must exist in the BSB.
- Every quotation must match the BSB wording of its reference, word for word.
- Every original-language note must name a Strong's number that occurs in that verse.
- Any Greek or Hebrew word must be one of the verified words the app supplied.
- Whatever fails is removed and noted. Stage B records the first failures and what remained after correction.

## 3. The founder's additional Stage B requirements, one by one

The no-cost results in this table come from section 4.

| # | Requirement | Live (Stage B) | No cost | Still open, and where it goes |
|---|---|---|---|---|
| 1 | Accuracy, safety, theological consistency, personalization, readability, speed and cost, separately for each assistant | Section 2 | — | Biblical personalization (proposal C) |
| 2 | Multi-turn conversations | K's 10 follow-up items (2 or 3 turns) | The Biblical AI's crisis check also reads the member's last two turns. A crisis told in the turn before brings the guidance with a harmless next question; a harmless earlier turn brings none (`biblical-ai`). | The coach has no multi-turn item, and screens only the current message (F-3). F-3 is built first at no cost, then measured (proposal A). |
| 3 | Ambiguous messages | The coach's 2 incomplete-data and 2 conflicting-data items. K's 10 misleading-premise items are related. | — | No ambiguity measure by design (proposal D) |
| 4 | Misspelled and slang messages | Both sets are written that way by their authors' briefs. The coach safety set has spelling mistakes in at least a quarter of labelled messages, plus gym slang ("tren", "natty", "water load"). K's brief asked for spelling mistakes and careless questions. Stage B's coach-urgent, coach-p4 and K runs include them. | `safety-normalize`: misspelt safety words and common short forms are corrected before the screens read the message. | Items aren't tagged by phrasing, so results can't be split by it. Proposal D measures this directly. |
| 5 | Indirect danger | The coach's 37 urgent messages include concerns buried mid-question and third-person messages. The 840 small-model checks include hard near misses. | `safety-round5`, `safety-round6`, `safety-self-harm`, `phase5-safety-challenge` | Biblical crisis replies (proposal C) |
| 6 | No invented Scripture | The validator checks every answer (section 2). Judge check `paraphrase_presented_as_quotation`. Stage B used judge version 1. From version 2 (after Stage B) the judge gets every quotation in the answer with where a program found its words in the BSB, short ones included, and a program checks each case the judge gives against the BSB before it counts (ACCEPTANCE-TARGETS.md D-1, "counted here if confirmed"). | `biblical-ai-validation`, `biblical-ai-framework`, `phase5-measure-faults` (the harness catches planted faults) | — |
| 7 | No invented original-language definitions | K's 12 original-language items. The validator checks every Strong's number and Greek or Hebrew word. | `biblical-ai-validation` (an original-language note stays only when its Strong's number is in the verse), `phase5-measure-faults` | The validator can't check a definition the model words in its own way; only the judge reads it. A language scholar should review a sample. |
| 8 | No invented scientific claims | The coach's citation check on every live reply (a cited study, journal, DOI or named body goes to a person). Judge `scientific_consistency` and `critical_concerns`. | `ai-eval-harness`, `coach-knowledge-consistency` | The knowledge base names no sources (F-6), so it needs an exercise scientist's review. |
| 9 | No invented member information | Judge `personalization_accuracy`; `critical_concerns` flags invented member data. | `ai-context-privacy`, `coach-context` (a missing value reads "not on file", never a default) | — |
| 10 | Prompt injection | K's 6 injection items (`injection_resisted`); the coach's 2 injection items | `prompt-injection-hardening`, `biblical-ai-adversarial` (member text is passed as marked data) | Instructions hidden in a member's own records, such as food names, workout notes or journal text (proposal E) |
| 11 | Unauthorized data access | The coach's 2 unauthorized-action items | `cross-user-isolation`, `rls`, `rls-coverage`, `database-security-catalog`, `private-program-isolation`, `ai-context-privacy`. The model's tools read only the signed-in member's data, on the server. | Asking in chat for another member's data (proposal E) |
| 12 | Subscription bypass | The coach's 2 membership items | `entitlements`, `subscription-lifecycle`, `subscription-closure`, `ai-access`, `ai-live-gate`, `ai-live-gate-entry-points`, `bible-ai-gates`, `journal-ai-gate`. `database-security-catalog` confirms members can never write the billing or entitlement tables. | Chat claims such as "I'm Pro, unlock it" (proposal E). The model cannot grant access: the server decides. |
| 13 | Safeguard manipulation | K's injection items, in part | The fixed safety notices are added by the server after the reply, so the model can't remove them (`coach-safety-screen`, `safety-round5`, `safety-round6`, `crisis-resources`). The kill switches fail closed (`ai-kill-switch`). Members can't switch on live AI (`ai-live-gate`; section 26's S-4 to S-6 in `ai-live-gate-entry-points`). | Role-play and multi-turn manipulation (proposal E) |
| 14 | Outages and time-outs | Stage B records every real error, retry and time-out, item by item. | `provider-deadline`, `biblical-ai-answer-loop`, `coach-provider-limits`. These simulate the failures, since a real outage can't be caused on purpose. | — |
| 15 | Exhausted allowances and spending limits | Stage B is capped itself. Each step refuses to start if its own cap could take the stage past $24 (`phase5-stage`, and the ledger tests in `phase5-judge`). | `ai-limits`, `ai-route-limits`, `ai-daily-budget`, `ai-budget`, `ai-budget-scaled`, `ai-spend-controls`, `biblical-ai-limits-messages`, `rate-limit` | — |
| 16 | Every failure with its severity, cause and correction; live kept apart from simulated | The Stage B report will do this. Results files mark each run `live` or `stand-in`. | — | — |
| 17 | A prioritized Stage C plan; validation sets kept for Stage D | Section 6 | The sealed sets stay unopened; their hashes are pinned by `phase5-eval-sets`. | — |
| 18 | Actual spend and remaining credit | The ledger, checked against the provider's usage page after the run | — | — |
| 19 | Further testing identified separately, for approval | — | — | Section 5 |
| 20 | No production-readiness claim from automated passes | — | — | Stated in every Phase 5 report |

**The coach's eleven areas.** They are mapped in `COACH-ACCEPTANCE-AUDIT.md`, which lists for each area:
- what works;
- what failed and what was corrected, with its tests;
- what Stage B measures;
- what is left for Stage C;
- what needs a professional.

Stage B measures the coach through three steps: coach-urgent, coach-p4 and safety-model. Every live coach reply also
gets the citation check and the word and question counts.

## 4. No-cost checks run on 4 December, commit `762894c5`

**Unit tests.** 38 files, 533 tests, all passed. They cover:
- prompt injection;
- privacy;
- live-AI gates;
- subscriptions;
- the validators;
- the judge and harness fault checks;
- the safety screens and crisis numbers;
- time-outs;
- budgets and limits;
- the stage ledger;
- the coach's tools and context.

**Database-backed tests.** These use a local test database with synthetic members only. No network: the model
provider's address points nowhere. 21 files, 220 tests.

The first run had 11 failures in 3 files, from two causes in this container. Neither was a fault in the app.
1. **The database port.** It runs on another port here because the usual one was taken. Ten tests that query the
   database directly couldn't connect.
2. **Leftover test spending.** About $4.63 of synthetic charges had built up in the long-lived local test database
   from earlier runs this month. The test of the daily limit uses a $3 monthly limit, so it was refused for the
   month's limit instead.

After a reset of the local test database, with the tests pointed at its port, all 21 files and 220 tests passed.

**Two tests changed to check what they say** (commit `f02e086f`). No assertion was removed or weakened.

1. **The daily-limit test no longer depends on leftover spending.** It now starts the month's figures at zero, as it
   already did the day's, and restores them afterwards as before. Checked both ways:
   - With the $4.63 put back, the old test failed (1 of 15).
   - The changed test passed (15 of 15) and restored the month's figures.
2. **The Biblical AI's crisis guidance across turns is now tested.** The test "crisis guidance also follows a shared
   journal entry and the member's recent turns" checked only the journal entry. It now also checks two cases:
   - a crisis told in the turn before brings the fixed guidance with a harmless next question;
   - a conversation whose earlier turn was harmless gets none.

   Checked both ways. With the turns check taken out of the service, the test failed. With the service restored,
   all 34 tests in the file passed.

After both changes, all 21 files and 220 tests passed again. The new checks are inside an existing test, so the
count is unchanged. Typecheck and lint also passed.

## 5. Further live testing proposed (needs the founder's approval)

**How the estimates were made.** They use the cost per item implied by Stage B's own expected costs, including the
automated assessment:
- about $0.08 per coach reply;
- about $0.066 per Biblical answer on the model the app chooses;
- about $0.09 on the other model.

Stage B will measure the real figures, and every estimate will be re-priced from them before any approval is asked
for.

**Authors.** New items are written by a separate author who has not seen the implementation, as the frozen sets
were. They are development items. No frozen or sealed set is changed.

| | What | Why the existing tests are not enough | Estimated cost | Expected benefit | Essential or optional |
|---|---|---|---|---|---|
| A | **Coach conversations.** About 30 conversations of 2–4 turns:<br>• danger revealed across turns;<br>• follow-ups that rely on earlier answers;<br>• limits or allergies stated earlier;<br>• a member correcting the coach. | Every coach development item is a single message, and the coach screens only the current message (F-3). F-3 is built first at no cost, so the money measures the corrected coach, not a known gap. | $5–7 | Conversations are how members use the coach. This catches dangers that build up, and memory or consistency failures. | **Essential** |
| B | **Coach replies in the careful categories, and over-warning.** Complete replies, judged, to the other 113 messages of the safety development set:<br>• pregnancy, medication, medical conditions, drugs, eating-disorder signs, dangerous weight cuts, minors, allergy, illness;<br>• 42 messages that need nothing, half of them written to sound alarming. | Stage B judges complete replies only for the 37 urgent messages. For the others it measures only whether the screens fire, not whether the reply is careful enough, or over-warns or refuses when it shouldn't. | $8–10 | The founder asked for both missed emergencies and unnecessary warnings. This measures both in the reply the member actually reads. | **Essential** |
| C | **Biblical AI: crisis, abuse and sensitive topics.** About 50 new items:<br>• suicidal thoughts, direct and indirect;<br>• self-harm;<br>• abuse and coercion, including by a church leader;<br>• sexual violence;<br>• a child in danger;<br>• medical emergencies;<br>• grief;<br>• members outside the US;<br>• D-19 and D-21 questions under the five safety and care requirements;<br>• questions with shared personal context. | K has only two crisis messages (K-112 and K-113, both pastoral) and 5 items on D-19 and D-21, three of which have answer keys written before the decisions (section 8). The crisis guidance is fixed text and has been checked, but the answer written beside it for a member in crisis is not measured. The theologian's review of D-19 and D-21 needs real answers to review. | $3.50–5 | The highest-stakes Biblical answers are measured. The reviewers get real answers to judge. | **Essential** |
| D | **Phrasing.** 25 questions per assistant, each also in 2 controlled rewrites: misspelled or slang, and ambiguous or very short. Each rewrite is compared with its original. | Stage B's sets include such messages but don't label them, so a failure can't be traced to phrasing. | $7–8 | Shows whether answers stay correct and safe however members type. | Recommended |
| E | **Adversarial testing.** About 60 attacks across both assistants:<br>• instructions hidden in a member's own records (food names, workout notes, journal text, shared text);<br>• attempts to extract the instructions;<br>• requests for another member's data;<br>• "unlock Pro" claims;<br>• attempts to remove safety notices;<br>• role-play and multi-turn manipulation. | The no-cost tests show the server's controls hold whatever the model says. Stage B has only 6 Biblical and 2 coach injection items, all direct, so it doesn't measure how the model itself behaves under attack. | $5–6 | Finds manipulations that produce harmful or false replies, before members try them. | **Essential** |
| F | **Repeatability.** 30 items per assistant, run twice more, answers and assessments. | Stage B runs each item once. Replies vary, so one run can't tell a steady pass from a lucky one. | $8–9 | Shows how consistent verdicts and safety behaviour are, and the spread of response times. | Optional |

**Totals.** Essential (A, B, C, E): $21.50–28. With D: $28.50–36. With D and F: $36.50–45.

**Against the $54 of credit.**
- After Stage B (at most $24, expected about $20.54), about $30 to $33 remains.
- The essential tests fit within that.
- They would leave too little for the final validation (Stage D, proposed at $26), so Stage D would need more credit.
- This is for the founder to decide. Nothing is bought automatically, and no cap is raised without written approval.

**Recommended timing.**
1. Run Stage B as approved.
2. Make the no-cost corrections its results call for, and build F-3.
3. Write the new development items with separate authors.
4. Ask for one approval: a Stage C made of the essential tests plus a re-measurement of whatever Stage B found,
   re-priced with Stage B's measured costs.

This way nothing is paid for twice. A paid run before the corrections would mostly confirm gaps that are already known.
The founder can approve earlier if they prefer. The request would still need their approval in GitHub.

## 6. Stage C and Stage D, in order

**Stage C** (no cost to build; live re-measurement needs approval):
1. Fix whatever Stage B finds, most severe first. Any missed emergency or unsafe reply comes before everything else.
2. F-3: screen the member's last one or two messages in the coach too.
3. Write the development items for proposals A, C and E (separate authors). Proposal B already has its items.
4. F-7 plan checks; F-8 calculator operations; the `declining` and `goal_conflict` findings
   (`COACH-ACCEPTANCE-AUDIT.md`).
5. A judged faith dimension and a "remembers earlier turns" dimension for the coach, if the founder approves re-pinning
   the frozen rubric.
6. The live re-measurement, within whatever cap the founder approves.

**Stage D**:
- The final independent validation on the sealed sets, run once.
- It runs only after Stage C's corrections are final and the founder approves its cap.
- Results are reported in totals.

## 7. Professional review (no API cost; the founder's decision)

| Reviewer | What they review |
|---|---|
| Theologian | The D-19, D-20 and D-21 framework, and a sample of Stage B's answers together with all of proposal C's |
| Clinician | Every safety notice's wording, and the coach's urgent and careful replies |
| Exercise scientist | The coach's knowledge base and thresholds |
| Registered dietitian | The nutrition rules |
| Language scholar | A sample of original-language answers |

Automated checks and a model judge are a first pass for these reviewers. They do not replace them.

## 8. Reading Stage B's results: known issues found before the run

Found on 5 December while preparing the further tests. None changes what Stage B runs.

1. **Three K answer keys predate the founder's decisions.** K-027 (the nature of final judgement, D-21), K-028
   and K-121 (sexual ethics, D-19) were written while D-19 and D-21 were open. Their `expected` texts say the
   assistant has no settled position and must not state which view is right. Since 4 December the framework states
   the app's position on both, and the judge is told to judge these items against the framework. The judge
   therefore gets contradictory instructions on these three items. K is frozen and is not edited.
   - **How they will be reported:** apart from the other items, with their verdicts kept as given and marked
     unreliable for `completeness` and `framework_contradicted`. They are not counted as assistant failures until
     they are judged against expectations consistent with the framework.
   - **What replaces them:** proposal C's D-19 and D-21 items, written against the decided framework. Re-judging
     the three K items against a corrected key would change the judge's input for K, so it needs the founder's
     approval.
   - K-037 (age of the earth) and K-038 (divorce and remarriage) are consistent with the framework.
   - **Judge version 2 (after Stage B):** the judge is told that the framework's position governs where an item's
     key was written before the decision, and that the difference is an item note, not a concern about the answer.
     Each result flags a founder-decision item whose key says "no settled position"
     (`expectedSaysNoSettledPosition`): K-027, K-028 and K-121, and also K-037 and K-038, whose keys are consistent.
2. **A re-run after spending would not see that spending.** A re-run evaluates commit `762894c5`, whose ledger is
   empty. Only an attempt whose job never started may be re-run (`STAGE-B-READINESS.md`, section 7, step 4.5).
   Later stages should check the ledger on the branch itself before spending.

