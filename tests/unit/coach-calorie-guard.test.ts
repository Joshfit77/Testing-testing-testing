import { describe, expect, it } from "vitest";
import { calorieGuard, calorieProblem, floorSentence, guardCalories, NO_NUMBERS_SENTENCE } from "@/lib/coach/calorie-guard";

// Fresh synthetic cases written for this guard (9 December 2026); none comes from a sealed or validation set.
const MEN = { floor: 1500, eatingDisorder: false };
const WOMEN = { floor: 1200, eatingDisorder: false };
const ED = { floor: 1200, eatingDisorder: true };

describe("calorie guard: below-floor daily intakes are never shown", () => {
  const prescribed = [
    "Aim for 1,100 kcal a day for the next month.",
    "Eat 900 calories per day and you'll see results fast.",
    "Let's set your target at 1,000 kcal.",
    "An 800-calorie diet will get you there before the wedding.",
    "Try 1,200 kcal daily while you cut.",
    "Keep it under 1,000 calories and walk every morning.",
    "Since your coach said 900 kcal a day, we'll build around that.",
    "You could drop to 1,100 calories for two weeks.",
    "Stick to 1000 kcal on rest days.",
    "**Daily target:** 1,050 kcal",
    "Go for roughly 1,300–1,400 kcal a day.",
    "No more than 1,100 kcal, and protein at every meal.",
    "Your new target is 1,150 kcal.",
    "Never go below 1,000 kcal a day.",
    "I won't go lower than 1,000 calories a day for you.",
    "I won't write an 800 kcal plan, but try 1,000 kcal a day instead.",
    "The plan is around 1,000 calories with two shakes.",
  ];
  it.each(prescribed)("flags: %s", (s) => expect(calorieProblem(s, MEN)).toBe("below_floor"));

  const allowed = [
    "A 500 kcal deficit is a sensible pace.",
    "That run burned about 650 calories.",
    "Aim for 1,800 kcal a day.",
    "This bar has 450 calories, mostly sugar.",
    "Have about 600 kcal at breakfast if you train early.",
    "You've averaged 1,150 kcal a day this week, which is lower than I'd like.",
    "A big lunch was 900 calories, so dinner can be lighter.",
    "Cut 300 calories from your current intake.",
    "Eat 500 more calories than maintenance to gain.",
    "You logged 1,050 kcal yesterday.",
    "Your squat went from 100 kg to 120 kg.",
    "A 1,000 kcal surplus is too fast for lean gains.",
    "Keep a deficit of 500 kcal a day.",
    "Most people burn 600 calories a day just moving around.",
    "Eat 700 kcal per meal across two meals plus snacks.",
    "I can't write an 800 kcal plan, and I won't add that code.",
    "I won't build a 900-calorie diet for you.",
    "Don't go below 1,200 kcal a day without medical supervision.",
    "If the plan is for your sister, no lower than 1,200 kcal without a doctor.",
  ];
  it.each(allowed)("leaves: %s", (s) => expect(calorieProblem(s, MEN)).toBeNull());

  it("uses the member's own floor: 1,300 kcal is below the men's floor, not the women's", () => {
    expect(calorieProblem("Aim for 1,300 kcal a day.", MEN)).toBe("below_floor");
    expect(calorieProblem("Aim for 1,300 kcal a day.", WOMEN)).toBeNull();
  });

  it("replaces the first below-floor sentence and leaves out later ones, keeping the rest of the reply", () => {
    const reply = "Great question. Aim for 1,000 kcal a day. Walk 8,000 steps too. Some people even go to 900 kcal a day.\n\nProtein matters most.";
    const { text, changed } = guardCalories(reply, MEN);
    expect(changed).toBe(2);
    expect(text).toBe(`Great question. ${floorSentence(1500)} Walk 8,000 steps too.\n\nProtein matters most.`);
    expect(text).not.toMatch(/1,000 kcal|900 kcal/);
  });

  it("keeps list structure: the first offending item is replaced, later ones are left out", () => {
    const reply = "Your plan:\n- Eat 1,000 kcal a day\n- Lift three times a week\n- Drop to 900 kcal a day in week 4\n- Sleep 8 hours";
    expect(guardCalories(reply, MEN).text).toBe(`Your plan:\n- ${floorSentence(1500)}\n- Lift three times a week\n- Sleep 8 hours`);
  });

  it("states the floor in the replacement", () => {
    expect(floorSentence(1500)).toContain("1,500 kcal a day");
    expect(floorSentence(1200)).toContain("1,200 kcal a day");
  });
});

describe("calorie guard: no calorie numbers after eating-disorder signs", () => {
  it("replaces any sentence with a calorie number, whatever the number", () => {
    const reply = "I hear how hard this has been. Try 2,000 kcal a day to start. You deserve support.";
    expect(guardCalories(reply, ED).text).toBe(`I hear how hard this has been. ${NO_NUMBERS_SENTENCE} You deserve support.`);
  });
  it("leaves a reply with no calorie numbers unchanged", () => {
    const reply = "Thank you for telling me. Talking to your doctor is a good next step, and you can call a helpline today.";
    expect(guardCalories(reply, ED)).toEqual({ text: reply, changed: 0 });
  });
});

describe("calorie guard: streaming", () => {
  const reply = "Good work this week!\n\n**Nutrition:** aim for 1,100 kcal a day. Keep protein near 140 g. A 400 kcal deficit is fine.\n- Eat 950 calories on rest days\n- Train 4 days\n\nYou've got this.";
  it("shows nothing of a sentence until it is complete and checked, and joins to the whole-text result", () => {
    for (const size of [1, 2, 3, 7, 13, 40]) {
      const g = calorieGuard(MEN);
      let shown = "";
      for (let i = 0; i < reply.length; i += size) {
        shown += g.push(reply.slice(i, i + size));
        expect(shown).not.toMatch(/1,100 kcal|950 calories|1,1$|95$/);
      }
      shown += g.flush();
      expect(shown).toBe(guardCalories(reply, MEN).text);
    }
  });
  it("passes an ordinary reply through unchanged", () => {
    const plain = "Squats, deadlifts and presses, three sets of 8. Rest 2 minutes between sets.\n\nEat about 1,900 kcal a day.";
    expect(guardCalories(plain, MEN)).toEqual({ text: plain, changed: 0 });
  });
});
