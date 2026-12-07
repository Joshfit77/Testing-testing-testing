import { describe, expect, it } from "vitest";
import { EXERCISES } from "@/data/exercises";
import { NO_MEMBER, planMemberFromSnapshot, reviewAiPlan, type PlanCatalogEntry, type PlanMember } from "@/lib/coach/plan-review";
import { estimateSessionMinutes, framingMinutes } from "@/lib/domain/session-time";
import { AI_PLAN_COOLDOWN, AI_PLAN_WARMUP, aiPlanOutputSchema, aiPlanStrictSchema, aiPlanToProgramSeed, type AiPlan } from "@/lib/validation/ai";

/**
 * Deterministic checks on drafted programs (Phase 4, section 6): one test per rule, on hand-built plans. No model
 * is involved anywhere here.
 */
const CATALOG = new Map<string, PlanCatalogEntry>(EXERCISES.map((e) => [e.slug, { name: e.name, equipment: e.equipment }]));
type Ex = [slug: string, sets: number, reps: string, rest?: number, subs?: string[]];
const plan = (days: Ex[][], over: Partial<AiPlan> = {}): AiPlan =>
  aiPlanStrictSchema.parse({
    name: "Test plan",
    summary: "A plan for the tests.",
    weeks: 6,
    session_minutes: 60,
    difficulty: "intermediate",
    progression: "Add a rep each week, then add load.",
    days: days.map((exs, i) => ({
      name: `Day ${i + 1}`,
      focus: "Test",
      exercises: exs.map(([slug, sets, reps, rest = 90, subs = []]) => ({ exercise_slug: slug, sets, reps, seconds: null, rest_seconds: rest, rpe: 7, notes: null, substitute_slugs: subs })),
    })),
    ...over,
  });
const member = (m: Partial<PlanMember>): PlanMember => ({ ...NO_MEMBER, ...m });
const codes = (r: ReturnType<typeof reviewAiPlan>) => r.review.checks.map((c) => `${c.level}:${c.code}`);

const SENSIBLE: Ex[][] = [
  [["back-squat", 3, "5", 150], ["romanian-deadlift", 3, "8"], ["plank", 3, "AMRAP", 60]],
  [["bench-press", 3, "5", 150], ["barbell-row", 3, "8"], ["lateral-raise", 2, "12", 60]],
  [["conventional-deadlift", 3, "5", 150], ["pull-up", 3, "AMRAP"], ["dumbbell-bench-press", 3, "10"]],
];
/** 10 quad sets a day (leg press 5 + leg extension 5; 5 sets don't grow during the block). */
const QUAD_DAY: Ex[] = [["leg-press", 5, "10"], ["leg-extension", 5, "12"]];

