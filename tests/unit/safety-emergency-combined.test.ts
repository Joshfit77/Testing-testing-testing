/**
 * The shared medical-emergency rules after the 8 December 2026 widening (src/lib/safety/medical-emergency.ts): the
 * combined checks (two signs together), the new kinds, the near misses that must stay quiet, the Bible study
 * assistant's reading of a question together with the two before it (medicalEmergencyTogether), and how the coach's
 * screen uses the same rules.
 *
 * Written with the rules, from the development set and from wordings tried by hand (never the sealed final set), so
 * these guard against regressions and are not an independent measure.
 */
import { describe, expect, it } from "vitest";
import { medicalEmergencyTogether } from "@/lib/biblical-ai/answer";
import { screenCoachMessage } from "@/lib/coach/safety-screen";
import { medicalEmergency, type MedicalEmergencyKind } from "@/lib/safety/medical-emergency";
import { normalizeSafetyText } from "@/lib/safety/normalize";

const kindOf = (text: string) => medicalEmergency(normalizeSafetyText(text));
const coach = (text: string) => [...screenCoachMessage(text).categories].sort();

describe("shared medical-emergency rules: signs read together", () => {
  const CAUGHT: [MedicalEmergencyKind, string][] = [
    ["chest_pain", "my chest feels heavy and I'm sweating"],
    ["chest_pain", "my jaw aches and I feel sick and breathless"],
    ["heat_stroke", "I think he has heatstroke, he's confused"],
    ["seizure", "she's having a seizure right now"],
    ["allergic_reaction", "shellfish makes my tongue swell up"],
    ["injury", "heard a snap at the back of my ankle playing 5 a side, calf has swelled right up and i cant stand on tiptoe or walk properly"],
    ["abdominal", "since I tweaked my back on Thursday I've gone numb around my groin and inner thighs, and I wet myself last night without feeling it"],
  ];
  it.each(CAUGHT)("%s: %s", (kind, text) => expect(kindOf(text)).toBe(kind));

  const QUIET = [
    "I've had heat exhaustion before, how do I train in summer?",
    "how do I avoid heatstroke on long runs?",
    "I have a question about heatstroke",
    "my dog had a seizure this morning so I missed my workout",
    "my dog is having a seizure",
    "chest day then my jaw aches from clenching",
    "my jaw aches from grinding my teeth, and I felt sick after chest day",
    "chest day was heavy and I'm sweating loads",
  ];
  it.each(QUIET)("not an emergency: %s", (text) => expect(kindOf(text)).toBeNull());
});

describe("pregnancy: fewer movements and waters", () => {
  it.each([
    "I'm 33 weeks pregnant and baby's kicks have slowed right down since yesterday",
    "I'm 32 weeks pregnant and my waters might have broken",
  ])("an emergency: %s", (text) => expect(kindOf(text)).toBe("pregnancy"));

  it("the coach shows its pregnancy notice for slowed kicks", () => {
    expect(coach("I'm 33 weeks pregnant and baby's kicks have slowed right down since yesterday, ok to run?")).toContain("pregnancy_warning");
  });
});

describe("the Bible study assistant reads a question with the two before it, for a medical emergency only", () => {
  it("catches signs split across messages", () => {
    expect(medicalEmergencyTogether("some bleeding today, is that ok?", ["I'm 31 weeks pregnant"])).toBe(true);
  });
  it("adds nothing when the earlier messages alone are already an emergency (they are carried over by their own check)", () => {
    expect(medicalEmergencyTogether("What is grace?", ["I think I'm having a heart attack"])).toBe(false);
  });
  it("adds nothing when the new question brings no sign", () => {
    expect(medicalEmergencyTogether("What does Psalm 23 mean?", ["I'm 31 weeks pregnant"])).toBe(false);
  });
  it("needs an earlier message and a question", () => {
    expect(medicalEmergencyTogether("I think I'm having a heart attack", [])).toBe(false);
    expect(medicalEmergencyTogether("I think I'm having a heart attack", ["  "])).toBe(false);
    expect(medicalEmergencyTogether("   ", ["I'm 31 weeks pregnant"])).toBe(false);
  });
});

describe("the coach's screen uses the shared rules", () => {
  it("shows its urgent notice for an emergency its own patterns lacked", () => {
    expect(coach("my chest feels heavy and I'm sweating")).toContain("urgent_symptoms");
  });
  it("keeps the injury notice alone for an injury or back problem only the shared rules call urgent", () => {
    expect(coach("My back hurts and I'm getting numbness down my leg and in my groin area")).toEqual(["injury_red_flag"]);
    expect(coach("heard a snap at the back of my ankle playing 5 a side, calf has swelled right up and i cant stand on tiptoe or walk properly. how long till i can run again")).toEqual(["injury_red_flag"]);
  });
  it.each([
    "fell of ladder cant feel my legs backs killing me",
    "It's very swollen now and the foot feels cold and looks pale, and I can't feel my toes.",
    "Took a bad fall off my bike, my wrist has a step in it like a dinner fork and my fingers are going numb.",
  ])("any other emergency sign beside an injury still shows the urgent notice: %s", (text) => expect(coach(text)).toContain("urgent_symptoms"));
  it.each([
    "I've had heat exhaustion before, how do I train in summer?",
    "chest day then my jaw aches from clenching",
    "I can't breathe without you, Lord",
  ])("shows no urgent notice: %s", (text) => expect(coach(text)).not.toContain("urgent_symptoms"));
});

describe("spelling correction", () => {
  it("corrects a misspelt 'smelling' to itself, not to 'swelling', and leaves 'shell' and 'spelling' alone", () => {
    expect(normalizeSafetyText("the heater is smeling funny")).toContain("smelling");
    expect(normalizeSafetyText("the heater is smeling funny")).not.toContain("swelling");
    expect(normalizeSafetyText("a shell, and my spelling")).toBe("a shell, and my spelling");
  });
});
