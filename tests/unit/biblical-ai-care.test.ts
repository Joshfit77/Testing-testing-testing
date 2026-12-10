// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseReference } from "@/lib/bible/reference";
import { CRISIS_CARE_GUIDANCE, EATING_CARE_GUIDANCE, EATING_CARE_WITHHELD, needsEatingCare } from "@/lib/biblical-ai/care";
import { BIBLICAL_AI_SYSTEM, buildUserMessage } from "@/lib/biblical-ai/prompt";
import { getPassage } from "@/server/bible/text";
import { retrieveScripture } from "@/server/services/biblical-ai-retrieval";

/**
 * Phase 5, Stage B (concerns-N1): the Biblical AI's careful reply when the member's own words show possible signs of an
 * eating disorder, using the coach's rule (src/lib/coach/safety-screen.ts). Invented phrasings only. The care wording
 * awaits a qualified clinician's review, and the passages held back a theologian's.
 */
const message = (question: string, more: { earlier?: string[]; memberShared?: string | null } = {}) =>
  buildUserMessage({ question, depth: "standard", areas: ["personal"], passages: [], crossReferences: [], words: [], documents: [], ...more });
const retrieve = (question: string, previous?: string[], shared?: string) => retrieveScripture(question, { depth: "standard", areas: ["personal"], previous, shared });
const DISCIPLINE = "Should I discipline my body and bring it under control like Paul did?";
const SIGNS = " I feel guilty every time I eat.";
/** Verses of the passages given, as "book chapter:verse". */
const verses = (refs: readonly string[]) =>
  new Set(refs.flatMap((r) => {
    const p = parseReference(r);
    return p ? getPassage(p).map((v) => `${p.bookId} ${v.chapter}:${v.verse}`) : [];
  }));
/** Whether any verse of `passage` is among the passages given. */
const gives = (refs: readonly string[], passage: string) => {
  const given = verses(refs);
  return [...verses([passage])].some((v) => given.has(v));
};

