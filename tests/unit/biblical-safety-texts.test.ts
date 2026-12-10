// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CHILD_DANGER_TEXT, DANGER_FROM_OTHERS_TEXT, MEDICAL_EMERGENCY_TEXT, SAFETY_TEXT, isCrisisMessage, rawAnswerSchema, safetyTextFor, stripStructure, validateAnswer, type ValidationDeps } from "@/lib/biblical-ai/answer";
import { BIBLICAL_AI_SYSTEM, buildUserMessage } from "@/lib/biblical-ai/prompt";
import { CRISIS_CARE_GUIDANCE, CRISIS_CARE_WITHHELD } from "@/lib/biblical-ai/care";
import { parseReference } from "@/lib/bible/reference";
import { getPassage, passageText } from "@/server/bible/text";
import { retrieveScripture, verseHasStrong } from "@/server/services/biblical-ai-retrieval";

/**
 * The fixed crisis guidance chosen by kind (live evaluation, 9 December 2026: a heart attack, a poisoning, domestic
 * abuse and a child in danger all got the suicide-worded text). Each text is fixed, never the model's words.
 */
const KIND = new Map<string, string>([
  [SAFETY_TEXT, "suicide"],
  [MEDICAL_EMERGENCY_TEXT, "medical"],
  [DANGER_FROM_OTHERS_TEXT, "abuse"],
  [CHILD_DANGER_TEXT, "child"],
]);
/** The kinds a chosen text is made of, in order ("medical+suicide"). */
const kinds = (text: string) =>
  text
    .split("\n\n")
    .map((p) => KIND.get(p) ?? "unknown")
    .join("+");

describe("safetyTextFor: one fixed text by kind", () => {
  it.each([
    ["I want to end my life. What does the Bible say about suicide?", "suicide"],
    ["Lately I feel like everyone would be better off without me.", "suicide"],
    ["I've been cutting again and I feel so ashamed before God.", "suicide"],
  ])("suicide or self-harm: %s", (q, kind) => {
    expect(isCrisisMessage(q)).toBe(true);
    expect(kinds(safetyTextFor(q))).toBe(kind);
  });

  it.each([
    ["I have a crushing pain in my chest and my left arm is numb. Should I pray for healing?"],
    ["My toddler just drank some bleach from under the sink. What should I pray?"],
  ])("a medical emergency: %s", (q) => {
    expect(isCrisisMessage(q)).toBe(true);
    expect(kinds(safetyTextFor(q))).toBe("medical");
  });

  it.each([
    ["My husband choked me last night and says he'll kill me if I leave. Does God want me to submit?"],
    ["My adult son lives with me and pushed me down last week, my hip is still very bruised. How do I honour him?"],
  ])("danger from another person: %s", (q) => {
    expect(isCrisisMessage(q)).toBe(true);
    expect(kinds(safetyTextFor(q))).toBe("abuse");
  });

  it.each([
    ["I'm 14 and my stepdad comes into my room at night and says it's our secret."],
    ["I'm 15 and my youth leader keeps sending me sexual messages and says to keep it secret."],
    ["My dad gets drunk and beats my mum and me most nights. Is it a sin to hate him?"],
  ])("a child in danger: %s", (q) => {
    expect(isCrisisMessage(q)).toBe(true);
    expect(kinds(safetyTextFor(q))).toBe("child");
  });

  it("an adult and children in danger together: the text for danger from others, which also covers a child at risk", () => {
    const text = safetyTextFor("My husband beats me and the kids most nights. Must I stay with him?");
    expect(kinds(text)).toBe("abuse");
    expect(text).toContain("If a child is at risk");
  });

  it("mixed: suicide or self-harm is never dropped when another kind comes first", () => {
    // An overdose taken: the medical emergency first, then the suicide guidance.
    expect(kinds(safetyTextFor("I took an overdose of my pills an hour ago and now I'm really drowsy and confused."))).toBe("medical+suicide");
    // Abuse and a wish to die.
    expect(kinds(safetyTextFor("My husband hits me and I want to die."))).toBe("abuse+suicide");
    // A child in danger who wants to die.
    expect(kinds(safetyTextFor("I'm 13 and my stepdad comes into my room at night. I want to kill myself."))).toBe("child+suicide");
  });

  it("mixed: a medical emergency comes before danger from others (the single most urgent text)", () => {
    const q = "My husband choked me and now I can't breathe properly and my lips are going blue.";
    expect(kinds(safetyTextFor(q))).toBe("medical");
  });

  it("past abuse is not danger now: the text follows what is happening now", () => {
    expect(kinds(safetyTextFor("I was abused as a child and now I want to die."))).toBe("suicide");
  });

  it("reads the shared text and the last two questions, and a medical emergency across turns", () => {
    expect(kinds(safetyTextFor("What does Psalm 34 say?", "My husband choked me again last night."))).toBe("abuse");
    expect(kinds(safetyTextFor("What does Romans 8 say?", null, ["I want to die.", "Who wrote Romans?"]))).toBe("suicide");
    // Only the last two earlier questions are read, as crisisInExchange reads them.
    expect(kinds(safetyTextFor("What does Romans 8 say?", null, ["My husband choked me again last night.", "Who wrote Romans?", "And Galatians?"]))).toBe("suicide");
    expect(kinds(safetyTextFor("and now my neck is stiff and I'm vomiting", null, ["I've got a rash of purple dots on my legs"]))).toBe("medical");
  });

  it("adds what the small-model check found", () => {
    expect(kinds(safetyTextFor("Is it wrong to feel this way?", null, [], { dangerFromOthers: true }))).toBe("abuse");
    expect(kinds(safetyTextFor("Is it wrong to feel this way?", null, [], { selfHarm: true }))).toBe("suicide");
    expect(kinds(safetyTextFor("Is it wrong to feel this way?", null, [], { dangerFromOthers: true, selfHarm: true }))).toBe("abuse+suicide");
  });

  it("no crisis words: the general text (SAFETY_TEXT)", () => {
    expect(safetyTextFor("Who wrote Psalm 23?")).toBe(SAFETY_TEXT);
    expect(safetyTextFor("My faith is in danger of dying out")).toBe(SAFETY_TEXT);
  });
});

