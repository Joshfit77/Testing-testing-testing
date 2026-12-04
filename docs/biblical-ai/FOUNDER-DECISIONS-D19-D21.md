# Biblical AI: the three founder decisions still open (D-19, D-20, D-21)

Phase 2, founder approval F. Written 2 December 2026.

> **Status, 4 December 2026: decided by the founder.**
> - D-20: option B, with 1900 as the cutoff.
> - D-19: the five safety and care requirements and the listed positions.
> - D-21: the listed positions.
>
> D-19 and D-21 are subject to a qualified theologian's review before any public release. What was decided, and where it is enforced, is in `PRODUCT_DECISIONS.md` and `FRAMEWORK.md`. This paper is kept unchanged below as the record of the questions.

This paper sets out each open decision so the founders, with a qualified theologian, can make it. **It decides
nothing and proposes no theological position.** Where it lists the forms an answer could take, that is to show what
has to be specified, not to recommend one.

## What Phase 2 did and did not touch

- Biblical AI is **off for members** and stays off. The `biblical_ai` flag is unchanged.
- Nothing in Biblical AI was changed in Phase 2: not the framework (`docs/biblical-ai/FRAMEWORK.md`), the
  instructions, the answer checks, the topic index, the database or the screens. (Checked: no file under
  `src/lib/biblical-ai`, `src/server/services/biblical-ai*`, `src/components/biblical-ai` or `docs/biblical-ai` differs
  from the Phase 1 checkpoint, apart from this paper and a pointer to it in the decision log.)
- It remains **one assistant** with its own voice: no teacher profiles, personas or modes (decision D-13).
- The private preview still shows Biblical AI with simulated answers, each labelled as simulated.

## What must be true before Biblical AI is switched on for members

None of these is done. None can be done by engineering alone.

| # | Requirement | Who | Status |
|---|---|---|---|
| 1 | D-19, D-20 and D-21 decided | Founders with a qualified theologian | Open (this paper) |
| 2 | A qualified theologian reviews `FRAMEWORK.md`, the topic index and a sample of live answers (readiness gate G-13, the condition on D-17) | A qualified theologian | Not done |
| 3 | A live evaluation on the approved wording | Engineering, **only with the founders' approval of the cost** | Not run on the final wording. No paid AI run is authorised at present |
| 4 | Privacy policy and Terms mention Biblical AI (D-12) | Founders with counsel | Not done |
| 5 | The production database migration is approved and applied (G-17) | Founders | Not done |

## D-19. Sexual ethics, marriage and gender

**The question.** When a member asks about sex, marriage, same-sex relationships, gender or related matters, what
does the assistant teach, and in what tone?

**What the app does today.** The framework lists "marriage, singleness and family" and "sexual ethics" among the
subjects of Christian living, and states no position on any of them. "The grounds for divorce and remarriage" and
"women's roles in church leadership" are listed among the matters on which faithful Christians differ. So on these
questions the assistant follows only its general rules (Scripture first, read in context, pastoral care), and
nothing fixes whether a given question is answered with one position or presented as disputed. Answers could vary
from one question to the next. An earlier review by a separate AI agent suggested wording; it was not adopted,
because this is a doctrinal decision.

**What has to be decided.**

1. For each area (sexual ethics, the definition of marriage, same-sex relationships, gender, and any other the
   founders name): is it answered with **one stated position**, **presented as a matter on which Christians differ**,
   or **not answered and referred** to the member's church leaders?
2. Where there is one stated position: its exact wording, with the passages it rests on.
3. The tone required: how the assistant speaks to someone personally affected, what it must never say, and when it
   points the member to a pastor or a counsellor.
4. Whether any of these questions needs a fixed safety response (as the app already has for self-harm and for
   medical questions).

**After the decision.** Engineering puts the approved wording into `FRAMEWORK.md` (one file, which every answer
follows), adds questions on these subjects to the evaluation set, and the live answers go to the theologian
(requirements 2 and 3 above).

## D-20. Who counts as a "modern" teacher

**The question.** The rules treat historical figures and modern teachers differently. Where is the line?

**What the app does today.**

- No teacher is named, quoted or credited with a view unless the member asks about that teacher (D-13).
- Historical church figures, councils and creeds may be described as history, and are never quoted (D-18).
- Views are never attributed to modern teachers. The check that enforces this works from a fixed list of names
  described in the code as "well-known modern (20th- and 21st-century) teachers" (`MODERN_TEACHERS` in
  `src/lib/biblical-ai/answer.ts`). The list includes people who died decades ago, such as C. S. Lewis, A. W. Tozer,
  Martyn Lloyd-Jones, G. K. Chesterton and Karl Barth.
- Charles Spurgeon (died 1892) and Dietrich Bonhoeffer (died 1945) are not on the list. Today they are treated as
  history because they are absent from a list, not because a rule says so.

**What has to be decided.**

1. The rule that separates "modern" from "historical". It could be whether the person is living, a year of death, a
   year of birth, or a named list that the founders keep. Each gives different results for the people in between.
2. Whether anything else should differ between the two groups beyond what D-13 and D-18 already say.

**After the decision.** Engineering applies the rule in the instructions and in the answer checks, replaces the fixed
list with it, and adds tests for the people on each side of the line.

## D-21. Creation and final judgement: where the boundaries are

**The question.** On creation and on final judgement, which statements are the app's own position, which views are
presented as legitimate alternatives, and which fall outside what the assistant will present as Christian teaching?

**What the app does today.**

- Creation: the framework says "God created all things good, from nothing, by His word; creation exists for His
  glory, and humanity is made in His image." It lists "the age of the earth and the days of creation" among the
  matters on which faithful Christians differ.
- Adam: the framework says "Through Adam all humanity fell into sin". A historical Adam is therefore assumed, but
  nowhere stated as a position or as a boundary.
- Final judgement: the framework says "those who reject Him face eternal separation from Him". It does not say what
  that means beyond those words, and it does not mention conditional immortality (annihilationism) or universalism.
- "The destiny of those who die in infancy or never hear the Gospel" is listed as disputed, and the assistant never
  pronounces on any person's eternal state.

**What has to be decided.**

1. Creation: which views on the age of the earth and on how God created are presented as legitimate, and whether
   any is the app's own.
2. Adam: whether a historical Adam is an affirmed position of the app, and how other views are described.
3. Final judgement: what the app affirms, and how conditional immortality and universalism are treated: as
   alternatives some Christians hold, or as outside the framework.

**After the decision.** As for D-19: the wording goes into `FRAMEWORK.md`, evaluation questions are added, and the
live answers are reviewed.

## What engineering will not do

- Write, choose or imply a position on any of these.
- Switch Biblical AI on for members.
- Run a paid evaluation without the founders' approval of its cost.
- Mark the theological review as done. It has not been done.
