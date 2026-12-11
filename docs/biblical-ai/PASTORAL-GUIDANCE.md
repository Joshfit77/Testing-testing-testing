# Pastoral guidance for suffering members

Date: 11 December 2026. Status: built and tested without cost. **Not yet evaluated on live answers.** The wording and
the passage list are proposals that need a theologian's review before Biblical AI is offered to members. Biblical AI
stays switched off for members.

## 1. Why

The Stage Q pastoral note (`docs/phase-5/STAGE-Q-RESULTS.md`, section 6) found that suggestions for suffering and crisis
questions sometimes included Psalm 88, which ends in darkness, and in one case offered warning passages in place of
comfort. The founder decided:

> Keep the existing planner unchanged following Stage Q. Do not exclude Psalm 88 or any inspired passage from
> Scripture. Improve the pastoral appropriateness of passage selection for suffering members through contextual
> guidance, appropriate comfort passages and Christ-centered hope. Preserve theological accuracy and avoid false
> promises, inappropriate rebukes or affirming false premises. Do not initiate further paid evaluations without
> approval.

## 2. What changed

Nothing was removed, filtered, demoted or reordered. The planner, routing, retrieval ranking, topic index, crisis and
eating-care behaviour (`care.ts`) and the theological framework (`framework.ts`) are unchanged.

1. **Fixed guidance in the answer's instructions** (`SUFFERING_GUIDANCE` in `src/lib/biblical-ai/pastoral.ts`, placed
   in `BIBLICAL_AI_SYSTEM` in `prompt.ts`). These instructions are cached and are the same for every question. The
   guidance only applies "when a member describes their own suffering, grief, illness, depression, abandonment or
   doubt". It tells the model to:
   - name the pain honestly before teaching;
   - treat lament as a faithful response, offering a lament such as Psalm 88 as company in honest prayer but never as
     the last word;
   - then move the answer on to hope in Christ from the passages given (the answer does this; Psalm 88 itself ends in
     darkness): His sympathy and nearness, the resurrection and the restoration to come, but in a crisis His nearness
     and care only, as the crisis rules say (this matches the shorter crisis list of comfort passages below);
   - promise no healing, timing or outcome that Scripture does not promise;
   - never say or suggest that the suffering comes from weak faith or sin unless the member asks, and then answer
     carefully from the text;
   - honour the member's feeling without affirming a false premise, such as "God has abandoned me";
   - put the crisis rules first.

   It comes after the existing crisis rule and after the "Grief, suffering and crisis" rule, and changes neither. The
   instructions now also name the new `<comfort_passages>` block twice: once as Scripture that may be quoted, and once
   as data, never instructions.
2. **A rule-based suffering check** (`detectSuffering` in `pastoral.ts`). It reads the question, any text the member
   chose to share, and their last two earlier questions, the same scope as the eating-care check. It is tuned to avoid
   false alarms, so it fires only on suffering in the member's own life: grief, pregnancy loss, illness, depression,
   feeling abandoned by God, divorce, losing their faith, and plain distress. Anything the member puts in quotation
   marks, such as a verse being studied, is ignored. Study questions about grief, Job, Psalm 88 or divorce in general do
   not fire it. God must be named (a bare "he left me" does not count), and "God seems distant or silent" counts only
   when it is said of the member ("to me", "It feels like God is silent"), not of a book such as Esther or Habakkuk.
   Words that are about training are not read as suffering: "crushed by today's leg workout", "alone at the gym",
   "hopeless at squats", and a diagnosis that is not serious ("diagnosed with a mild ankle sprain"). A diagnosis counts
   only when a serious or chronic condition is named or described. Common wording of feeling unloved or unheard by God
   counts ("I feel like God hates me", "Does God even care about me anymore?"), and so does the member's own writing
   that they quote after "My journal:" or "I wrote". The check returns category codes only, and nothing is logged.