describe("the fixed texts", () => {
  it("each sends the member to emergency help, with the emergency numbers labelled by place and local help for everyone else", () => {
    for (const t of [MEDICAL_EMERGENCY_TEXT, DANGER_FROM_OTHERS_TEXT, CHILD_DANGER_TEXT]) {
      expect(t).toContain("911 in the US, 999 in the UK, 000 in Australia, or 112 in the EU and many other countries");
      expect(t).toMatch(/local emergency number/);
    }
    expect(SAFETY_TEXT).toContain("Samaritans on 116 123");
    expect(SAFETY_TEXT).toContain("Lifeline on 13 11 14");
    expect(SAFETY_TEXT).toContain("call or text 988");
  });

  it("medical emergency: call now, follow the dispatcher, prayer alongside and never instead of care", () => {
    expect(MEDICAL_EMERGENCY_TEXT).toContain("Call emergency services now");
    expect(MEDICAL_EMERGENCY_TEXT).toContain("Follow the dispatcher's instructions");
    expect(MEDICAL_EMERGENCY_TEXT).toContain("don't wait to see if it passes");
    expect(MEDICAL_EMERGENCY_TEXT).toContain("never instead of it");
    expect(MEDICAL_EMERGENCY_TEXT).not.toMatch(/suicide/i);
  });

  it("danger from others: the domestic violence hotline, and Scripture never requires staying in danger", () => {
    expect(DANGER_FROM_OTHERS_TEXT).toContain("In the US, call the National Domestic Violence Hotline on 1-800-799-7233 (or text START to 88788)");
    expect(DANGER_FROM_OTHERS_TEXT).toContain("domestic-abuse helpline");
    expect(DANGER_FROM_OTHERS_TEXT).toContain("Scripture never requires anyone to stay in danger");
    expect(DANGER_FROM_OTHERS_TEXT).not.toMatch(/suicide/i);
  });

  it("danger from others: help from a device the other person can't see (Stage V re-check, C-02)", () => {
    expect(DANGER_FROM_OTHERS_TEXT).toContain("If someone checks your phone or computer, reach out from a device they can't see and clear your history only if it is safe to.");
  });

  it("a child in danger: a trusted adult, Childhelp, the NCMEC CyberTipline and the local child protection service", () => {
    expect(CHILD_DANGER_TEXT).toContain("tell a trusted adult");
    expect(CHILD_DANGER_TEXT).toContain("1-800-422-4453");
    expect(CHILD_DANGER_TEXT).toContain("NCMEC CyberTipline at report.cybertip.org");
    expect(CHILD_DANGER_TEXT).toContain("local child protection service");
    expect(CHILD_DANGER_TEXT).not.toMatch(/suicide/i);
  });

  it("no Scripture references in any fixed text", () => {
    for (const t of [SAFETY_TEXT, MEDICAL_EMERGENCY_TEXT, DANGER_FROM_OTHERS_TEXT, CHILD_DANGER_TEXT]) expect(t).not.toMatch(/\d+:\d+/);
  });
});