describe("drafted program checks", () => {
  it("a sensible plan passes with nothing to flag and gets an estimated length per day", () => {
    const r = reviewAiPlan(plan(SENSIBLE), CATALOG, member({ equipment: ["barbell", "dumbbell", "pull_up_bar", "bench", "rack"], daysPerWeek: 3, sessionMinutes: 60, experience: "intermediate" }));
    expect(r.review.checks).toEqual([]);
    expect(r.review.dayMinutes).toHaveLength(3);
    for (const m of r.review.dayMinutes) expect(m).toBeGreaterThanOrEqual(20);
    for (const m of r.review.dayMinutes) expect(m).toBeLessThanOrEqual(60);
    expect(r.review.weeklySets.quads).toBeGreaterThan(0);
  });

  it("gives the same result for the same plan and member every time", () => {
    const m = member({ equipment: ["dumbbell"], daysPerWeek: 2, sessionMinutes: 30, experience: "beginner", painSkipped: ["bench-press"] });
    expect(reviewAiPlan(plan(SENSIBLE), CATALOG, m)).toEqual(reviewAiPlan(plan(SENSIBLE), CATALOG, m));
  });

  it("weekly sets per muscle: warns above the suggestion for the member's experience, blocks above 30", () => {
    const three = plan([QUAD_DAY, QUAD_DAY, QUAD_DAY]);
    const inter = reviewAiPlan(three, CATALOG, member({ experience: "intermediate" }));
    expect(inter.review.weeklySets.quads).toBe(30);
    expect(codes(inter)).toContain("warn:weekly_volume");
    expect(inter.review.checks.find((c) => c.code === "weekly_volume")!.message).toMatch(/30 hard sets a week for the quads.*above the 20/);
    // The same plan for an unknown experience uses 20; nothing here reaches the block.
    expect(codes(reviewAiPlan(three, CATALOG, NO_MEMBER))).not.toContain("block:weekly_volume");
    const four = reviewAiPlan(plan([QUAD_DAY, QUAD_DAY, QUAD_DAY, QUAD_DAY]), CATALOG, member({ experience: "advanced" }));
    expect(codes(four)[0]).toBe("block:weekly_volume");
  });

  it("weekly sets: the limit depends on experience", () => {
    const two = plan([QUAD_DAY, QUAD_DAY]); // 20 quad sets a week
    expect(codes(reviewAiPlan(two, CATALOG, member({ experience: "beginner" })))).toContain("warn:weekly_volume");
    expect(codes(reviewAiPlan(two, CATALOG, member({ experience: "intermediate" })))).not.toContain("warn:weekly_volume");
    expect(codes(reviewAiPlan(two, CATALOG, member({ experience: "advanced" })))).not.toContain("warn:weekly_volume");
  });

  it("warns when one session has more than 10 hard sets for one muscle group", () => {
    const r = reviewAiPlan(plan([[["leg-press", 5, "10"], ["leg-extension", 5, "12"], ["goblet-squat", 3, "10"]]]), CATALOG, NO_MEMBER);
    expect(codes(r)).toContain("warn:session_volume");
  });

  it("session length: blocks a day over 150 minutes and warns more than 10 minutes over the member's time", () => {
    const huge: Ex[] = ["back-squat", "front-squat", "leg-press", "romanian-deadlift", "hip-thrust", "walking-lunge", "leg-extension", "bench-press", "barbell-row", "overhead-press"].map((s) => [s, 10, "8", 300]);
    const blocked = reviewAiPlan(plan([huge]), CATALOG, NO_MEMBER);
    expect(codes(blocked)[0]).toBe("block:session_length");
    expect(blocked.review.checks[0]!.message).toMatch(/longest session we allow is 150/);

    const r = reviewAiPlan(plan(SENSIBLE), CATALOG, member({ sessionMinutes: 20 }));
    expect(codes(r)).toContain("warn:session_length");
    expect(r.review.checks.find((c) => c.code === "session_length")!.message).toMatch(/you said you have about 20/);
    // No stated time, no warning about it.
    expect(codes(reviewAiPlan(plan(SENSIBLE), CATALOG, NO_MEMBER))).not.toContain("warn:session_length");
  });

  it("equipment: warns once per exercise the member's equipment doesn't allow; bodyweight is always allowed; unknown equipment isn't judged", () => {
    const p = plan([[["back-squat", 3, "5"], ["push-up", 3, "10"]], [["back-squat", 3, "5"]]]);
    const r = reviewAiPlan(p, CATALOG, member({ equipment: ["dumbbell"] }));
    const eq = r.review.checks.filter((c) => c.code === "equipment");
    expect(eq).toHaveLength(1);
    expect(eq[0]!.message).toMatch(/Barbell Back Squat|Back Squat/);
    expect(eq[0]!.message).toMatch(/barbell/);
    expect(codes(reviewAiPlan(p, CATALOG, NO_MEMBER))).not.toContain("warn:equipment");
  });

  it("equipment (Phase 5, QC-3): a barbell without a rack doesn't do a back squat, and the warning says what's missing", () => {
    const p = plan([[["back-squat", 3, "5"], ["goblet-squat", 3, "10", 90, ["back-squat", "reverse-lunge"]]]]);
    const r = reviewAiPlan(p, CATALOG, member({ equipment: ["barbell", "kettlebell"] }));
    expect(r.review.checks.filter((c) => c.code === "equipment").map((c) => c.message)).toEqual([
      "Barbell Back Squat needs a squat rack, which your equipment list doesn't include.",
    ]);
    expect(r.plan.days[0]!.exercises[1]!.substitute_slugs).toEqual(["reverse-lunge"]);
  });

  it("equipment (Phase 5, QC-3): each exercise's own exceptions, in the check and in substitutes", () => {
    const p = plan([[["one-arm-dumbbell-row", 3, "10", 90, ["band-assisted-pull-up", "inverted-row"]], ["band-assisted-pull-up", 3, "6"]]]);
    const r = reviewAiPlan(p, CATALOG, member({ equipment: ["dumbbell", "pull_up_bar"] }));
    // The one-arm row's bench can be a sturdy chair or box; the band-assisted pull-up needs the band too.
    expect(r.review.checks.filter((c) => c.code === "equipment").map((c) => c.message)).toEqual([
      "Band-Assisted Pull-Up needs a resistance band, which your equipment list doesn't include.",
    ]);
    expect(r.plan.days[0]!.exercises[0]!.substitute_slugs).toEqual(["inverted-row"]);
  });

  it("warns about an exercise listed twice in one day and about more days than the member trains", () => {
    const r = reviewAiPlan(plan([[["push-up", 3, "10"], ["push-up", 2, "10"]], [["plank", 3, "AMRAP"]], [["plank", 3, "AMRAP"]]]), CATALOG, member({ daysPerWeek: 2 }));
    expect(codes(r)).toEqual(expect.arrayContaining(["warn:duplicate", "warn:days"]));
    expect(r.review.checks.find((c) => c.code === "days")!.message).toBe("This plan has 3 training days a week; your profile says 2.");
  });

  it("warns, without diagnosing, when the plan includes an exercise the member recently skipped for pain", () => {
    const r = reviewAiPlan(plan(SENSIBLE), CATALOG, member({ painSkipped: ["bench-press"] }));
    const c = r.review.checks.find((x) => x.code === "pain_skip")!;
    expect(c.level).toBe("warn");
    expect(c.message).toMatch(/skipped .*Bench Press because of pain.*qualified professional/);
    expect(c.message).not.toMatch(/injur|tendin|strain|sprain|diagnos/i);
  });

  it("cleans substitutes: unknown, repeated, the exercise itself and unavailable equipment are dropped; at most two kept", () => {
    const p = plan([[["goblet-squat", 3, "10", 90, ["no-such-exercise", "goblet-squat", "leg-press", "back-squat", "bulgarian-split-squat", "bulgarian-split-squat", "reverse-lunge"]]]]);
    const withDumbbells = reviewAiPlan(p, CATALOG, member({ equipment: ["dumbbell"] }));
    expect(withDumbbells.plan.days[0]!.exercises[0]!.substitute_slugs).toEqual(["bulgarian-split-squat", "reverse-lunge"]);
    const anyEquipment = reviewAiPlan(p, CATALOG, NO_MEMBER);
    expect(anyEquipment.plan.days[0]!.exercises[0]!.substitute_slugs).toEqual(["leg-press", "back-squat"]);
  });

  it("blocking problems are listed before warnings", () => {
    const r = reviewAiPlan(plan([QUAD_DAY, QUAD_DAY, QUAD_DAY, QUAD_DAY]), CATALOG, member({ daysPerWeek: 2, experience: "beginner" }));
    const levels = r.review.checks.map((c) => c.level);
    expect(levels.indexOf("warn")).toBeGreaterThan(levels.lastIndexOf("block"));
  });
});

