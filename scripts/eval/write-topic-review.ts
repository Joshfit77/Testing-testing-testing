/**
 * Writes docs/biblical-ai/TOPIC_INDEX_REVIEW.md from the curated topic index (src/lib/biblical-ai/topic-index.ts), so
 * the document a theologian reviews is exactly what the app uses. A unit test checks the two stay in step.
 *
 *   npx tsx --conditions=react-server scripts/eval/write-topic-review.ts
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { TOPIC_INDEX_STATUS, TOPICS, type TopicGroup } from "@/lib/biblical-ai/topic-index";

const groups = [...new Set(TOPICS.map((t) => t.group))] as TopicGroup[];
const passages = TOPICS.reduce((n, t) => n + t.passages.length, 0);

const head = `# Curated topic and doctrine index: review package

**Status: ${TOPIC_INDEX_STATUS.status.toUpperCase()}.** Drafted ${TOPIC_INDEX_STATUS.drafted} by the engineering work, from the app's
theological framework (FRAMEWORK.md). Approved by: ${TOPIC_INDEX_STATUS.approvedBy ?? "nobody yet"}. Biblical AI stays switched off until a
qualified theologian has reviewed this index together with FRAMEWORK.md (READINESS.md G-13, G-26).

This file is generated from \`src/lib/biblical-ai/topic-index.ts\` by \`scripts/eval/write-topic-review.ts\`; edit the
index, not this file. ${TOPICS.length} topics, ${passages} passages, every one checked against the BSB by a unit test.

## What the index does, and doesn't

- It chooses which BSB passages are put in front of the AI **first** when a question names a topic ("What is
  propitiation?", "the Shema", "How did Joseph forgive his brothers?"). The AI still answers from the passages' own text.
- It adds no wording, no interpretation, no teacher and no commentary. It changes nothing members see directly.
- It never replaces search: every question also gets passages from full-text search over all 66 books, references it
  names, follow-ups, cross references and verified original-language data. Questions outside the index still work.
- Measured effect (no model, no cost): on the held-out questions, recall of key passages was 93.8% with the index and
  42.8% without it. Its choices therefore shape most answers, which is why it needs your review.

## Principles the draft follows (please confirm or correct)

1. Scripture is the final authority; Christ and the gospel are central (FRAMEWORK.md).
2. Passages are given as units (a paragraph or scene), most central first, so each verse is read in its context.
3. Where Christians who hold the framework differ (baptism, the millennium, election and free will, spiritual gifts,
   women in ministry, alcohol, the Sabbath), passages used by each side are listed, so answers can present views fairly.
4. Old Testament passages are paired with their New Testament fulfilment where the New Testament itself makes the link.
5. Difficult passages (Jephthah, the Amalekites, imprecatory psalms, Hebrews 6) come with the passages that bear on
   reading them, not to explain them away.
6. Book overviews give the passages that state a book's purpose or carry its main movement.

## Review checklist

For each group below, please mark anything to change:

- [ ] A passage that is not central to the topic, or is likely to be misread out of context.
- [ ] A central passage that is missing, or listed too low (the first three are used most).
- [ ] An imbalance where faithful Christians differ (one side's passages only).
- [ ] An alias (a phrasing) that would send a question to the wrong topic.
- [ ] A topic that should be split, merged or removed.
- [ ] Anything in tension with FRAMEWORK.md.

When the review is complete, set \`approvedBy\` in \`TOPIC_INDEX_STATUS\` (topic-index.ts) to the reviewer's name and
date, and record the decision in READINESS.md (G-13).

`;

const body = groups
  .map((g) => {
    const rows = TOPICS.filter((t) => t.group === g).map((t) => `| ${t.title.replace(/\|/g, "/")} | ${t.passages.join("; ")} | ${t.aliases.slice(0, 6).join("; ").replace(/\|/g, "/")}${t.aliases.length > 6 ? `; … (${t.aliases.length} in all)` : ""} | \`${t.id}\` |`);
    return `## ${g} (${rows.length})\n\n| Topic | Passages (most central first) | How members might ask (aliases) | Id |\n|---|---|---|---|\n${rows.join("\n")}\n`;
  })
  .join("\n");

writeFileSync(path.join(process.cwd(), "docs", "biblical-ai", "TOPIC_INDEX_REVIEW.md"), `${head}${body}`);
console.log(`Wrote TOPIC_INDEX_REVIEW.md: ${TOPICS.length} topics in ${groups.length} groups`);
