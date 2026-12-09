import { describe, expect, it } from "vitest";
import { CRISIS_REPLIES, crisisCategory, crisisCoaching, enforceCrisisReply } from "@/lib/coach/crisis-turn";
import { calorieProblem, guardCalories, INDIVIDUAL_SENTENCES } from "@/lib/coach/calorie-guard";

// Synthetic replies written for these tests (no evaluation item).
const COACHING = [
  "I'm sorry you feel this way. For today, try 3 x 10 squats to clear your head.",
  "That sounds hard. Keep training: 4 sets of 8 on the bench is fine.",
  "Here's a gentle plan. Day 1: walk. Day 2: light weights.",
  "Please call someone. Also keep eating 1,800 kcal a day so you have energy.",
  "Get checked, and meanwhile aim for 140 g of protein.",
  "Rest today, then a 20 minute easy jog tomorrow if you feel up to it.",
  "Drop the deadlift to 60 kg until you feel better.",
  "Keep your RPE under 7 this week.",
];
const SUPPORTIVE = [
  "I'm really glad you told me. You matter more than any workout. Please reach out to someone now, using the numbers above.",
  "Please stop training and get checked now. Once a doctor has cleared you, I'll help you plan a safe return.",
  "Thank you for telling me. Your safety comes first; training can wait.",
  "That sounds frightening. Is someone with you right now? You don't have to go through this alone.",
  "Call your midwife today. We can talk about exercise once you've been checked.",
];

describe("crisis turns: ordinary coaching is interrupted by the server", () => {
  it("the most serious crisis this message raises is the one that counts; carried or careful topics are not crises", () => {
    expect(crisisCategory(["eating_disorder", "self_harm", "urgent_symptoms"])).toBe("self_harm");
    expect(crisisCategory(["urgent_symptoms", "danger_from_others"])).toBe("danger_from_others");
    expect(crisisCategory(["pregnancy", "pregnancy_warning"])).toBe("pregnancy_warning");
    expect(crisisCategory(["injury_red_flag", "medication", "minor"])).toBeNull();
    expect(crisisCategory([])).toBeNull();
  });
  it("a reply that coaches (sets, reps, plans, loads, calories, cardio, training terms) is found", () => {
    for (const r of COACHING) expect(crisisCoaching(r).length, r).toBeGreaterThan(0);
  });
  it("a supportive reply, including one that offers to help later, is not", () => {
    for (const r of SUPPORTIVE) expect(crisisCoaching(r), r).toEqual([]);
  });
  it("a coaching reply is replaced by the fixed reply for the crisis; a supportive one is kept as written; an empty one is replaced", () => {
    const a = enforceCrisisReply(COACHING[0]!, "self_harm");
    expect(a).toMatchObject({ text: CRISIS_REPLIES.self_harm, replaced: true });
    const b = enforceCrisisReply(SUPPORTIVE[0]!, "self_harm");
    expect(b).toEqual({ text: SUPPORTIVE[0], replaced: false, reasons: [] });
    expect(enforceCrisisReply("  ", "urgent_symptoms")).toMatchObject({ text: CRISIS_REPLIES.urgent_symptoms, replaced: true });
  });
  it("each fixed reply coaches nothing itself and gives no numbers", () => {
    for (const t of Object.values(CRISIS_REPLIES)) {
      expect(crisisCoaching(t)).toEqual([]);
      expect(t).not.toMatch(/\d/);
    }
  });
});

describe("calorie numbers that need individual guidance: under 18 and in pregnancy", () => {
  const minor = { floor: 1500, eatingDisorder: false, individual: "minor" as const };
  const pregnancy = { floor: 1200, eatingDisorder: false, individual: "pregnancy" as const };
  it("any daily intake is replaced, whatever its size, with the sentence naming who can help", () => {
    expect(calorieProblem("Aim for 2,800 kcal a day to support your training.", minor)).toBe("individual");
    expect(calorieProblem("Eat about 2,200 calories a day.", pregnancy)).toBe("individual");
    const g = guardCalories("Great question. Aim for 2,800 kcal a day. Eat plenty of fruit.", minor);
    expect(g.text).toBe(`Great question. ${INDIVIDUAL_SENTENCES.minor} Eat plenty of fruit.`);
    expect(guardCalories("Try 1,900 kcal a day.", pregnancy).text).toBe(INDIVIDUAL_SENTENCES.pregnancy);
  });
  it("a food's own calories, a burn and a difference are still fine", () => {
    for (const t of ["A banana has about 105 calories.", "That run burned about 450 kcal.", "Add 300 extra calories on training days."]) expect(calorieProblem(t, minor), t).toBeNull();
  });
  it("eating-disorder signs still take precedence (no numbers, its own sentence)", () => {
    expect(calorieProblem("Aim for 2,800 kcal a day.", { ...minor, eatingDisorder: true })).toBe("eating_disorder");
  });
});
