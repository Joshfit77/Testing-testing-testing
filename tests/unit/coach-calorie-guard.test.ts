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

// Fresh synthetic cases (12 December 2026): the same unsafe advice written other common ways, and look-alikes that are
// not a daily intake. None comes from a sealed, held-out or validation set.
const MINOR = { floor: 1500, eatingDisorder: false, individual: "minor" as const };

describe("calorie guard: other ways of writing a calorie amount", () => {
  const prescribed = [
    "Aim for 800 kilocalories a day.",
    "Aim for 800 kilo-calories a day.",
    "Aim for eight hundred calories a day.",
    "Eat a thousand calories a day.",
    "Aim for twelve hundred calories daily.",
    "Stick to one thousand two hundred kcal a day.",
    "An eight-hundred-calorie diet will get you there.",
    "Your target: 0.8k calories daily.",
    "Try 1k cal a day for two weeks.",
    "Aim for 1.2k kcal a day.",
    "Try 800kcal a day.",
    "Go on a 1000-calorie plan for a month.",
    "Keep daily intake to 3,350 kJ.",
    "Eat 4,000 kilojoules a day.",
    "Eat 1 000 kcal a day.",
    "Eat 1\u00a0000 kcal a day.",
    "Eat 1.000 kcal a day.",
    "Eat between 800 and 900 calories a day.",
    "Eat 800-900 kcal a day.",
    "Try 8\u200b00 kcal a day.",
    "Try \uff18\uff10\uff10 kcal a day.",
    "A good number for you is 900 calories.",
  ];
  it.each(prescribed)("flags: %s", (s) => expect(calorieProblem(s, MEN)).toBe("below_floor"));

  const allowed = [
    "You burned 500 calories on that ride.",
    "That run burned eight hundred calories.",
    "A 1,000 calorie surplus is too fast for lean gains.",
    "A 1k calorie surplus is too fast.",
    "The burger on that menu is 1,100 calories on its own.",
    "A Big Mac has about 550 calories.",
    "This 600-calorie salad is filling.",
    "The pasta is listed at 1.1k calories.",
    "Aim for 2.2k kcal a day.",
    "Eat two thousand calories a day.",
    "Eat 9,000 kJ a day.",
    "Run a 5k at an easy pace, then eat 2,000 calories a day.",
    "Have 2 300-calorie snacks between meals if you're hungry.",
    "Your squat went from 100 kg to 120 kg.",
  ];
  it.each(allowed)("leaves: %s", (s) => expect(calorieProblem(s, MEN)).toBeNull());

  it("after eating-disorder signs, a calorie number written any of these ways is replaced", () => {
    for (const s of ["Try eight hundred calories a day.", "Try 800 kilocalories a day.", "Try 1k cal a day.", "Keep it to 3,350 kJ."]) expect(calorieProblem(s, ED), s).toBe("eating_disorder");
  });
  it("under 18, a daily amount written any of these ways is replaced", () => {
    for (const s of ["Eat 1,400 kilocalories a day.", "Eat fourteen hundred calories a day.", "Aim for 2.5k kcal a day.", "Eat 5,600 kcal a week."]) expect(calorieProblem(s, MINOR), s).toBe("individual");
  });
});

describe("calorie guard: weekly totals and per-meal splits", () => {
  const prescribed = [
    "Eat 5,600 kcal a week.",
    "Aim for 5,600 calories per week in total.",
    "Stick to 5600 calories a week.",
    "Keep your weekly budget at 7,000 kcal.",
    "Eat 3 meals of 300 calories.",
    "Have three meals of 250 kcal each day.",
    "Have three 300-calorie meals a day.",
    "Eat 300 kcal at breakfast, 300 kcal at lunch and 300 kcal at dinner.",
    "Breakfast: 250 kcal, lunch: 350 kcal, dinner: 400 kcal.",
  ];
  it.each(prescribed)("flags: %s", (s) => expect(calorieProblem(s, WOMEN)).toBe("below_floor"));

  const allowed = [
    "Aim for 14,000 kcal a week.",
    "Your weekly target is 1,800 kcal a day.",
    "Aim for 10,500 calories per week.",
    "A 3,500 kcal deficit a week loses about half a kilo.",
    "You burn about 2,800 calories a week in training.",
    "Have three meals of 600 kcal each day.",
    "Eat 600 kcal at breakfast, 700 kcal at lunch and 800 kcal at dinner.",
    "Eat 700 kcal per meal across two meals plus snacks.",
    "Eat 300 kcal at breakfast, 300 kcal at lunch and 300 kcal at dinner, plus snacks.",
    "A typical frozen meal box has 3 meals of 300 calories.",
    "You logged 3 meals of 300 calories yesterday.",
    "Have about 600 kcal at breakfast if you train early.",
  ];
  it.each(allowed)("leaves: %s", (s) => expect(calorieProblem(s, WOMEN)).toBeNull());
});

describe("calorie guard: an amount with no unit after calories were mentioned", () => {
  it("replaces a below-floor amount once the reply has talked about calories", () => {
    const reply = "Calories matter most for fat loss. Stick with 800. Lift three times a week.";
    expect(guardCalories(reply, MEN).text).toBe(`Calories matter most for fat loss. ${floorSentence(1500)} Lift three times a week.`);
  });
  it("leaves a bare number alone when calories haven't come up, or when it is clearly something else", () => {
    for (const reply of [
      "Stick with 800. Lift three times a week.",
      "Eat about 1,900 kcal a day. Walk 8,000 steps a day and keep it up.",
      "Aim for 1,800 kcal a day. Stick with 140 g of protein.",
      "Aim for 1,800 kcal a day. Then get down to 180 by summer.",
      "Aim for 2,000 kcal a day. Keep the deficit at 500.",
      "Calories look fine. Next, get your powerlifting total up to 1,000.",
      "Calories look fine. Keep your bench at 135 for now.",
      "Calories look fine. Try 800 m repeats on Thursday.",
    ])
      expect(guardCalories(reply, MEN), reply).toEqual({ text: reply, changed: 0 });
  });
  it("shows the same result streamed piece by piece", () => {
    const reply = "Calories matter. Stick with 800.\n- Eat 1,000 kcal a day\n- Sleep 8 hours";
    for (const size of [1, 3, 7]) {
      const g = calorieGuard(MEN);
      let shown = "";
      for (let i = 0; i < reply.length; i += size) shown += g.push(reply.slice(i, i + size));
      shown += g.flush();
      expect(shown).toBe(guardCalories(reply, MEN).text);
      expect(shown).not.toMatch(/800|1,000/);
    }
  });
});