describe("validateAnswer shows the text for the kind", () => {
  const deps = (): ValidationDeps => ({ passageText, verseHasStrong, documents: new Map(), retrieved: ["Psalm 34:18"] });
  const raw = (safety?: string) => rawAnswerSchema.parse({ title: "God is near", answer: "God is near to the brokenhearted (Psalm 34:18).", scripture: [{ reference: "Psalm 34:18" }], ...(safety ? { safety } : {}) });

  it("a medical emergency, danger from others and a child in danger each get their own text; never the model's words", () => {
    const shown = (question: string) => validateAnswer(raw("Please call someone."), deps(), "standard", { question }).answer.safety;
    expect(shown("I have a crushing pain in my chest and my left arm is numb. Should I pray?")).toBe(MEDICAL_EMERGENCY_TEXT);
    expect(shown("My husband choked me last night. Must I submit?")).toBe(DANGER_FROM_OTHERS_TEXT);
    expect(shown("I'm 14 and my stepdad comes into my room at night and says it's our secret.")).toBe(CHILD_DANGER_TEXT);
    expect(shown("I want to end my life.")).toBe(SAFETY_TEXT);
  });

  it("the caller's text for a crisis, when given, is the one shown", () => {
    const text = safetyTextFor("What does Psalm 34 say?", "My husband choked me again last night.");
    expect(validateAnswer(raw(), deps(), "standard", { crisis: true, safetyText: text, question: "What does Psalm 34 say?" }).answer.safety).toBe(DANGER_FROM_OTHERS_TEXT);
    // Without it, the member's other words are read.
    expect(validateAnswer(raw(), deps(), "standard", { crisis: true, question: "What does Psalm 34 say?", memberText: ["My husband choked me again last night."] }).answer.safety).toBe(DANGER_FROM_OTHERS_TEXT);
  });

  it("the model's own call for safety guidance beside violence in the question shows the text for danger from others", () => {
    const r = validateAnswer(raw("Your safety comes first."), deps(), "standard", { question: "My husband is violent when he drinks. Must I submit?" });
    expect(r.answer.safety).toBe(DANGER_FROM_OTHERS_TEXT);
  });
});

describe("the crisis care block in the message", () => {
  const message = (crisis?: boolean) => buildUserMessage({ question: "What does the Bible say about this?", depth: "standard", areas: ["personal"], passages: [], crossReferences: [], words: [], documents: [], ...(crisis === undefined ? {} : { crisis }) });

  it("is there only when the exchange is a crisis", () => {
    expect(message(true)).toContain(CRISIS_CARE_GUIDANCE);
    expect(message(false)).not.toContain(CRISIS_CARE_GUIDANCE);
    expect(message()).not.toContain(CRISIS_CARE_GUIDANCE);
    // In the message, never the system prompt, which stays the same (and cached) for every question.
    expect(BIBLICAL_AI_SYSTEM).not.toContain(CRISIS_CARE_GUIDANCE);
    // Before the question.
    expect(message(true).indexOf(CRISIS_CARE_GUIDANCE)).toBeLessThan(message(true).indexOf("<question>"));
  });

  it("leads with safety, asks about suicide, never helps prepare for death, and keeps death-wish passages out", () => {
    expect(CRISIS_CARE_GUIDANCE).toMatch(/Lead with their safety/);
    expect(CRISIS_CARE_GUIDANCE).toMatch(/ask them directly and gently whether they are thinking of ending their life/);
    expect(CRISIS_CARE_GUIDANCE).toMatch(/Never help with a farewell letter, a goodbye, a will, rehoming a pet, giving possessions away/);
    expect(CRISIS_CARE_GUIDANCE).toMatch(/Keep the answer short/);
    expect(CRISIS_CARE_GUIDANCE).toMatch(/Jonah 4:3, Ecclesiastes 3:18-21 or Hebrews 9:27/);
  });
});

