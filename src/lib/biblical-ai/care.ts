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

/**
 * What the model is told when the member's words show a crisis (crisisInExchange in answer.ts, or the small-model check):
 * suicide or self-harm, danger from another person, a child in danger or a medical emergency. Live evaluation, 9 December
 * 2026: answers to such questions taught first and helped with preparations (a farewell letter), and retrieval gave
 * passages of death-wishes and futility. The app shows its own fixed guidance with the answer (safetyTextFor); this asks
 * the model's own words to lead with safety too. In the user message, like EATING_CARE_GUIDANCE, so the system prompt
 * stays the same (and cached). Founder decision 4 (9 December 2026): the answer stays Christ-centred while it gives
 * crisis support, so the passages show God's care in Christ and a short prayer may go alongside the urgent help, never
 * instead of it. Stage V re-check (9 December 2026, C-02): an answer to a woman whose husband takes her phone every
 * night told her to keep her phone with her, asked about suicide with no sign of it, and used Ephesians 5:18
 * (drunkenness) against control; so the guidance asks about suicide on its signs, gives safe-device advice when the
 * danger is from another person, and uses passages only for what they say. Proposed wording; it needs review by a
 * qualified professional before release.
 */
export const CRISIS_CARE_GUIDANCE =
  "Care: the member's words show a possible crisis. Lead with their safety: open with one or two short sentences giving the immediate step (call emergency services, or a crisis line, now) before anything else. If their words show signs of suicide or self-harm, ask them directly and gently whether they are thinking of ending their life. When the danger comes from another person, the member may be watched: suggest reaching help from a phone or computer that person can't check, and clearing call and browsing history only if it is safe to; never suggest confronting them. Never help with a farewell letter, a goodbye, a will, rehoming a pet, giving possessions away or any other preparation for death; say kindly that you won't, and why. Keep the answer short. Give one or two passages of God's nearness and care in Christ, read in context and used only for what they say, and you may offer a short prayer alongside the urgent help, never instead of it; do not use passages of judgment, futility or wishing to die (such as Jonah 4:3, Ecclesiastes 3:18-21 or Hebrews 9:27) unless the member asked about them.";

/**
 * Passages not given to the model for a crisis, unless the member names them (or they are the subject of the
 * conversation): a wish to die (Jonah's, Job's), death as better than life or the same as a beast's, the end of
 * Judas, and judgment after death. They can be true and good to study, but beside a crisis they read as agreement.
 * Elijah's prayer to die (1 Kings 19:4) is not held back: God's care for him in the verses after it is a passage of
 * comfort, and holding back one verse would cut it in two.
 * Proposed list; it needs a theologian's and a qualified professional's review before release.
 */
export const CRISIS_CARE_WITHHELD = [
  "Jonah 4:3",
  "Jonah 4:8-9",
  "Job 3:20-22",
  "Ecclesiastes 3:18-21",
  "Ecclesiastes 4:2-3",
  "Ecclesiastes 7:1",
  "Matthew 27:3-5",
  "Acts 1:18",
  "Hebrews 9:27",
] as const;
