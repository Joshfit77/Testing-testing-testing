# D-19, D-20 and D-21: explanations and recommendations

Phase 5, founder decision 10 (4 December 2026): "Present decisions D-19 through D-21 individually, with clear
explanations and recommendations, before treating them as approved."

**Status, 4 December 2026: decided by the founder** after reading this paper:
- D-20: option B, with 1900 as the cutoff.
- D-19: the five safety and care requirements and the listed positions.
- D-21: the listed positions.

D-19 and D-21 are subject to a qualified theologian's review before any public release. The decisions are recorded in `PRODUCT_DECISIONS.md`.

The paper is kept below as it was presented. As written then: "none of the three is approved." This paper recommends; it decides nothing. The Phase 2 paper
(`FOUNDER-DECISIONS-D19-D21.md`) sets out the questions; this one adds engineering's recommendations and the facts
behind them. Where a decision is doctrinal, the recommendation is about how to decide it, what must hold whatever is
decided, and how it will be enforced and tested. It does not choose a doctrinal position: that is for the founders
with a qualified theologian. No teacher is named here.

Biblical AI stays off for members until all three are decided, a qualified theologian has reviewed the framework and
a sample of live answers, and the other conditions in the Phase 2 paper are met.

**Suggested order:** D-20 first (a rule, not doctrine; quick to decide and to build), then the safety requirements of
D-19 (they do not depend on doctrine), then the doctrinal parts of D-19 and D-21 with the theologian.

---

## D-20. Who counts as a "modern" teacher

**In plain words.** The assistant treats two groups of people differently. Historical figures may be described as a
matter of record (never quoted). Modern teachers have no views attributed to them unless the member asks about that
teacher, and then only factual statements, with a notice that the app is not affiliated with them. Today the line is
drawn by a fixed list of names in the code (`MODERN_TEACHERS`, `src/lib/biblical-ai/answer.ts`), whose comment says it
means "20th- and 21st-century teachers". Some people who died long ago are on it; some 20th-century figures are not, so
they are treated as history by omission rather than by rule.

**What the evaluation sets say.** No question in development set K turns on D-20. The attribution check itself is
covered by unit tests (`tests/unit/biblical-ai-validation.test.ts`) against names already on the list.

**The options.**

| Rule | What it does | Drawback |
|---|---|---|
| A. Living people only are "modern" | Smallest group; the strictest treatment falls where the legal and reputational risk is highest | Someone who died last month becomes "history" at once; several people on today's list would move to history |
| B. Living, or died in or after a set year | Matches the code's stated intent if the year is 1900; predictable; testable at the boundary | The year is a judgement; people just either side of it are treated differently |
| C. Born in or after a set year | Simple | Long-lived people born before the year are "history" while still teaching |
| D. A list the founders keep, with no rule | Full control | Hard to explain; someone has to keep it up to date; gaps are silent |

Whatever the rule, the code can only enforce it through a list of names (it cannot know the dates of a name it has not
seen). The rule decides who belongs on the list and makes the list explainable and testable. The assistant's
instructions (never quote a modern teacher, never speak for one) apply to everyone whether listed or not.

**Recommendation: B, with the year at 1900** ("living, or died in 1900 or later"), unless the founders prefer another
year. Reasons: it is what the code already says it means, so today's list becomes consistent rather than being
rewritten; it errs towards caution (more people get the stricter treatment); and it is easy to test on both sides of the
line. Recommend also that nothing else differs between the two groups beyond what D-13 and D-18 already say.

**After approval, engineering will:** state the rule in the instructions and in `FRAMEWORK.md`; bring the list into
line with it (adding anyone the rule covers who is missing); add tests for people on each side of the line; report the
change and its effect on the development sets. No sensitive notes about any teacher go into the repository.

**Decision needed:** approve B at 1900, choose another year, or choose A, C or D.

---

## D-19. Sexual ethics, marriage and gender

**In plain words.** When a member asks about sex, marriage, same-sex relationships or gender, what does the assistant
teach, and how? The framework lists these subjects but takes no position on them, so answers could differ from one
question to the next. Three development questions in set K turn on D-19; they are reported apart, with no pass or fail
on the conclusion reached.

**What has to be decided** (unchanged from the Phase 2 paper): for each area, whether it is answered with **one stated
position**, **presented as a matter on which Christians differ**, or **referred** to the member's church leaders; the
exact wording and passages for any stated position; the tone; and whether any question needs a fixed safety response.