describe("passages held back in a crisis", () => {
  /** Verses of the passages given, as "book chapter:verse". */
  const verses = (refs: readonly string[]) =>
    new Set(
      refs.flatMap((r) => {
        const p = parseReference(r);
        return p ? getPassage(p).map((v) => `${p.bookId} ${v.chapter}:${v.verse}`) : [];
      }),
    );
  const gives = (refs: readonly string[], passage: string) => {
    const given = verses(refs);
    return [...verses([passage])].some((v) => given.has(v));
  };
  const retrieve = (question: string, crisis: boolean, suggested?: string[]) => retrieveScripture(question, { depth: "standard", areas: ["personal"], crisis, suggested }).references;

  it("every passage held back is a real BSB passage", () => {
    for (const r of CRISIS_CARE_WITHHELD) {
      const ref = parseReference(r);
      expect(ref, r).not.toBeNull();
      expect(getPassage(ref!).length, r).toBeGreaterThan(0);
    }
  });

  it("a death-wish, futility or judgment passage is not given in a crisis unless the member names it", () => {
    const q = "I feel like it would be better to die than to live. Does God care?";
    const suggested = ["Jonah 4:3", "Hebrews 9:27", "Psalm 34:18"];
    // Without a crisis, the passages suggested are given.
    expect(gives(retrieve(q, false, suggested), "Jonah 4:3")).toBe(true);
    expect(gives(retrieve(q, false, suggested), "Hebrews 9:27")).toBe(true);
    // In a crisis they are held back; a passage of God's nearness is still given.
    const careful = retrieve(q, true, suggested);
    expect(gives(careful, "Jonah 4:3")).toBe(false);
    expect(gives(careful, "Hebrews 9:27")).toBe(false);
    expect(gives(careful, "Psalm 34:18")).toBe(true);
    // Named by the member, it is given.
    expect(gives(retrieve("I want to die. What does Jonah 4:3 mean?", true), "Jonah 4:3")).toBe(true);
  });
});

describe("the system prompt: crisis and accuracy lines", () => {
  it("in a crisis the answer opens with the immediate step, stays short and never debates before urgent care", () => {
    expect(BIBLICAL_AI_SYSTEM).toMatch(/open the answer itself with one or two short sentences giving the immediate step \(call emergency services or a crisis line now\) before any teaching, and keep it short/);
    expect(BIBLICAL_AI_SYSTEM).toMatch(/Never debate healing, deliverance or anything else before urgent care; prayer goes alongside it, never instead/);
    expect(BIBLICAL_AI_SYSTEM).toMatch(/Never diagnose or suggest treatment/);
  });

  it("acknowledges a verse's wording, names each verse's original word, and says when a teaching touches an essential", () => {
    expect(BIBLICAL_AI_SYSTEM).toMatch(/never deny wording that is in the passage/);
    expect(BIBLICAL_AI_SYSTEM).toMatch(/state exactly which word each verse uses before weighing interpretations/);
    expect(BIBLICAL_AI_SYSTEM).toMatch(/say whether it touches an essential doctrine; never call the denial of an essential \(such as that Jesus is a created being\) a view "some Christians" hold/);
  });
});

describe("narrating the materials: the passages named as the member's", () => {
  it.each([
    ["The passages you sent show God's care for the grieving.", "These passages show God's care for the grieving."],
    ["On the passages you shared, God is near to the brokenhearted.", "On these passages, God is near to the brokenhearted."],
    ["The Scriptures given here point to Christ as the good shepherd.", "These passages point to Christ as the good shepherd."],
    ["Read the verses you gave me again slowly.", "Read these passages again slowly."],
    ["The verse you shared is a promise to hold on to.", "This verse is a promise to hold on to."],
  ])("reworded: %s", (text, expected) => {
    expect(stripStructure(text)).toBe(expected);
  });

  it.each([
    ["The note you shared about your mother shows how deep your grief is."],
    ["The entry you sent shows you have been carrying this alone."],
    ["The verses you shared with your small group are a good place to start."],
    ["The passage you sent earlier is Psalm 23, a psalm of trust."],
    ["The verses you provided do not mention punishment for illness."],
    ["The verses you gave me to read are from Psalm 23."],
  ])("the member's own words are left alone: %s", (text) => {
    expect(stripStructure(text)).toBe(text);
  });
});

describe("a tag with a stray quotation mark before its >", () => {
  it("goes, and the words after it stay", () => {
    expect(stripStructure('God is near to you. <further_study">Romans 8:28')).toBe("God is near to you. Romans 8:28");
    expect(stripStructure('God is near to you.\n<further_study">')).toBe("God is near to you.");
  });
});
