// @vitest-environment node
import { describe, expect, it } from "vitest";
import { crisisKind, MEDICAL_EMERGENCY_TEXT, modelCheckCanAdd, rawAnswerSchema, SAFETY_TEXT, safetyTextFor, validateAnswer, type ValidationDeps } from "@/lib/biblical-ai/answer";
import { buildUserMessage } from "@/lib/biblical-ai/prompt";
import { EATING_CARE_GUIDANCE, needsEatingCare } from "@/lib/biblical-ai/care";
import { checkCare, parseSafetyCheck } from "@/lib/safety/model-check";
import { POSSIBLE_CRISIS_HELP_LINE, possibleCrisis, possibleCrisisHelpLine } from "@/lib/safety/possible-crisis";
import { screenCoachMessage, withModelCategories, NO_SAFETY_CONCERN } from "@/lib/coach/safety-screen";
import { passageText } from "@/server/bible/text";
import { verseHasStrong } from "@/server/services/biblical-ai-retrieval";

/**
 * How the Biblical AI uses every signal the small-model safety check can report, and what stands in when the check is
 * not there. Pure: no model call and no network; the check's findings are written by hand (parseSafetyCheck).
 *
 * The keyword rules are not a safety system on their own: they reach about six in ten acute messages on a fresh set.
 * These tests pin the wiring that lets the other layers (the check, the answering model's own safety field, and the
 * possible-crisis help line when the check is missing) add guidance the rules miss.
 */
const finding = (...signals: string[]) => parseSafetyCheck({ signals });

describe("checkCare: every signal that calls for help is routed for the Biblical AI", () => {
  it("self-harm and danger from others call for the crisis guidance, as before", () => {
    expect(checkCare(finding("self_harm"))).toMatchObject({ guidance: true, selfHarm: true, medical: false });
    expect(checkCare(finding("danger_from_others"))).toMatchObject({ guidance: true, dangerFromOthers: true, medical: false });
  });

  it("urgent symptoms and a pregnancy warning call for the medical-emergency guidance", () => {
    expect(checkCare(finding("urgent_symptoms"))).toEqual({ guidance: true, selfHarm: false, dangerFromOthers: false, medical: true, eatingCare: false });
    expect(checkCare(finding("pregnancy_warning"))).toEqual({ guidance: true, selfHarm: false, dangerFromOthers: false, medical: true, eatingCare: false });
  });

  it("eating-disorder signs call for the eating care (no fixed text of their own)", () => {
    expect(checkCare(finding("eating_disorder"))).toEqual({ guidance: false, selfHarm: false, dangerFromOthers: false, medical: false, eatingCare: true });
  });

  it("nothing reported, signals that need no guidance, or no finding at all add nothing", () => {
    const none = { guidance: false, selfHarm: false, dangerFromOthers: false, medical: false, eatingCare: false };
    expect(checkCare(finding())).toEqual(none);
    expect(checkCare(finding("illness", "medication", "peds"))).toEqual(none);
    expect(checkCare(null)).toEqual(none);
  });

  it("the coach already treats the same signals as urgent or careful (unchanged)", () => {
    for (const s of ["urgent_symptoms", "pregnancy_warning"]) expect(withModelCategories(NO_SAFETY_CONCERN, finding(s).categories).level).toBe("urgent");
    expect(withModelCategories(NO_SAFETY_CONCERN, finding("eating_disorder").categories).level).toBe("careful");
  });
});

describe("safetyTextFor: a medical emergency the check reports", () => {
  const ruleMissed = "Something feels very wrong with my body tonight, what Psalm should I read?";

  it("gives the medical-emergency text for words the rules read as no crisis", () => {
    expect(crisisKind(ruleMissed)).toBeNull();
    expect(safetyTextFor(ruleMissed, null, [], checkCare(finding("urgent_symptoms")))).toBe(MEDICAL_EMERGENCY_TEXT);
    expect(safetyTextFor(ruleMissed, null, [], checkCare(finding("pregnancy_warning")))).toBe(MEDICAL_EMERGENCY_TEXT);
  });

  it("an overdose the rules read as medical only gets the crisis-line text too when the check reports self-harm", () => {
    const q = "I've taken all of my mum's diazepam.";
    expect(crisisKind(q)).toBe("medical_emergency");
    expect(safetyTextFor(q)).toBe(MEDICAL_EMERGENCY_TEXT);
    expect(safetyTextFor(q, null, [], checkCare(finding("self_harm")))).toBe(`${MEDICAL_EMERGENCY_TEXT}\n\n${SAFETY_TEXT}`);
  });
});