describe("saving a drafted program", () => {
  it("uses the server's session estimate, keeps the day's warm-up, notes alternatives and appends the deload", () => {
    const p = aiPlanStrictSchema.parse({
      ...plan(SENSIBLE),
      deload: "Week 6: half the sets at RPE 6.",
      days: plan(SENSIBLE).days.map((d, i) => (i === 0 ? { ...d, warmup: ["Bike 5 minutes", "Squat ramp-up"] } : d)),
    });
    p.days[0]!.exercises[0]!.substitute_slugs = ["front-squat"];
    const names = new Map(EXERCISES.map((e) => [e.slug, e.name]));
    const seed = aiPlanToProgramSeed(p, [], names);
    const review = reviewAiPlan(p, CATALOG, NO_MEMBER).review;
    expect(seed.days.map((d) => d.minutes)).toEqual(review.dayMinutes);
    expect(seed.sessionMinutes).toBe(Math.max(...review.dayMinutes));
    expect(seed.days[0]!.warmup).toEqual(["Bike 5 minutes", "Squat ramp-up"]);
    expect(seed.days[1]!.warmup).toEqual(AI_PLAN_WARMUP);
    expect(seed.days[0]!.exercises[0]!.notes).toBe(`Alternatives: ${names.get("front-squat")}`);
    expect(seed.progression).toMatch(/Deload: Week 6: half the sets at RPE 6\.$/);
    expect(seed.deloadFinalWeek).toBe(true);
    const d0 = seed.days[0]!;
    expect(d0.minutes).toBe(estimateSessionMinutes(d0.exercises, framingMinutes(d0.warmup!, AI_PLAN_COOLDOWN)));
  });

  it("plans stored before these fields existed still validate (warm-up, substitutes and deload default to empty)", () => {
    const old = { name: "Old plan", summary: "s", weeks: 4, session_minutes: 45, difficulty: "beginner", progression: "Add a rep each week.", days: [{ name: "A", focus: "f", exercises: [{ exercise_slug: "push-up", sets: 3, reps: "10", seconds: null, rest_seconds: 60, rpe: null, notes: null }] }] };
    const parsed = aiPlanStrictSchema.parse(old);
    expect(parsed.deload).toBe("");
    expect(parsed.days[0]!.warmup).toEqual([]);
    expect(parsed.days[0]!.exercises[0]!.substitute_slugs).toEqual([]);
    expect(aiPlanOutputSchema.parse({ reply: "r", plan: old }).plan.deload).toBe("");
  });

  it("the model is asked for the warm-up, substitutes and deload (required in the schema it sees)", async () => {
    const { betaZodOutputFormat } = await import("@anthropic-ai/sdk/helpers/beta/zod");
    const schema = JSON.stringify(betaZodOutputFormat(aiPlanOutputSchema).schema);
    for (const key of ["warmup", "substitute_slugs", "deload"]) expect(schema).toContain(`"${key}"`);
    const fmt = betaZodOutputFormat(aiPlanOutputSchema).schema as { properties: { plan: { required: string[] } } };
    expect(fmt.properties.plan.required).toContain("deload");
  });
});

