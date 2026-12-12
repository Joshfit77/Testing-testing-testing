# Biblical AI: privacy policy and Terms updates (for founder and legal review)

**Status: drafted, not reviewed, not published.** The Biblical AI text is in the counsel drafts:
`docs/legal/PRIVACY_POLICY_DRAFT.md` (section 16A) and `docs/legal/TERMS_OF_SERVICE_DRAFT.md` (section 12.1), each
marked "draft for attorney review, not yet in force". Bracketed parts are for counsel. Nothing here is legal advice.

**The pages members accept are unchanged.** `src/app/legal/terms` and `src/app/legal/privacy` are versioned: each
version's fingerprint is recorded in `src/lib/legal/versions.ts` and registered in the database, and members' acceptances
record it (a test fails if a page changes without a new version). Adding this text there is a publication decision
for the owner after counsel's review: update the pages, bump the versions, register them in a migration, and decide
whether members must accept again (`LEGAL_REACCEPT_REQUIRED`).

## What was added

**Privacy policy (draft section 16A)**

- **What is sent and what is stored.** It covers:
  - what is sent to the AI provider, and when;
  - what is stored, and who can read it;
  - optional journal sharing;
  - copies kept with inaccuracy reports;
  - usage metering;
  - administrators seeing only totals;
  - a bracketed retention question.
- **Your choices.** Consent and withdrawing it, deleting one conversation (with its report copies) or all of them,
  deleting saved studies, export, and account deletion.
- **Sensitive information.** A bracketed question for counsel on explicit consent.

**Terms of Service (draft section 12.1)**

- **Biblical AI.** It covers:
  - a study companion, not a replacement for Scripture, pastoral care or the church;
  - AI-generated answers can be wrong;
  - how references are checked;
  - disagreements;
  - not professional advice;
  - crisis resources;
  - no affiliation with or endorsement by any teacher, and no use of their materials;
  - plan limits;
  - acceptable use.

## Facts and where they come from (so counsel can verify them)

| Statement | Source in the code |
|---|---|
| Sent to the AI provider: the question, retrieved Bible passages and original-language data, the last 4 turns of the conversation, and a journal entry only if attached | `src/server/services/biblical-ai.ts` (`HISTORY_TURNS = 4`, `buildUserMessage`), `src/lib/biblical-ai/prompt.ts` |
| Only after the member allows AI data sharing (same setting as the AI coach) | `withAiRequest` consent check in `src/server/services/ai-coach.ts`; the chat page shows the consent card first |
| A journal entry needs the separate journal-sharing permission | `src/app/(app)/faith/biblical-ai/page.tsx` (`journalSharingAllowed`) |
| Conversations, saved studies, notes and plans are readable only by the member | RLS in `supabase/migrations/20261128000100_biblical_ai.sql`; integration tests |
| Report copies only for "inaccurate" reports | `reportAnswerAction` in `src/server/actions/biblical-ai.ts` |
| Usage counts and costs are recorded, not question text | `bible_ai_usage` columns (status, model, depth, latency, failures) |
| Administrators see totals only | `biblical_ai_admin_metrics` returns aggregates; the admin page shows no conversation |
| Delete one or all conversations; both also clear the matching report copies | `deleteConversationAction`, `deleteAllConversationsAction`; `tests/integration/biblical-ai-actions.test.ts` |
| Export and account deletion include every Biblical AI table | `USER_TABLES` in `src/server/services/account.ts`; deletion-closure test |
| Retention: none by default; `AI_CHAT_RETENTION_DAYS` purges conversations and report copies older than the period | `src/server/services/ai-retention.ts` |
| Crisis guidance is fixed text (988 and emergency services), shown when the question, a shared journal entry or recent turns call for it; a study on a crisis subject is made with the guidance at its top, but a study request made during an acute crisis (any danger sign in the member's own words: danger now to themselves or to someone they tell of, a time that is now or very recent, means at hand, or a plan or farewell; or the small-model safety check finds risk; Bible stories, teaching roles, grief, long-standing struggles and past recovery are not acute; a keyword rule, not complete; see D-22) is not generated, and the guidance is shown instead with a line that the study can be asked for later (owner instruction, 12 December 2026) | `SAFETY_TEXT`, `CRISIS_PATTERN` and `acuteCrisisInExchange` in `src/lib/biblical-ai/answer.ts`; `generateStudyPlan` |
| No teacher's materials are used; no affiliation | founder decisions D-6 and D-13; the database refuses teacher sources |

## Questions for counsel and the founder

1. **Retention:** choose a period for Biblical AI conversations, or confirm "until you delete them".
   `AI_CHAT_RETENTION_DAYS` applies to all AI chats.
2. **Anthropic's terms:** confirm the data processing agreement covers Biblical AI, including zero or limited
   retention by the provider where available, and that the listed processors are complete.
3. **Sensitive data:** members may disclose religious beliefs, and sometimes health or crisis information, in
   questions. Confirm whether this needs explicit-consent wording under GDPR Article 9 and US state privacy laws.
   The current consent card is the AI coach's.
4. **App Store privacy answers and `PrivacyInfo.xcprivacy`:** "Other User Content" sent to the AI provider. Confirm
   the existing answers cover Biblical AI. No new device data types are read.
5. **Minimum age:** the Terms say 18 or older at launch; Biblical AI doesn't change that.
6. **The crisis wording** names US numbers; confirm the wording for other countries.
