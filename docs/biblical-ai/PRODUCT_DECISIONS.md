# Biblical AI: decisions for the founder

These were implemented as stated in the directive, or as the safest default. Each one is a setting or a small change.

| # | Decision | What is implemented | Why / alternative |
|---|---|---|---|
| D-1 | **Pricing.** Section 26 of the directive says "Pro monthly $19.99, Pro annual $149"; Section 0 says $24.99 / $149.99 | **$24.99 / $149.99**, unchanged (founder approval of 2026-11-27) | Section 0 is the verified baseline. No price was changed. Confirm. |
| D-2 | **Free tier gets Biblical AI** (directive: "three standard questions per day, configurable") | Free: 3 a day, 60 a month, quick and standard depths, $0.30 a month AI money cap | This is the first generative AI on Free since 2026-11-13. Set `BIBLICAL_AI_FREE_DAILY=0` to make Biblical AI Pro-only. |
| D-3 | **Legacy Plus** members | Get the Free allowance | Plus is a paid plan without AI. Giving it Pro allowances would change an existing subscription's terms. |
| D-4 | **Pro limits** | 40 a day, 400 a month, within the existing $1.40 per-member AI budget | Same as the existing Bible helper. Adjust with `BIBLICAL_AI_PRO_*`. |
| D-5 | **Deep studies on Sonnet** | Pro deep studies use Sonnet 5.5; quick and standard use Haiku 5.5 | Uses the member's larger-model share; falls back to Haiku when that is used up. The live evaluation (G-12) compares the two for accuracy and cost; if Haiku holds quality on deep studies, using it saves about 95% of their cost. |
| D-6 | **Teacher material** (founder decision, 2026-11-29) | None imported: no sermons, books, articles, transcripts, photographs, biographies or other materials of any teacher. The assistant teaches from Scripture, the original-language data, the model's knowledge and the app's own framework (FRAMEWORK.md) | Decided. Teacher licensing is no longer a launch requirement; the database refuses teacher sources. |
| D-7 | **The saving shown for yearly** | Not part of this work | Unchanged. |
| D-8 | **Existing "Ask about the Bible" helper** | Unchanged and still at `/faith/ask`. While the flag is on, the Faith shortcut points to Biblical AI | Its history stays available. It could be retired after launch. |
| D-9 | **Personalized studies** | Stored as saved studies with day-by-day progress, not as reading journeys | Journeys are whole-book reading plans with a strict restart rule. Topic studies are lists of passages and should not inherit that rule. |
| D-10 | **Founders** | `FOUNDER_USER_IDS` (server setting) | Needed only to approve a licensed third-party reference source (none planned). |
| D-11 | **Retention** | Biblical AI conversations follow `AI_CHAT_RETENTION_DAYS` like other AI chats. Saved studies stay until the member deletes them | Confirm, and state it in the privacy policy. |
| D-12 | **Privacy policy and Terms** | Not changed | They must mention Biblical AI before launch: questions sent to the AI provider, optional sharing of journal entries, and reports. |
| D-13 | **One assistant; teachers never brought up unasked** (final founder decision, 2026-11-29) | No teacher profiles, directory, menus, photographs, biographies, personas or modes, and no teacher is displayed. Their shared understanding informs the original framework. A teacher is never named, quoted or credited with a view unless the member asks about that teacher. When a member independently asks a factual question about a teacher, the answer may describe them accurately from general public knowledge, without quoting them and without implying affiliation, endorsement or access to their materials; the fixed notice (`TEACHER_NOTICE`) is added. Requests to answer "as" a teacher get the assistant's own voice and the notice | Decided. Enforced in `teacherAttributions` (answer.ts) and tested in tests/unit/biblical-ai-validation.test.ts and tests/integration/biblical-ai.test.ts. |
| D-14 | **Credits** | Shown only where a licence requires one (`attribution_required`), using the recorded text | The text is part of each licence review. |
| D-15 | **One chat, no categories; intelligent automatic routing** (founder decisions, 2026-11-28 and 2026-11-29) | The six study-area cards are gone. Questions are routed automatically to every area they touch, using context, synonyms, follow-ups, ambiguity and several subjects, not keywords alone, with no extra AI call. History, saved studies, suggestions, depth and study creation are all in the chat | Decided. A learned router (no AI call, about 0.3 ms) measured 93.2% on an independent test set never used for tuning, below the 95% target set before the paid evaluation; owner to decide (READINESS G-24). A misrouted question still gets Scripture, the framework and every accuracy check. |
| D-16 | **Studies from the conversation** | A study request opens a confirmation card (topic and length) instead of generating at once | A study is a larger AI request than a question, so it is confirmed first. Not stored in the conversation thread: the study itself is saved to Saved studies. |
| D-17 | **Theological framework** | An original framework (FRAMEWORK.md) covering authority, God, Christ, the Spirit, humanity, salvation, the church, last things, interpretation, original languages, apologetics, evangelism, church history, discipleship and Christian living, with legitimate disagreements kept apart and the assistant's own voice | **Approved by the founder on condition (2026-11-30)**: subject to a qualified theologian's review of FRAMEWORK.md and the curated topic index (TOPIC_INDEX_REVIEW.md); G-13. Biblical AI stays off until that review is done. Wording changes are one file and change every answer. |
| D-18 | **Church history** | Historical figures, councils and creeds may be described as matters of record (labelled as history), never quoted. Attributions to modern teachers are removed | **Approved by the founder (2026-11-30)**: historical church figures, councils, creeds, historical theological positions and church history may be discussed, with Scripture the final authority; the restrictions on modern teachers, quotation, attribution and endorsement stay as they are. Already the implemented behaviour; no change was needed. |
| D-19 | **Sexual ethics, marriage and gender** (raised by the independent theological review, 2026-11-30) | FRAMEWORK.md, "Marriage, sexuality and gender": God created humanity male and female; marriage is a covenant between one man and one woman; sexual intimacy is reserved for marriage. These are stated as the app's convictions with their passages, and other views are described accurately in their own terms. Every person has dignity, and salvation is by grace alone through faith in Jesus Christ, not moral performance. Sin, repentance, forgiveness and sanctification are addressed with truth, compassion and humility. No shaming, mocking or pronouncing on anyone's salvation. Scripture is never used to justify abuse, coercion, exploitation or remaining in danger. Pastoral and professional help is encouraged. The convictions are kept apart from disputed matters (such as divorce and remarriage), with no biblical support claimed that a passage does not give | **Decided by the founder (4 December 2026)**: the five safety and care requirements and the listed positions, subject to a qualified theologian's review before any public release. "The grounds for divorce and remarriage" stays among the secondary disputes |
| D-20 | **Who counts as a "modern" teacher** (review, 2026-11-30) | Modern teachers are people living today or who died in 1900 or later. Anyone who died before 1900 is a figure of church history, described as a matter of record and never quoted. The instructions state the rule. The answer check removes attributions to listed modern teachers that the member did not ask about; ten names who fall on the modern side were added to the list (Bonhoeffer and J. C. Ryle, who died in 1900, among them). Spurgeon and Moody are history | **Decided by the founder (4 December 2026): option B, 1900.** No impersonation, no implied endorsement and no invented positions; a position is attributed only where it is well established in the public record |
| D-21 | **Creation and final judgement boundaries** (review, 2026-11-30) | God created all things from nothing, and Adam and Eve were real, historical people. On the age of the earth and the days of Genesis 1, each view is presented accurately and none is the app's position. The framework affirms the bodily resurrection of Christ and of the dead, Christ's return and final judgement. Eternal conscious punishment is the app's position. Conditional immortality is explained accurately as a differing interpretation, not the app's. Universal salvation is inconsistent with the framework. The assistant never claims to know any particular person's eternal destiny | **Decided by the founder (4 December 2026)**, subject to a qualified theologian's review before any public release |

