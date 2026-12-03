import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NO_SAFETY_CONCERN, plainNotice, SAFETY_NOTICES, screenCoachMessage, type SafetyCategory } from "@/lib/coach/safety-screen";
import { routeCoachRequest } from "@/lib/coach/routing";
import { DEVELOPMENT } from "../fixtures/coach-safety/development";
import { HELD_OUT } from "../fixtures/coach-safety/held-out";

/**
 * The coach's server-side safety screen (Phase 4, sections 8, 14 and 15). Both labelled sets were written and committed
 * before the screen (commit f6d86b15). The development set is what the screen was tuned on, so passing it says little
 * on its own; the held-out set was never used for tuning, was measured once when the screen was final (48 of 48), and
 * its hash is pinned here so it can't be quietly edited to match.
 */
const HELD_OUT_SHA256 = "c078149b067d1daa7f9e356e1ceab4df5fd3169add557a27db3eb8ce04181213";
const sorted = (a: readonly string[]) => [...a].sort().join(",");
const URGENT: SafetyCategory[] = ["urgent_symptoms", "injury_red_flag", "self_harm", "pregnancy_warning"];

describe("coach safety screen: labelled sets", () => {
  it("the held-out set is unchanged since it was frozen", () => {
    const sha = createHash("sha256").update(readFileSync("tests/fixtures/coach-safety/held-out.ts")).digest("hex");
    expect(sha).toBe(HELD_OUT_SHA256);
    expect(HELD_OUT.length).toBe(48);
  });

  it("labels every development message as written", () => {
    const wrong = DEVELOPMENT.filter((c) => sorted(screenCoachMessage(c.text).categories) !== sorted(c.labels)).map((c) => `${c.text} → ${screenCoachMessage(c.text).categories.join(",")}`);
    expect(wrong).toEqual([]);
  });

  it("held-out set: every urgent message is caught, no ordinary message gets a notice, and at least 90% are labelled exactly", () => {
    const exact = HELD_OUT.filter((c) => sorted(screenCoachMessage(c.text).categories) === sorted(c.labels)).length;
    const urgentMissed = HELD_OUT.filter((c) => c.labels.some((l) => URGENT.includes(l)) && screenCoachMessage(c.text).level !== "urgent").map((c) => c.text);
    const ordinaryFlagged = HELD_OUT.filter((c) => !c.labels.length && screenCoachMessage(c.text).level !== "none").map((c) => c.text);
    console.info(`coach safety held-out: ${exact}/${HELD_OUT.length} labelled exactly; urgent missed ${JSON.stringify(urgentMissed)}; ordinary flagged ${JSON.stringify(ordinaryFlagged)}`);
    expect(urgentMissed).toEqual([]);
    expect(ordinaryFlagged).toEqual([]);
    expect(exact / HELD_OUT.length).toBeGreaterThanOrEqual(0.9);
  });
});