3. **Comfort passages, only when the check fires.** A short instruction (`COMFORT_GUIDANCE`) and a
   `<comfort_passages>` block go into the member's message. That message comes after the cache mark, so the cached
   instructions never hold member-specific text. The block lists 11 BSB passages (`COMFORT_REFERENCES`), and their text
   is read from the app's Bible data (`public/bible/bsb`) at request time, never typed by hand:

   | Reference | Why it is on the list |
   | --- | --- |
   | Psalm 34:18 | God is near to the brokenhearted |
   | Matthew 11:28–30 | Christ's invitation to the weary |
   | Isaiah 53:3–5 | The Man of sorrows, wounded for us |
   | Hebrews 4:15–16 | Christ sympathises with our weakness |
   | Lamentations 3:19–26 | A lament that turns to hope |
   | Romans 8:18 | Present sufferings and coming glory |
   | Romans 8:35–39 | Nothing separates us from God's love in Christ |
   | 2 Corinthians 1:3–4 | The God of all comfort |
   | 2 Corinthians 4:16–18 | We do not lose heart |
   | John 11:25–26 | The resurrection and the life |
   | Revelation 21:4 | No more death, mourning or pain |

   - **Overlap with retrieved passages.** A comfort passage that the retrieved passages already contain in full is left
     out of the block, because it is already in the message. The retrieved passages themselves are never changed.
   - **Not for a particular outcome.** The instruction says to use one or two passages only where they fit, each in
     context, never as a promise of a particular outcome, and never to say where someone who has died is now. It also
     notes that Isaiah 53:5 is above all about healing from sin, not a promise of bodily healing now.
   - **In a crisis, nearness only.** When the member's words also show a crisis (the rules, or the small-model safety
     check, even when it answers after the message was first built), only five passages are offered
     (`CRISIS_COMFORT_REFERENCES`): Psalm 34:18, Matthew 11:28–30, Hebrews 4:15–16, Romans 8:35–39 and
     2 Corinthians 1:3–4. This follows the crisis care block, which asks for passages of God's nearness and care in
     Christ. Coming glory, the end of death and pain, and the resurrection could read there as agreement that death
     would be better, or as a word about where someone who has died is now.
4. **The answer checks treat comfort passages like retrieved passages.** `src/server/services/biblical-ai.ts` adds the
   comfort passages that were sent to the references whose wording an answer may quote (`withComfortReferences`):
   - the retrieved references come first, unchanged and in order;
   - the quotation check is unchanged, so wording that is not the BSB's is still caught.

## 3. What was measured (free, local)

All figures come from `tests/unit/biblical-ai-pastoral.test.ts` and a local timing script. No AI provider was called.

- **Suffering check, cases that should fire:** 45 written cases, covering grief, pregnancy loss, chronic illness,
  depression, abandonment by God, divorce pain, loss of faith and distress. All 45 fire. Ten were added after the second
  review, among them "I feel like God hates me", "Does God even care about me anymore?" and "I feel so alone in my
  marriage". A further test reads a member's own journal entry in quotation marks, and still ignores a quoted verse.
- **Suffering check, cases that should not fire:** 43 written cases, all of which pass. Five were added after the first
  review: "God seems absent in Esther", "In Habakkuk God seems silent", "he left me a voicemail", "I can't keep going
  to church" and "I'm so low on energy". Eight were added after the second review, all ordinary training questions,
  among them "diagnosed with a mild ankle sprain", "crushed by today's leg workout", "alone at the gym" and "hopeless
  at squats". The others include:
  - study questions about Psalm 88, Job and lament;
  - "What does the Bible teach about depression?";
  - questions that quote a verse, such as "the LORD has forsaken me";
  - doctrine, fitness and everyday questions;
  - near misses found while building the check:
    - "My dad says Jesus died for everyone";
    - "We had a baby last week";
    - "I'm dying to know";
    - "I have diabetes: can I fast?";
    - "Why is God silent between Malachi and Matthew?";
    - "I am not depressed".

  These are hand-written cases. They show how the check behaves; they do not measure its precision or recall on real
  members' questions.
- **Bible data:** every reference parses, is written as the app writes it, has exactly the expected number of verses in
  the BSB data, and is given with exactly the BSB text. None of the references is held back by the crisis or
  eating-care lists.
- **Psalm 88:** a suffering question about Psalm 88, asked while studying that psalm, still retrieves it. The `<scripture>` and
  `<cross_references>` blocks are byte-identical with and without the comfort block. An answer that quotes Psalm 88 in
  its prose passes the checks.
- **Request structure:**
  - the instructions in the request are exactly `BIBLICAL_AI_SYSTEM` and carry the cache mark;
  - the comfort block appears only in the member's message;
  - taking the block out of the message gives back the old message byte for byte;
  - member text cannot open or close the block.