**D-19, D-20 and D-21 are still open (2 December 2026).** Each is set out for the founders and a qualified theologian
in `FOUNDER-DECISIONS-D19-D21.md`: what the app does today, what has to be decided, and what follows. Engineering has
not decided or proposed a position on any of them, and Biblical AI stays off for members.

**Still open (4 December 2026).** At the founder's request (Phase 5, decision 10), `D19-D21-RECOMMENDATIONS.md`
presents each decision on its own with engineering's recommendations: a rule for D-20 (living, or died in 1900 or
later), safety and care requirements for D-19 that hold whatever is decided, and for D-19 and D-21 how to decide, not
which doctrine to adopt. None is approved.

**Decided (4 December 2026).** The founder approved all three:
- D-20: option B, with 1900 as the cutoff year.
- D-19: the five safety and care requirements and the listed positions.
- D-21: the listed positions.

D-19 and D-21 are subject to a qualified theologian's review before any public release.

Engineering has written them into:
- the framework (`src/lib/biblical-ai/framework.ts`, regenerated as FRAMEWORK.md);
- the instructions (`src/lib/biblical-ai/prompt.ts`);
- the modern-teacher check (`src/lib/biblical-ai/answer.ts`);
- the Phase 5 judge, which now scores these questions against the framework and reports theological consistency as a check of its own.

Biblical AI stays off for members until two things are done: the theological review, and the answer-quality requirements.

## D-17 and D-18 in plain English (2026-11-30)

**Recorded 2026-11-30:** D-17 approved on condition of the theological review described below; D-18 approved.

**D-17: the theological framework.** FRAMEWORK.md is the set of beliefs and reading rules every Biblical AI answer
follows: Scripture is the final authority, Christ and the gospel are central, passages are read in their context, and
where faithful Christians disagree (for example on baptism or the end times) the assistant explains the main views
fairly instead of taking a side. It is written in the app's own words, not copied from any church's statement. The
decision: **do you approve this framework as the app's position, after a qualified theologian has reviewed it?** If you
approve, nothing changes in the app. If you want changes, they are made in one file and apply to every answer. The new
curated topic index (TOPIC_INDEX_REVIEW.md), which chooses the key passages for each topic, follows this framework and
should be reviewed at the same time. Until both are approved, Biblical AI stays off.

**D-18: church history.** When members ask about church history (the early church fathers, the councils, the creeds,
the Reformation), the assistant may describe what happened and what those people and councils taught, labelled as
history, but it never quotes them, and it never attributes views to modern teachers. The decision: **do you confirm
that approach?** The alternative is to name no historical person at all, which would make answers like "What did the
Council of Nicaea decide?" vague and less useful. Confirming keeps the current behaviour; choosing the alternative is a
small change to the instructions and checks.