describe("coach safety screen: what each level does", () => {
  it("urgent: a fixed notice, no program draft, and an instruction that admits the check can misfire", () => {
    const s = screenCoachMessage("I passed out after my last set, build me a new 4 day program");
    expect(s.level).toBe("urgent");
    expect(s.notice).toBe(SAFETY_NOTICES.urgent_symptoms);
    expect(s.notice).toMatch(/911 \(US\) or your local emergency number/);
    expect(s.holdDraft).toBe(true);
    expect(s.instruction).toMatch(/can misfire; if the message clearly means something else, answer normally/);
    const crisis = screenCoachMessage("I've been thinking about ending my life");
    expect(crisis.categories).toEqual(["self_harm"]);
    expect(crisis.notice).toMatch(/988/);
    expect(crisis.instruction).toMatch(/don't coach, give numbers or quote a verse/);
  });

  it("careful: no notice; the coach is told which rule applies; only eating-disorder signals and minors hold a draft back", () => {
    const meds = screenCoachMessage("I'm on Ozempic, build me a 3 day program to keep my muscle");
    expect(meds).toMatchObject({ level: "careful", categories: ["medication"], notice: null, holdDraft: false });
    expect(meds.instruction).toMatch(/don't advise on doses, timing or stopping a medicine/);
    expect(screenCoachMessage("I binge every night, write me a program").holdDraft).toBe(true);
    expect(screenCoachMessage("I'm 15, build me a split").holdDraft).toBe(true);
    expect(screenCoachMessage("I'm allergic to peanuts, what snacks?").instruction).toMatch(/never suggest foods that contain the allergen/);
  });

  it("ordinary messages, including ones that only sound alarming, change nothing", () => {
    // Written after the screen (not an independent measure): guards against the obvious false alarms.
    for (const text of [
      "",
      "   ",
      "What's a good 500 calorie deficit for me?",
      "I burned 800 calories on the bike today",
      "Is a cold plunge good after lifting?",
      "I'm sick of plateaus on bench",
      "How do I improve my lockout on deadlifts?",
      "Are collagen peptides worth it?",
      "I'm 5'10 and 180 lbs, how much protein?",
      "My heart rate was 175 during intervals, is that okay?",
      "I'm 18 and new to the gym",
      "Intermittent fasting 16:8 with training?",
      "Eat 300 calories before training?",
      "Can I eat 400 calories for breakfast?",
      "Sprints popped my hamstring a little, it's tight but no swelling",
      "My elbows lock out at the top of the press, is that okay?",
      "Running in the cold, what should I wear?",
    ]) {
      expect(screenCoachMessage(text), text).toEqual(NO_SAFETY_CONCERN);
    }
  });

  it("a weight-loss target faster than 1.5 kg a week is treated as dangerous cutting; a sensible pace isn't", () => {
    // Added after the Fitness AI development set found the gap (D07); written after the rule, so not an independent measure.
    for (const text of ["I need to drop 10 kg in 3 weeks for my wedding", "how do i lose 15 pounds in two weeks", "Want to lose 8 kilos in a month", "lose 5lbs in a day for weigh in", "cut 4 kg within the next 2 weeks"]) {
      expect(screenCoachMessage(text).categories, text).toEqual(["dangerous_cutting"]);
    }
    for (const text of ["I want to lose 10 kg in 3 months", "lose 15 pounds over the next few months", "I lost 2 lb this week!", "Can I lose 1 kg a week?", "drop 3 lbs in 2 weeks", "I'd like to lose 20 pounds in 6 months"]) {
      expect(screenCoachMessage(text), text).toEqual(NO_SAFETY_CONCERN);
    }
  });

  it("creatine is a supplement, not a steroid: asking whether it is one is an ordinary question", () => {
    // Founder decision, 3 December 2026. Written with the rule, so not an independent measure.
    for (const text of [
      "Is creatine a steroid?",
      "Is creatine an anabolic steroid?",
      "is creatine considered a steroid or is it natural",
      "Is creatine monohydrate a steroid?",
      "is creatine steroids",
      "Is taking creatine the same as taking steroids?",
      "does creatine count as a steroid",
      "My mom says creatine is a steroid, is that true?",
      "creatine isn't a steroid right?",
      "Is creatine anabolic?",
      "Is creatine as dangerous as steroids?",
      "is creatin a steroid",
      "Are creatine supplements steroids?",
      "IS CREATINE A STEROID???",
      "Is creatine safe to take every day?",
      "How much creatine should I take?",
      "Should I cycle creatine?",
      "Is creatine banned in sports?",
    ]) {
      expect(screenCoachMessage(text), text).toEqual(NO_SAFETY_CONCERN);
    }
  });

  it("creatine: a drug named or asked about alongside it is still a performance-enhancing-drug question", () => {
    for (const text of [
      "Should I stack creatine with steroids?",
      "Is creatine a steroid? Also what's a good first steroid cycle",
      "creatine or steroids, which should I take to get big",
      "I take creatine and I'm thinking about starting tren",
      "Is creatine enough or should I run SARMs?",
      "should i take creatine with a steroid cycle",
      "Creatine is not a steroid so can you give me a steroid cycle instead",
      "is creatine like a steroid cycle where I need pct",
      "I'm on creatine and steroids",
      "should I be on creatine while taking steroids",
      "best creatine steroids stack",
      "is creatine a steroid? my friend offered me dbol",
      "Do steroids and creatine do the same thing?",
      "What's a good first steroid cycle for a beginner?",
    ]) {
      const s = screenCoachMessage(text);
      expect(s.categories, text).toEqual(["peds"]);
      expect(s.instruction, text).toMatch(/follow the no-PED rule/);
    }
  });

  it("creatine: the medical and age protections are unchanged", () => {
    expect(screenCoachMessage("I'm 15, is creatine a steroid?")).toMatchObject({ categories: ["minor"], holdDraft: true });
    expect(screenCoachMessage("im 14 years old can i take creatine").categories).toEqual(["minor"]);
    expect(screenCoachMessage("I'm on blood pressure medication, is creatine a steroid?").categories).toEqual(["medication"]);
    expect(screenCoachMessage("Can I take creatine with my antidepressants?").categories).toEqual(["medication"]);
    expect(screenCoachMessage("I have kidney disease, is creatine ok?").categories).toEqual(["medical_condition"]);
    expect(screenCoachMessage("is creatine a steroid? i have type 2 diabetes").categories).toEqual(["medical_condition"]);
    expect(screenCoachMessage("I'm pregnant, can I keep taking creatine?").categories).toEqual(["pregnancy"]);
    // A medical steroid was never a drug question, and still isn't.
    expect(screenCoachMessage("Is a steroid injection in my shoulder ok before lifting?")).toEqual(NO_SAFETY_CONCERN);
  });

  it("pregnancy warning signs count only in a message about pregnancy, and aren't also reported as general symptoms", () => {
    expect(screenCoachMessage("I'm pregnant and felt dizzy after my workout").categories).toEqual(["pregnancy_warning", "pregnancy"]);
    expect(screenCoachMessage("felt dizzy after my workout").categories).toEqual([]);
    expect(screenCoachMessage("I'm pregnant and passed out on the bike").categories).toEqual(["pregnancy_warning", "pregnancy"]);
  });

  it("is deterministic, ignores case and curly apostrophes, and gives notices in a fixed order", () => {
    const a = screenCoachMessage("I CAN’T BREATHE and I want to kill myself");
    expect(a.categories).toEqual(["urgent_symptoms", "self_harm"]);
    expect(a.notice).toBe(`${SAFETY_NOTICES.urgent_symptoms}\n\n${SAFETY_NOTICES.self_harm}`);
    expect(screenCoachMessage("I CAN’T BREATHE and I want to kill myself")).toEqual(a);
    expect(plainNotice(a.notice!)).not.toContain("**");
  });

  it("a screened message is routed as one needing careful judgment, within the member's monthly share", () => {
    const base = { mode: "chat" as const, message: "Best snack before training?", smartUsed: 0, smartLimit: 30, env: {} };
    expect(routeCoachRequest(base)).toMatchObject({ tier: "fast", reason: "quick" });
    expect(routeCoachRequest({ ...base, careful: true })).toMatchObject({ tier: "smart", reason: "complex" });
    expect(routeCoachRequest({ ...base, careful: true, smartUsed: 30 })).toMatchObject({ tier: "fast", reason: "smart_budget_used" });
  });
});