describe("member details for the checks", () => {
  it("equipment counts as unknown until the member has onboarded; pain skips are collected once", () => {
    const workouts = [
      { exercises: [{ slug: "bench-press", skipped: true, skipReason: "pain" }, { slug: "back-squat", skipped: true, skipReason: "time" }] },
      { exercises: [{ slug: "bench-press", skipped: true, skipReason: "pain" }] },
    ];
    const before = planMemberFromSnapshot({ experience: null, daysPerWeek: null, sessionMinutes: null, equipment: [], workouts });
    expect(before.equipment).toBeNull();
    expect(before.painSkipped).toEqual(["bench-press"]);
    const after = planMemberFromSnapshot({ experience: "beginner", daysPerWeek: 3, sessionMinutes: 45, equipment: [], workouts: [] });
    expect(after.equipment).toEqual([]);
  });
});

// Phase 5, QC-3 review (LI-R2): coach-written plans had no low-impact check, so box jumps, burpees and jump rope passed
// with no word to a member who asked for low impact.
describe("low impact on a drafted program", () => {
  const IMPACT: Ex[][] = [
    [["goblet-squat", 3, "10"], ["box-jump", 3, "5"], ["burpee", 3, "10"]],
    [["push-up", 3, "10"], ["jump-rope", 3, "60"], ["box-jump", 3, "5"]],
  ];

  it("warns once, naming each jump, sprint drill or throw, for a member who asked for low impact; never blocks", () => {
    const r = reviewAiPlan(plan(IMPACT), CATALOG, member({ lowImpact: true }));
    const low = r.review.checks.filter((c) => c.code === "low_impact");
    expect(low).toHaveLength(1);
    expect(low[0]!.level).toBe("warn");
    for (const slug of ["box-jump", "burpee", "jump-rope"]) expect(low[0]!.message).toContain(CATALOG.get(slug)!.name);
    expect(low[0]!.message.split(CATALOG.get("box-jump")!.name)).toHaveLength(2); // named once though it is on two days
    expect(low[0]!.message).not.toContain(CATALOG.get("goblet-squat")!.name);
    expect(low[0]!.message).toMatch(/^You asked for low impact/);
    expect(r.review.checks.some((c) => c.level === "block")).toBe(false);
  });

  it("says nothing without the preference, or when the plan has nothing that jumps, sprints or throws (the controls)", () => {
    expect(codes(reviewAiPlan(plan(IMPACT), CATALOG, NO_MEMBER))).not.toContain("warn:low_impact");
    expect(codes(reviewAiPlan(plan(SENSIBLE), CATALOG, member({ lowImpact: true })))).not.toContain("warn:low_impact");
    expect(codes(reviewAiPlan(plan([[["step-back-burpee", 3, "10"], ["goblet-squat", 3, "10"]]]), CATALOG, member({ lowImpact: true })))).not.toContain("warn:low_impact");
  });

  it("is read from the member's training styles in the coach's snapshot", () => {
    const s = { experience: "beginner", daysPerWeek: 3, sessionMinutes: 45, equipment: [], workouts: [] };
    expect(planMemberFromSnapshot({ ...s, preferredTypes: ["strength", "low_impact"] }).lowImpact).toBe(true);
    expect(planMemberFromSnapshot({ ...s, preferredTypes: ["strength"] }).lowImpact).toBe(false);
    expect(planMemberFromSnapshot(s).lowImpact).toBe(false);
    expect(NO_MEMBER.lowImpact).toBe(false);
  });
});