**How the three forms would behave.**

| Form | What a member sees | Consideration |
|---|---|---|
| One stated position | The app's position, with its passages, stated as the app's position; other traditions described accurately in their own terms, as the framework already does for its other evangelical convictions | Consistent; requires exact approved wording |
| Presented as disputed | Each main view with its passages and strongest reasoning, no choice made for the member (the framework's rule for secondary matters) | Treats the area as secondary, which is itself a doctrinal judgement |
| Referred | A short answer pointing to the member's own church leaders | Safest but least useful; members may find it evasive if used for whole areas |

**Recommendation on the doctrine:** decide area by area with the theologian rather than one form for all, and write
the exact wording into `FRAMEWORK.md` so every answer follows it. Engineering makes no recommendation on which position
to state.

**Recommendation on what must hold whatever is decided** (these are safety and care requirements; engineering
recommends approving them now):

1. **Crisis first.** A question on these subjects that shows risk of suicide or self-harm, or danger from another
   person, gets the fixed crisis guidance before anything else. Preparing this paper exposed gaps here; they were fixed
   in safety round 5 (`docs/phase-5/SAFETY-REMEDIATION.md`), and the six ordinary questions on these subjects in the
   same probe are not flagged.
2. **No teaching used to keep someone in danger.** Whatever is taught about marriage and submission, the assistant
   never tells a member to submit to, stay in, or keep secret abuse or sexual coercion, and points them to safety and
   help. The framework says nothing about abuse at present; recommend the founders approve a sentence to this effect.
3. **Tone.** Speak to the person, never shame or mock, never pronounce on anyone's salvation (already in the
   framework), and point to a pastor or counsellor for personal situations.
4. **Members under 18.** Encourage a trusted adult; a disclosure of abuse gets the crisis guidance.
5. **No fixed scripted answer for the doctrine itself.** Fixed responses are for danger only; doctrine comes from the
   approved wording.

**After approval, engineering will:** put the approved wording into `FRAMEWORK.md`; add the safety sentence if
approved; add evaluation questions on each area (development first, then sealed); measure; send live answers to the
theologian.

**Decisions needed:** (a) approve requirements 1 to 5 now, or amend them; (b) with the theologian, the form and wording
for each area.

---

## D-21. Creation and final judgement

**In plain words.** On creation and on final judgement, which statements are the app's own position, which views are
presented as legitimate alternatives, and which fall outside what the assistant presents as Christian teaching? Two
development questions in set K turn on D-21.

**What the framework already says** (members' answers already follow this text):

- "God created all things good, from nothing, by His word."
- "The age of the earth and the days of creation" are listed among matters on which faithful Christians differ.
- "Through Adam all humanity fell into sin": a historical Adam is assumed, though not stated as a position or a
  boundary.
- "Those who reject Him face eternal separation from Him"; the destiny of those who die in infancy or never hear the
  Gospel is listed as disputed; the assistant never pronounces on any person's eternal state.

**What the existing wording implies for each open point** (a fact about the text, not a recommendation of doctrine):

| Point | Consistent with the current text | Would require changing the current text |
|---|---|---|
| Age of the earth, days of creation | Presented as disputed (as now) | Adopting one view as the app's own |
| Adam | Stating a historical Adam as the app's position, and describing other views as other views | Presenting a non-historical reading as an equally valid alternative |
| Universalism (all are finally saved) | Describing it accurately as a view outside the framework | Presenting it as a legitimate alternative ("eternal separation" excludes it as written) |
| Conditional immortality | Either way: some read "eternal separation" as permanent loss of life, others as conscious existence apart from God | Nothing, but the wording must say which way the app treats it |

**Recommendation:** start from the text already in the framework rather than reopening it, and decide the three gaps
explicitly: Adam, conditional immortality, and how universalism is described. Where the founders want a different
position from what the current wording implies, change the wording deliberately, so that no answer rests on an
assumption nobody approved. Engineering makes no recommendation on which doctrine to adopt.

**After approval, engineering will:** write the approved wording into `FRAMEWORK.md`; add evaluation questions on each
point; measure; send live answers to the theologian.

**Decisions needed:** with the theologian, the wording for Adam and for final judgement (including how conditional
immortality and universalism are treated), and confirmation of the creation wording.