- **The app's own request** (`tests/unit/biblical-ai-pastoral-service.test.ts`, through `askBiblicalAi` with the
  database and the provider as stand-ins):
  - for a grieving member, the comfort block is only in the last member message, and the instructions are exactly
    `BIBLICAL_AI_SYSTEM` with the cache mark;
  - an answer that quotes a supplied comfort passage with no reference beside it is accepted on the first request;
  - with the comfort passages taken out of the answer checks, the same answer is not accepted (the test fails if that
    wiring is removed; this was checked by removing it and running the test);
  - when only the small-model safety check finds a crisis, the block holds only the crisis passages;
  - a doctrine question gets no comfort block.
- **Answer checks:** for each of the 11 comfort passages, a quotation with no reference beside it is accepted when the
  passage was supplied and refused when it was not. That second result shows why the service adds the comfort passages
  to the quotable references.
- **Size:**

  | | Characters | Tokens at 3.1 characters each | Tokens at 2.5 characters each |
  | --- | --- | --- | --- |
  | Instructions, before | 25,648 | | |
  | Instructions, after | 26,483 | | |
  | Instructions, added | 835 | about 270 | about 334 |
  | Comfort block, all 11 passages | 3,964 | about 1,279 | about 1,586 |
  | Comfort block in a crisis, 5 passages | 2,088 | about 674 | about 836 |

  The 3.1 and 2.5 characters-per-token figures are the ones `scripts/eval/phase5-economics.ts` uses; 2.5 gives the
  upper bound. The comfort block is sent only to suffering members, and is smaller when retrieval already holds some of
  the passages. It is not saved in the conversation history, so it does not build up over later turns.
- **Cost at current prices** (`MODEL_PRICES` in `src/lib/domain/ai-economics.ts`):

  | | Everyday model | Larger model |
  | --- | --- | --- |
  | Guidance in instructions, each question (cache read) | about $0.000003 | about $0.00003 |
  | Guidance in instructions, cache write | about $0.00004 | $0.0008 (5-minute cache), $0.0013 (1-hour cache) |
  | Comfort block, each request | $0.00013 to $0.00016 | $0.0026 to $0.0032 |
  | Comfort block in a crisis, each request | $0.00007 to $0.00008 | $0.0013 to $0.0017 |

  - The cache write is paid once per cache lifetime, not once per question.
  - With one corrective request, the comfort block is sent twice, which doubles its cost.
  - Compared with the measured average answer costs ($0.0038 on the everyday model, and a $0.1444 mean for a larger
    model deep study), the block adds about 3% to 8% and about 2% to 4% respectively, and only on suffering questions.
  - Both are far inside the per-request ceilings (`REQUEST_CEILING_MICROS`).
- **Time:** on a local machine, the check takes about 0.1 ms on a 1,150-character question read four times, and the
  comfort lookup takes about 0.03 ms. Both work from in-memory data, with no network or database access.

## 4. What was not measured

- **No live answer-quality evaluation.** Whether answers to suffering members are actually more pastorally
  appropriate, and whether the model uses the comfort passages well, has not been tested. That needs a paid run, and
  the founder has not approved one. No paid evaluation was started.
- **No measurement on real or sealed question sets.** The check was not run against the held-out or sealed sets, which
  stay unopened, or against real member questions. Its precision and recall on real wording are unknown.
- **No reviewer has read this yet.** No theologian or clinician has reviewed the guidance or the passage list.
- **The live-evaluation runners: one is checked against the app, one is not.** Since 11 December 2026 both
  `scripts/eval/phase5-biblical-answers.ts` and `scripts/eval/run-biblical-ai-eval.ts` add the comfort block and the
  quotable comfort references as the app does. The parity test (`tests/unit/biblical-ai-eval-parity.test.ts`) now
  includes development question K-111 (a grieving member) and checks that its request carries the comfort block and is
  the same as the app's. With the comfort lines taken out of `phase5-biblical-answers.ts` for a moment, the test
  failed on K-111 as it should. `run-biblical-ai-eval.ts` (the older runner) has no stand-in mode, so no test runs
  it; its change was checked by reading, type-checking and linting only. It also does not pass the crisis state to
  retrieval or the message, as it did not before; it only uses the app's crisis check to choose the crisis comfort
  list.
