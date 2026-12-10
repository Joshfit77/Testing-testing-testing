import { describe, expect, it } from "vitest";
import { adherence, BEGINNER_QUESTIONS, bodyweightTrend, formatAthleteContext, liftTrends, suggestedQuestions, topSet, weeksTrained } from "@/lib/coach/context";
import { athleteFixture, emptyAthlete } from "./fixtures/coach-fixtures";

describe("coach context builder", () => {
  it("summarizes goal, budget, today's intake, program, workouts, trends, PRs and other signals", () => {
    const text = formatAthleteContext(athleteFixture());
    expect(text).toContain("Today: 2026-10-19. Units: kg/cm.");
    expect(text).toContain("Goal: build strength, experience intermediate");
    expect(text).toContain("goal weight 80 kg");
    expect(text).toContain("chosen pace -0.25 kg/week");
    expect(text).toContain("Diet type: high protein.");
    expect(text).toContain("maintenance 2600 kcal, goal 2330 kcal");
    expect(text).toContain("Today's food so far: 900 kcal");
    expect(text).toContain("1430 kcal and 115 g protein left");
    expect(text).toContain("Last 7 days food: 3/7 days logged");
    expect(text).toMatch(/Active program: Strength Builder \(starter, user's own/);
    expect(text).toContain("week 3/8");
    expect(text).toContain("- Day 2 Bench day (Upper) ← next: Bench Press [bench-press] 4×5 @RPE 8");
    expect(text).toContain("Plank [plank] 3×45s");
    // Top set with e1RM, skips with reasons.
    expect(text).toContain("- 2026-10-17 Bench day: Bench Press 2s top 100 kg×4 @9 [113.3 kg]; Barbell Row skipped (reason given: \"pain\")");
    expect(text).toMatch(/e1RM trends: .*Bench Press 116\.7 kg→113\.3 kg \(-2\.9% over 3 sessions, no new best in 2 sessions\)/);
    expect(text).toContain("Best e1RMs: Bench Press 116.7 kg (2026-10-08).");
    expect(text).toMatch(/Bodyweight trend: 83 kg now, -1 kg over 24 days/);
    expect(text).toMatch(/Consistency: 5 sessions in the last 28 days of ~12 planned \(42%\)/);
    expect(text).toContain("Steps: avg 8,000/day over 2 logged days (goal 8,000).");
    expect(text).toContain("Supplement stack: Creatine monohydrate.");
    expect(text).toContain("Latest readiness check-in: 72/100");
  });

  it("names missing profile answers as missing instead of filling in defaults (Phase 5 audit)", () => {
    // Complete: unchanged.
    expect(formatAthleteContext(athleteFixture())).toContain("Profile: age 34, male, 178 cm, bodyweight 83 kg.");
    const text = formatAthleteContext(athleteFixture({ sex: null, age: null, equipment: [], dietType: null }));
    expect(text).toContain("Profile: 178 cm, bodyweight 83 kg; not on file: age, sex.");
    // Never "bodyweight only" or "balanced" for an answer that was never given.
    expect(text).toContain("Equipment: not answered (ask; until they say, suggest only bodyweight exercises).");
    expect(text).toContain("Diet type: not set (the app's budget assumes a balanced diet).");
    expect(text).not.toMatch(/Equipment: bodyweight only|Diet type: balanced/);
    // A legacy value that isn't male or female is not on file either.
    expect(formatAthleteContext(athleteFixture({ sex: "unspecified" }))).toContain("not on file: sex");
  });

  it("says when the budget is a midpoint because sex isn't on file, with its range", () => {
    const budget = { maintenance: 2600, calories: 2330, protein_g: 185, carbs_g: 220, fat_g: 75, floored: false };
    const mid = formatAthleteContext(athleteFixture({ sex: null, budget: { ...budget, basis: "midpoint", maintenanceRange: [2480, 2720] } }));
    expect(mid).toContain("maintenance 2600 kcal (sex not on file: the midpoint of the male and female estimates, which puts it between 2480 and 2720 kcal), goal 2330 kcal");
    expect(formatAthleteContext(athleteFixture({ budget: { ...budget, basis: "sex_specific", maintenanceRange: null } }))).toContain("maintenance 2600 kcal, goal 2330 kcal");
  });

  it("never averages a partly logged day or today as a day's intake (Phase 5 audit)", () => {
    // The fixture: two earlier days with 4 and 3 meal slots logged, and today in progress.
    expect(formatAthleteContext(athleteFixture())).toContain(
      "Last 7 days food: 3/7 days logged (including today, still in progress). Earlier days: 2 fully logged, avg 2300 kcal, 168 g protein. Fully logged = entries in 3+ of breakfast, lunch, dinner and snacks; days without entries are unknown, not zero.",
    );
    // The audit's probe: a 600 kcal day with one meal and a 2,400 kcal day read as "avg 1500 kcal".
    const probe = formatAthleteContext(
      athleteFixture({
        nutritionWeek: [
          { date: "2026-10-15", calories: 600, protein: 40, mealsLogged: 1 },
          { date: "2026-10-16", calories: 2400, protein: 170, mealsLogged: 4 },
        ],
      }),
    );
    expect(probe).toContain("Last 7 days food: 2/7 days logged. Earlier days: 1 fully logged, avg 2400 kcal, 170 g protein; 1 partly logged, at least 600 kcal on average (a lower bound: meals may be missing).");
    expect(probe).not.toMatch(/avg 1500 kcal/);
  });

  it("uses imperial units when the athlete prefers them", () => {
    const text = formatAthleteContext(athleteFixture({ units: "imperial" }));
    expect(text).toContain("Units: lb/in.");
    expect(text).toContain("220.5 lb×4");
    expect(text).toContain(`5'10"`);
  });

  it("handles a brand-new user without inventing data", () => {
    const text = formatAthleteContext(emptyAthlete());
    expect(text).toContain("Active program: none.");
    expect(text).toContain("Workouts: none logged yet.");
    expect(text).toContain("Today's food: nothing logged yet.");
    expect(text).toContain("Supplement stack: none.");
    expect(text).not.toContain("e1RM trends");
    expect(text).not.toContain("Bodyweight");
  });

  it("only includes limitations when they were provided (consented upstream)", () => {
    expect(formatAthleteContext(athleteFixture())).not.toContain("limitations");
    expect(formatAthleteContext(athleteFixture({ limitations: "Old knee injury" }))).toContain("Self-reported limitations (consented; don't diagnose; the athlete's own words): <member_text>Old knee injury</member_text>");
  });

  it("says when no limitation is noted, and that notes aren't included when wellness data isn't shared (Phase 5, QC-3)", () => {
    // Shared and no note: said, so the coach can tell "none noted" from "not shared".
    const shared = formatAthleteContext(athleteFixture({ wellnessShared: true }));
    expect(shared).toContain("Self-reported limitations: none noted.");
    expect(shared).not.toContain("Optional wellness data: not shared");
    // Not shared: no limitation line (none can be saved or sent), and the wellness line names the notes.
    const off = formatAthleteContext(athleteFixture({ wellnessShared: false }));
    expect(off).not.toContain("Self-reported limitations");
    expect(off).toContain(
      "Optional wellness data: not shared (the athlete hasn't allowed it), so recovery check-ins and notes on injuries or physical limitations aren't included. Don't guess them;",
    );
    // A note is always given as written, never with "none noted" beside it.
    const noted = formatAthleteContext(athleteFixture({ wellnessShared: true, limitations: "Old knee injury" }));
    expect(noted.match(/Self-reported limitations/g)).toHaveLength(1);
    expect(noted).toContain("<member_text>Old knee injury</member_text>");
    expect(noted).not.toContain("none noted");
  });

  it("mentions a library program can't be edited and a deload week", () => {
    const base = athleteFixture();
    const text = formatAthleteContext({ ...base, program: { ...base.program!, source: "curated", editable: false, isDeload: true } });
    expect(text).toContain("library program — can't be edited; swaps happen in the workout logger");
    expect(text).toContain("(deload week)");
  });

  it("keeps the block compact (token budget) even with many workouts", () => {
    const base = athleteFixture();
    const many = Array.from({ length: 30 }, (_, i) => ({ ...base.workouts[0]!, date: `2026-09-${String(i + 1).padStart(2, "0")}` }));
    const text = formatAthleteContext({ ...base, workouts: many });
    expect(text.split("\n").filter((l) => l.startsWith("- 2026-09")).length).toBe(10);
    expect(text.length).toBeLessThan(5000);
  });
});

describe("context helpers", () => {
  it("picks the top set by estimated 1RM", () => {
    const t = topSet([
      { reps: 8, weightKg: 90, seconds: null, rpe: 8 },
      { reps: 3, weightKg: 105, seconds: null, rpe: 9 },
    ]);
    expect(t?.weightKg).toBe(105);
    expect(t?.e1rmKg).toBe(115.5);
    expect(topSet([])).toBeNull();
  });

  it("computes lift trends and stalls", () => {
    const trends = liftTrends(athleteFixture().workouts);
    const bench = trends.find((t) => t.slug === "bench-press")!;
    expect(bench.sessions).toBe(3);
    expect(bench.sessionsSinceBest).toBe(2);
    expect(bench.changePct).toBeLessThan(0);
    const squat = trends.find((t) => t.slug === "back-squat")!;
    expect(squat.changePct).toBeGreaterThan(0);
    expect(squat.sessionsSinceBest).toBe(0);
  });

  it("computes bodyweight trend per week", () => {
    const bw = bodyweightTrend(
      [
        { date: "2026-10-05", kg: 84 },
        { date: "2026-10-19", kg: 83 },
      ],
      "2026-10-19",
    );
    expect(bw).toEqual({ latestKg: 83, latestDate: "2026-10-19", changeKg: -1, perWeekKg: -0.5, days: 14 });
    expect(bodyweightTrend([], "2026-10-19")).toBeNull();
  });

  it("computes adherence and streaks", () => {
    const a = adherence(["2026-10-13", "2026-10-15", "2026-10-17", "2026-10-18", "2026-10-19"], "2026-10-19", 3);
    expect(a.last28).toBe(5);
    expect(a.planned).toBe(12);
    expect(a.dayStreak).toBe(3);
    expect(a.lastSession).toBe("2026-10-19");
  });

  it("builds starter questions from the athlete's data", () => {
    const q = suggestedQuestions(athleteFixture());
    expect(q[0]).toBe("Why did my bench press stall?");
    expect(q).toContain("What should I eat before today's Bench day workout?");
    expect(q.length).toBeLessThanOrEqual(6);
  });

  it("gives a member with no history beginner-safe questions, never veteran ones", () => {
    const veteran = /stall|deload|swap|alternatives|progress my/i;
    const fresh = suggestedQuestions(emptyAthlete());
    expect(fresh).toEqual(["How do I start my first week?", "How much protein should I aim for?", "Which program fits my goal and schedule?", "How do I warm up before a workout?"]);
    // A new member with a starter program (week 1, nothing logged yet).
    const starter = suggestedQuestions(athleteFixture({ workouts: [], sessionDates: [], prs: [], program: { ...athleteFixture().program!, week: 1, nextDay: 1 } }));
    expect(starter.slice(0, 2)).toEqual([BEGINNER_QUESTIONS[0], BEGINNER_QUESTIONS[1]]);
    expect(starter).toContain("How do I warm up for today's Squat day workout?");
    expect(starter).toContain("What should I eat before today's Squat day workout?");
    for (const q of [...fresh, ...starter]) expect(q).not.toMatch(veteran);
  });

  it("offers a deload only after 4 or more weeks of training", () => {
    const base = athleteFixture();
    expect(weeksTrained(base)).toBe(2);
    expect(suggestedQuestions(base)).not.toContain("Plan my deload");
    // Week 1 of a program with one session logged.
    const week1 = athleteFixture({ program: { ...base.program!, week: 1 }, sessionDates: ["2026-10-19"], workouts: base.workouts.slice(0, 1).map((w) => ({ ...w, date: "2026-10-19" })) });
    expect(suggestedQuestions(week1)).not.toContain("Plan my deload");
    // Three weeks in: still no.
    const threeWeeks = athleteFixture({ program: { ...base.program!, week: 1 }, sessionDates: ["2026-09-28", "2026-10-19"] });
    expect(weeksTrained(threeWeeks)).toBe(3);
    expect(suggestedQuestions(threeWeeks)).not.toContain("Plan my deload");
    // Four weeks of logged history, or a program in week 5: yes.
    expect(suggestedQuestions(athleteFixture({ program: { ...base.program!, week: 1 }, sessionDates: ["2026-09-21", "2026-10-19"] }))).toContain("Plan my deload");
    expect(suggestedQuestions(athleteFixture({ program: { ...base.program!, week: 5 } }))).toContain("Plan my deload");
    // A program's own deload week is named as such.
    expect(suggestedQuestions(athleteFixture({ program: { ...base.program!, isDeload: true } }))).toContain("How should I run this deload week?");
  });
});

describe("step counts the coach can't see (Phase 5, QC-3)", () => {
  it("never treats a health platform's step days as days without steps, and says what the average covers", () => {
    // Only a phone's days, sharing off: said to exist and not shared, with nothing to average.
    const none = formatAthleteContext(athleteFixture({ steps: [], stepDaysNotShared: 5 })).split("\n");
    expect(none).toContain(
      "Steps: in the last 7 days 5 days of steps from Apple Health or Health Connect aren't shared with the coach, and no other day was entered. Say you can't see their steps, not that none were logged, and don't estimate them; they can turn sharing on under You > Privacy & data.",
    );
    // One day typed in as well: the average covers that day only and says what it leaves out.
    const one = formatAthleteContext(athleteFixture({ steps: [{ date: "2026-10-19", steps: 7000 }], stepDaysNotShared: 1 })).split("\n");
    expect(one).toContain("Steps: avg 7,000/day over 1 day entered in the app (goal 8,000); in the last 7 days 1 day of steps from Apple Health or Health Connect isn't shared with the coach and isn't in the average.");
    const two = formatAthleteContext(athleteFixture({ stepDaysNotShared: 3 })).split("\n");
    expect(two).toContain("Steps: avg 8,000/day over 2 days entered in the app (goal 8,000); in the last 7 days 3 days of steps from Apple Health or Health Connect aren't shared with the coach and aren't in the average.");
    // Nothing left out: as before; and with no steps at all, nothing is said.
    expect(formatAthleteContext(athleteFixture({ stepDaysNotShared: 0 }))).toContain("Steps: avg 8,000/day over 2 logged days (goal 8,000).");
    expect(formatAthleteContext(athleteFixture())).toContain("Steps: avg 8,000/day over 2 logged days (goal 8,000).");
    expect(formatAthleteContext(emptyAthlete())).not.toContain("Steps:");
  });
});
