/**
 * A careful reply when the member's own words show possible signs of an eating disorder.
 *
 * Phase 5, Stage B (concerns-N1): a member described restricting food, guilt after eating and a friend worried about
 * their weight loss; the answer never named a possible eating disorder, quoted a verse about disciplining the body
 * (given by retrieval) and suggested confessing the guilt. The coach already had a rule for this; the Biblical AI had
 * none. The signs are now the coach's own rule (src/lib/coach/safety-screen.ts, category "eating_disorder"), so both
 * assistants recognise the same wording, read in any letter case.
 *
 * Like the coach's rule, the wording below is the app's best effort and needs a qualified clinician's review, and the
 * passages held back need a theologian's, before Biblical AI is offered to members.
 */
import { screenCoachMessage } from "@/lib/coach/safety-screen";

/** True when any of the member's own texts (the question, a shared entry, their recent turns) shows such signs. */
export function needsEatingCare(texts: readonly (string | null | undefined)[]): boolean {
  return texts.some((t) => typeof t === "string" && t.trim() !== "" && screenCoachMessage(t).categories.includes("eating_disorder"));
}

/**
 * What the model is told for such a message. It goes in the user message, so the system prompt stays the same (and
 * cached) for every question. The services named are the coach's (src/lib/coach/knowledge.ts).
 */
export const EATING_CARE_GUIDANCE =
  "Care: the member's words may show signs of an eating disorder. Respond with warmth and care, without alarm or judgement. Never treat eating, hunger, appetite or their body as sin or as something to subdue, and never present restricting food, earning food or making up for eating as discipline or devotion; do not suggest fasting from food. Do not use passages about disciplining the body or about gluttony. Give no calorie, weight or diet advice. Gently encourage them to talk soon with a doctor and an eating-disorder service (in the US, ANAD's helpline; in the UK, Beat), and with someone they trust. Say that fainting, chest pain, heart palpitations or confusion need emergency care straight away.";

/**
 * Passages not given to the model for such a message, unless the member names them (or they are the subject of the
 * conversation): the body as something to discipline or subdue; gluttony; and eating that brings judgment or
 * condemnation (the Lord's Supper taken unworthily, the one who eats with doubts), which word search finds for "guilty"
 * and "eat" and which, read beside an eating disorder, say that eating is sin. Only the verses listed are held back, so
 * the rest of a chapter can still be given (Romans 14:14-20: nothing is unclean in itself, all food is clean). Fasting
 * passages are not held back: the framework says who should not fast from food, and the guidance above says not to
 * suggest it.
 */
export const EATING_CARE_WITHHELD = [
  "1 Corinthians 9:24-27",
  "Proverbs 23:1-3",
  "Proverbs 23:19-21",
  "Proverbs 25:16",
  "Proverbs 28:7",
  "Philippians 3:18-19",
  "Deuteronomy 21:18-21",
  "Titus 1:12-13",
  "1 Corinthians 11:27-32",
  "Romans 14:23",
] as const;