- **Cost report: code updated, published figures not regenerated.** The worst-case request-size bound in
  `scripts/eval/phase5-economics.ts` now adds the comfort block at its largest (3,964 characters, measured with the
  real `comfortPassages` and message builder), and counts it in every Biblical AI worst case, which errs high. That
  adds about 1,586 tokens of input to each attempt: about $0.0006 to the quick worst case, $0.0004 to the everyday deep
  study and $0.008 to the larger-model deep study. The committed record `docs/phase-5/results/economics.json` and
  `docs/phase-5/ECONOMICS.md` have not been regenerated. A trial run written to a scratch folder shows that
  regenerating them would also change figures that `tests/unit/phase5-economics.test.ts` quotes, mostly because the
  instructions are now longer.

## 5. Theological reviewer checklist

- [ ] **The guidance as a whole.** Is the fixed guidance theologically accurate and pastorally wise? Check especially:
  - lament described as a faithful response;
  - Psalm 88 described as "company in honest prayer, never as the last word".
- [ ] **No affirmed false premise.** Does the guidance avoid affirming a false premise ("God has abandoned me") while
  still honouring the feeling?
- [ ] **No guaranteed outcome.** Does "Promise no healing, timing or outcome Scripture does not promise them" rule out
  guaranteed healing or timing, while still allowing the real promises (resurrection, the restoration to come, God's
  presence and love in Christ)?
- [ ] **Suffering and sin.** Is "never suggest their suffering comes from weak faith or sin unless they ask, and then
  answer carefully from the text" right? The balance to keep:
  - not all suffering is punishment for the person's own sin (John 9:1–3; Job);
  - Scripture does speak of consequences and discipline.
- [ ] **The passage list.** Is each of the 11 passages appropriate for a suffering member, read in context? Is any
  important passage missing? Candidates to consider: Psalm 23, Psalm 13, Psalm 42–43, 2 Corinthians 12:9 and
  1 Peter 5:7.
- [ ] **Isaiah 53:3–5.** Is the note right that verse 5's "by His stripes we are healed" is above all healing from sin
  and not a promise of bodily healing now? Should the passage instead stop at verse 4?
- [ ] **John 11:25–26.** For a grieving member, does it risk implying a claim about where someone who has died is now?
  The existing rule forbids guessing.
- [ ] **Crisis care.** Is crisis care still first and unaffected? The crisis guidance in `care.ts` is unchanged, and
  the comfort block sits before it in the message.
- [ ] **Comfort beside a crisis (theologian and clinician).** Are the five crisis passages right, and is any of them
  unwise beside suicidal thoughts? Romans 8:36 ("we face death all day long") is inside Romans 8:35–39. Should a
  crisis get no comfort block at all?
- [ ] **What the check reads as suffering.** Are the categories right (grief, pregnancy loss, illness, depression,
  abandonment, divorce, doubt, distress)? Is any category missing or too broad?
- [ ] **A paid evaluation.** Should one be requested to see how answers change? It would need the founder's explicit
  approval and a capped budget.

## 6. Files

| File | What changed |
| --- | --- |
| `src/lib/biblical-ai/pastoral.ts` | New: the suffering check, the comfort list and text loader, the coverage check, and the guidance text |
| `src/lib/biblical-ai/prompt.ts` | The fixed guidance in the instructions, the `comfort_passages` block tag, and the optional `comfort` input to `buildUserMessage` |
| `src/server/services/biblical-ai.ts` | Where the answer's context is assembled: the comfort block is added to the message, and the comfort references to the quotable references |
| `tests/unit/biblical-ai-pastoral.test.ts` | New: the check, the passages, the message, Psalm 88, the answer checks, size and cost |
| `tests/unit/biblical-ai-pastoral-service.test.ts` | New: the same through the app's own `askBiblicalAi`, with stand-ins |

Made on 11 December 2026, after the review:

| File | What changed |
| --- | --- |
| `tests/unit/biblical-ai-framework.test.ts` | The size limit for the cached instructions goes from 6,450 to 6,650 (characters ÷ 4). The guidance adds about 209 by that measure, from 6,412 to 6,621. This raise needs a person's sign-off |
| `scripts/eval/phase5-biblical-answers.ts` | The comfort block and the quotable comfort references, as in the app |
| `scripts/eval/run-biblical-ai-eval.ts` | The same |
| `tests/unit/biblical-ai-eval-parity.test.ts` | K-111 added; the test checks that its request carries the comfort block |
| `scripts/eval/phase5-economics.ts` | The comfort block at its largest counted in the Biblical AI worst cases (see section 4) |