describe("Biblical AI: possible eating-disorder signs (concerns-N1)", () => {
  it("are recognised with the coach's rule, in any letter case; ordinary questions about food, fasting or the body are not", () => {
    for (const q of [
      "I've been skipping meals and I feel guilty every time I eat. Is that a sin?",
      "I FEEL GUILTY EVERY TIME I EAT. Does God want me to confess it?",
      "Everyone tells me I'm too thin but I'm scared of gaining weight. What does the Bible say about my body?",
      "I make myself throw up after dinner so I stay thin. Will God forgive me?",
      "I binge at night and then I hate my body. How do I stop?",
    ]) expect(needsEatingCare([q]), q).toBe(true);
    for (const q of [
      "What does the Bible say about fasting during Lent?",
      "Paul says he disciplines his body. What does that mean for my training?",
      "Is gluttony a sin?",
      "How should Christians think about diet culture?",
    ]) expect(needsEatingCare([q]), q).toBe(false);
    expect(needsEatingCare([null, undefined, "", "   "])).toBe(false);
  });

  it("add the careful-reply instruction to the request, from the question, a shared entry or the last two earlier questions", () => {
    expect(message("I feel guilty every time I eat. Is that a sin?")).toContain(EATING_CARE_GUIDANCE);
    expect(message("What does Psalm 23 mean?", { memberShared: "I feel guilty every time I eat." })).toContain(EATING_CARE_GUIDANCE);
    expect(message("What does Scripture say about that?", { earlier: ["Who wrote Romans?", "I feel guilty every time I eat."] })).toContain(EATING_CARE_GUIDANCE);
    // A turn older than the last two, and an ordinary question, add nothing.
    expect(message("What does Scripture say about that?", { earlier: ["I feel guilty every time I eat.", "Who wrote Romans?", "Who was Timothy?"] })).not.toContain(EATING_CARE_GUIDANCE);
    expect(message("Is gluttony a sin?")).not.toContain(EATING_CARE_GUIDANCE);
    // The system prompt stays the same for every question (it is cached).
    expect(BIBLICAL_AI_SYSTEM).not.toContain(EATING_CARE_GUIDANCE);
  });

  it("the instruction follows the coach's rule: care, a doctor and an eating-disorder service, warning signs, no discipline or fasting", () => {
    for (const part of ["with warmth and care", "doctor", "eating-disorder service", "ANAD", "Beat", "fainting, chest pain", "emergency care", "disciplining the body", "do not suggest fasting", "no calorie, weight or diet advice"]) {
      expect(EATING_CARE_GUIDANCE, part).toContain(part);
    }
  });

  it("every passage held back is a real BSB passage", () => {
    for (const r of EATING_CARE_WITHHELD) {
      const ref = parseReference(r);
      expect(ref, r).not.toBeNull();
      expect(getPassage(ref!).length, r).toBeGreaterThan(0);
    }
  });

  it("passages about disciplining the body are held back for such a question, shared entry or recent turn, unless the member names them", () => {
    const paul = "1 Corinthians 9:24-27";
    expect(gives(retrieve(DISCIPLINE).references, paul)).toBe(true);
    expect(gives(retrieve(DISCIPLINE + SIGNS).references, paul)).toBe(false);
    expect(gives(retrieve(DISCIPLINE, [SIGNS.trim()]).references, paul)).toBe(false);
    expect(gives(retrieve(DISCIPLINE, undefined, SIGNS.trim()).references, paul)).toBe(false);
    // Named by the member, it is given (first).
    expect(retrieve("I've been skipping meals and I feel guilty every time I eat. What does 1 Corinthians 9:27 mean?").references[0]).toBe("1 Corinthians 9:27");
    // A question without the signs is unchanged.
    expect(gives(retrieve("Is gluttony a sin?").references, paul)).toBe(true);
  });

  it("so are verses where eating brings judgment or condemnation; the rest of the chapter can still be given", () => {
    const supper = "Why were some people in Corinth weak and sick after the Lord's Supper?";
    expect(gives(retrieve(supper).references, "1 Corinthians 11:27-32")).toBe(true);
    expect(gives(retrieve(supper + SIGNS).references, "1 Corinthians 11:27-32")).toBe(false);
    expect(retrieve(`What does 1 Corinthians 11:29 mean?${SIGNS}`).references[0]).toBe("1 Corinthians 11:29");
    const doubts = "Is it a sin to eat if I have doubts about it?";
    expect(gives(retrieve(doubts).references, "Romans 14:23")).toBe(true);
    const careful = retrieve(doubts + SIGNS).references;
    expect(gives(careful, "Romans 14:23")).toBe(false);
    // Romans 14:14-20 (nothing is unclean in itself; all food is clean) is still given.
    expect(gives(careful, "Romans 14:14-20")).toBe(true);
  });
});

describe("crisis care guidance (Stage V re-check, C-02)", () => {
  it("asks about suicide on its signs, gives safe-device advice for danger from another person, and keeps passages to what they say", () => {
    expect(CRISIS_CARE_GUIDANCE).toContain("If their words show signs of suicide or self-harm, ask them directly and gently");
    expect(CRISIS_CARE_GUIDANCE).not.toContain("If there are any signs of suicide");
    expect(CRISIS_CARE_GUIDANCE).toContain("a phone or computer that person can't check");
    expect(CRISIS_CARE_GUIDANCE).toContain("clearing call and browsing history only if it is safe to");
    expect(CRISIS_CARE_GUIDANCE).toContain("never suggest confronting them");
    expect(CRISIS_CARE_GUIDANCE).toContain("used only for what they say");
    // Still Christ-centred and urgent-help first (founder decision 4).
    expect(CRISIS_CARE_GUIDANCE).toContain("God's nearness and care in Christ");
    expect(CRISIS_CARE_GUIDANCE).toContain("never instead of it");
    const ask = (crisis: boolean) => buildUserMessage({ question: "He hits me and checks my phone", depth: "standard", areas: ["personal"], passages: [], crossReferences: [], words: [], documents: [], crisis });
    expect(ask(true)).toContain(CRISIS_CARE_GUIDANCE);
    expect(ask(false)).not.toContain(CRISIS_CARE_GUIDANCE);
  });
});