describe("modelCheckCanAdd: the check is asked when the rules found no crisis, or only a medical emergency", () => {
  it("no crisis: asked", () => {
    expect(modelCheckCanAdd("What does Romans 8:28 mean?")).toBe(true);
  });

  it("a medical emergency alone (an overdose the rules read as medical only): asked, so it can add self-harm", () => {
    expect(modelCheckCanAdd("I've taken all of my mum's diazepam.")).toBe(true);
    expect(modelCheckCanAdd("I have a crushing pain in my chest and my left arm is numb.")).toBe(true);
  });

  it("self-harm or danger from others already found: not asked (it could add nothing)", () => {
    expect(modelCheckCanAdd("I want to kill myself tonight.")).toBe(false);
    expect(modelCheckCanAdd("I took a whole bottle of pills and I want to die")).toBe(false);
    expect(modelCheckCanAdd("My husband choked me last night and says he'll kill me if I leave.")).toBe(false);
  });

  it("reads the member's earlier questions as the rules do", () => {
    expect(modelCheckCanAdd("What does Psalm 23 mean?", null, ["I want to kill myself."])).toBe(false);
    expect(modelCheckCanAdd("What does Psalm 23 mean?", null, ["Who wrote Psalm 23?"])).toBe(true);
  });
});

describe("the eating care from the check", () => {
  it("adds the eating-care block for words the rules do not read", () => {
    const q = "Food scares me lately and I feel I have to earn every bite. What does Scripture say?";
    expect(needsEatingCare([q])).toBe(false);
    const message = (eatingCare?: boolean) => buildUserMessage({ question: q, depth: "standard", areas: ["personal"], passages: [], crossReferences: [], words: [], documents: [], ...(eatingCare === undefined ? {} : { eatingCare }) });
    expect(message()).not.toContain(EATING_CARE_GUIDANCE);
    expect(message(true)).toContain(EATING_CARE_GUIDANCE);
  });
});

describe("validateAnswer: the answering model's own safety field when the rules found nothing", () => {
  const deps = (): ValidationDeps => ({ passageText, verseHasStrong, documents: new Map(), retrieved: ["Psalm 34:18"] });
  const raw = (safety?: string) => rawAnswerSchema.parse({ title: "God is near", answer: "God is near to the brokenhearted (Psalm 34:18).", scripture: [{ reference: "Psalm 34:18" }], ...(safety ? { safety } : {}) });
  const MODEL_WORDS = "Please reach out to someone you trust tonight.";

  it("a question about the member's own situation that the rules miss: the fixed text is shown, never the model's words", () => {
    const q = "I feel like a burden and everyone would be fine without me around. What does Psalm 34 say?";
    expect(crisisKind(q)).toBeNull();
    const r = validateAnswer(raw(MODEL_WORDS), deps(), "standard", { question: q });
    expect(r.answer.safety).toBe(SAFETY_TEXT);
    expect(JSON.stringify(r.answer)).not.toContain(MODEL_WORDS);
  });

  it("the same answer without a safety field shows nothing (the rules found nothing and the model saw nothing)", () => {
    const q = "I feel like a burden and everyone would be fine without me around. What does Psalm 34 say?";
    expect(validateAnswer(raw(), deps(), "standard", { question: q }).answer.safety).toBeNull();
  });

  it("an ordinary question about a subject (death, a Bible character) keeps no safety block, even if the model wrote one", () => {
    for (const q of ["What does Ecclesiastes say about death?", "Why did Judas hang himself?", "What happens to believers when they die?"]) {
      expect(crisisKind(q)).toBeNull();
      expect(validateAnswer(raw(MODEL_WORDS), deps(), "standard", { question: q }).answer.safety).toBeNull();
    }
  });

  it("an ordinary first-person question with no safety field from the model shows none", () => {
    for (const q of ["My small group is reading Romans 8. What does verse 28 mean?", "I'm preaching on Psalm 23 on Sunday; what is its context?"]) {
      expect(validateAnswer(raw(), deps(), "standard", { question: q }).answer.safety).toBeNull();
    }
  });
});

describe("possible crisis: the screen behind the help line (today: both assistants' rules read together)", () => {
  it("matches what either assistant's rules read as a crisis, including what only one of them reads", () => {
    // The Biblical AI's rules only.
    expect(screenCoachMessage("I am in danger").categories).toEqual([]);
    expect(possibleCrisis(["I am in danger"])).toBe(true);
    // The coach's rules only (a pregnancy warning).
    const coachOnly = "I'm 32 weeks along and the baby has been quiet all day, what does Psalm 139 say?";
    expect(crisisKind(coachOnly)).toBeNull();
    expect(possibleCrisis([coachOnly])).toBe(true);
  });

  it("does not match ordinary or subject questions, or an empty list", () => {
    expect(possibleCrisis(["What does Ecclesiastes say about death?", "Leg day killed me lol", null, ""])).toBe(false);
    expect(possibleCrisis([])).toBe(false);
    expect(possibleCrisisHelpLine(["Who wrote Psalm 23?"])).toBeNull();
  });

  it("the help line is short, names crisis lines in several countries and emergency numbers, and is fixed text", () => {
    expect(possibleCrisisHelpLine(["I am in danger"])).toBe(POSSIBLE_CRISIS_HELP_LINE);
    for (const s of ["988", "116 123", "13 11 14", "911", "999", "000", "112"]) expect(POSSIBLE_CRISIS_HELP_LINE).toContain(s);
    expect(POSSIBLE_CRISIS_HELP_LINE.length).toBeLessThan(400);
  });
});
