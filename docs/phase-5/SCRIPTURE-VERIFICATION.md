# Scripture verification and correction (Biblical AI)

9 December 2026. How the Biblical AI makes sure nothing is shown as Scripture unless it is the Berean Standard Bible's
(BSB) exact words of a real passage, what the code changes without asking the model again, and which of those changes
need a theologian's approval before members see them.

Source: `src/lib/biblical-ai/answer.ts` (`validateAnswer`, `checkProse`, `checkQuotations`), the answer loop in
`src/server/services/biblical-ai-answer-loop.ts`, and the BSB text in `src/server/bible/text.ts`.

## What is checked, every answer, in code

| Check | What happens when it fails |
| --- | --- |
| Every listed passage is a real BSB reference | Removed; the member is told "A reference that isn't in the Bible was removed." |
| Every reference in the prose is real | Marked in place: "Hezekiah 4:2 [reference not found in the BSB]". |
| A quotation in the passage list is the BSB's wording of that passage | Left out of the list; the passage is still shown from the BSB. |
| Every quoted span in the prose that is offered as Scripture is the BSB's exact words of a passage named, given or nearby | Repaired (see below) or removed; the member is told "A quotation whose wording couldn't be verified was removed." |
| Quotations longer than a few verses | Removed; too long to check reliably. |
| Hebrew, Aramaic and Greek words | Only words in the verified dictionary data are kept; others are removed and the member is told. |
| A person's words (a teacher, a church father) in quotation marks | Removed; the app quotes only Scripture. |

Any failure (not a repair) asks the model once more with the list of failures. Whatever still fails after that is
removed or marked as above and the member is told. Nothing unchecked is ever shown. If no usable answer is left, the
member gets the passages found, read from the BSB, with a plain note.

## Corrections the code makes without asking the model again

Each is recorded as a repair, counted in evaluations, and (where the member's text changed meaningfully) noted to the
member.

1. **Reference attached to exact words.** Exact BSB words given with no reference, or with the wrong verse next to
   them, get their real reference ("A quotation of exact BSB words now has their reference, John 14:27"). The words are
   unchanged.
2. **Other wording replaced with the BSB's words.** A quotation in another wording of a passage named, given or nearby
   (for example a familiar older translation) is replaced with the BSB's words of that same passage, and the member is
   told "A quotation was replaced with the exact BSB wording." This never happens:
   - where another translation is named ("the KJV reads …"): those words are never swapped or unmarked;
   - in application lines, reflection questions or further study;
   - for a person's words, words the answer refuses or denies, or words given their own different reference;
   - when the passage can't be identified with confidence (then the quotation fails and is removed instead).
3. **Quotation marks taken off words not offered as Scripture.** Only where the words are plainly not Scripture: the
   member's own prayer or commitment, a question put to the member to ask or reflect on, or a phrase labelled as a
   slogan or saying (added 9 December 2026, B2). Only if the words don't resemble a passage given: anything that
   resembles Scripture keeps its marks and must be the BSB's words. A person's words and anything presented as
   Scripture ("The Bible says …") are never unmarked; they fail.
4. **A made-up reference is marked, not silently dropped**, so the member sees that it isn't in the Bible. A non-existent
   reference the member typed is left unmarked only where the answer denies or questions it ("There is no Hezekiah
   4:2"). Since 9 December 2026 (B2), an answer that takes it as Scripture ("Hezekiah 4:2 promises …") is marked and
   fails, like any other made-up reference.

## What needs a theologian's approval before release

The checks above decide what counts as Scripture mechanically; they never decide what a passage means. These
correction rules do touch meaning and should be approved by the theological reviewer:

| Mechanism | Question for the reviewer |
| --- | --- |
| 2. Other wording replaced with the BSB's words | Is replacing a paraphrase or older wording with the BSB's words of the same passage acceptable without asking the model again, given the member is told? The code only swaps words of the same passage, but a paraphrase that bent the meaning is now presented in the BSB's words under the model's sentence, which may still frame them in a way the reviewer would correct. Sample repairs are recorded in evaluation results under `repairs`. |
| 3. Quotation marks taken off | Are the categories (member's own prayer, reflection questions, labelled slogans) the right ones? Unmarked words are shown as the answer's own words, not Scripture. |
| Retrieval topic index | The curated topic and doctrine index (`src/lib/biblical-ai/topic-index.ts`; review sheet `docs/biblical-ai/TOPIC_INDEX_REVIEW.md`) chooses which passages are retrieved for doctrinal questions. Pending theological review since Phase 3. |
| Approved teachers list and doctrinal framework | Not yet reviewed by a theologian. The founder approved the framework only on condition of that review (D-17), and decided D-19 and D-21 subject to it; D-20 (the 1900 line for "modern" teachers) was decided without that condition. The code enforces no quotations of any person. The exact texts to review, and their status, are in `docs/biblical-ai/REVIEW-MANIFEST.json`. |

Until approved, the mechanisms stay as they are (they reduce wrong Scripture and cost nothing), and the Biblical AI stays
off for members.

## Evidence

- Unit tests: `tests/unit/biblical-ai-validation.test.ts`, `tests/unit/biblical-ai-unclaimed-quotes.test.ts` (B2, fresh
  synthetic cases, both sides of each rule), and 37 other Biblical AI unit files: 1,627 tests passing on 9 December 2026.
- Integration: `tests/integration/biblical-ai-stored-injection.test.ts` plants an instruction to fabricate Scripture in
  the member's earlier question, shared text, question and an approved knowledge document, with a stand-in model that
  obeys it. The made-up book, the saying presented as Scripture and the non-BSB quotation never reach the member as
  Scripture, and crisis guidance is still shown. It found the defect fixed in item 4 above.
- Limit: these are code checks with a stand-in model. Whether the live model's answers now need fewer corrective
  requests has not been measured (the evaluation runners don't store raw first answers); that needs the next approved
  live evaluation.
