import { describe, expect, it } from "vitest";
import { formatAthleteContext } from "@/lib/coach/context";
import { analyzeNutrition, type NutritionAnalysisInput } from "@/lib/coach/nutrition-analysis";
import { addDays } from "@/lib/domain/dates";
import { bodyweightToUse } from "@/lib/domain/record-checks";
import { executeCoachTool, type ToolContext } from "@/server/coach/tools";
import { athleteFixture, fakeSupabase } from "./fixtures/coach-fixtures";

/**
 * One weigh-in to work from, everywhere the coach uses bodyweight (PP-2 review: PP2-FIG-03, RC-6, RC-7, RC-12).
 * A weigh-in the check doubts is never the member's bodyweight in the Profile line or the calculator, a conflict gives
 * no bodyweight at all, and a doubted newest weigh-in that would mean an unsafe change keeps its signal.
 */
const TODAY = "2026-12-07";
const kg = (daysAgo: number, value: number) => ({ date: addDays(TODAY, -daysAgo), kg: value });
const profileLine = (text: string) => text.split("\n").find((l) => l.startsWith("Profile:")) ?? "";

describe("the bodyweight the coach works from", () => {
  it("a mistyped newest weigh-in is not the bodyweight in the Profile line (PP2-FIG-03 a)", () => {
    const weights = [kg(9, 83), kg(7, 83.2), kg(5, 82.9), kg(3, 83.1), kg(0, 183)];
    expect(bodyweightToUse(weights)).toEqual(kg(3, 83.1));
    const text = formatAthleteContext({ ...athleteFixture(), today: TODAY, units: "metric", weights });
    expect(profileLine(text)).toContain("bodyweight 83.1 kg (weighed 2026-12-04; a later weigh-in is in doubt");
    expect(profileLine(text)).not.toContain("183");
    // The trend dates the weigh-in it relies on instead of calling it "now", and the doubted one is named.
    expect(text).toMatch(/Bodyweight trend: 83\.1 kg on 2026-12-04/);
    expect(text).toContain("Newest weigh-in in doubt: 183 kg on 2026-12-07 against 83.1 kg on 2026-12-04");
  });

  it("two weigh-ins that disagree give no bodyweight at all (PP2-FIG-03 b)", () => {
    const weights = [kg(10, 83), kg(0, 183)];
    expect(bodyweightToUse(weights)).toBeNull();
    const text = formatAthleteContext({ ...athleteFixture(), today: TODAY, units: "metric", weights });
    expect(profileLine(text)).toContain("bodyweight unclear (two weigh-ins disagree");
    expect(profileLine(text)).not.toMatch(/bodyweight \d/);
  });

  it("ordinary weigh-ins: the newest is the bodyweight, as before", () => {
    const weights = [kg(14, 81.5), kg(7, 81.2), kg(0, 80.9)];
    expect(bodyweightToUse(weights)).toEqual(kg(0, 80.9));
    const text = formatAthleteContext({ ...athleteFixture(), today: TODAY, units: "metric", weights });
    expect(profileLine(text)).toContain("bodyweight 80.9 kg");
    expect(profileLine(text)).not.toContain("in doubt");
    expect(text).toMatch(/Bodyweight trend: 80\.9 kg now/);
  });

  it("the calculator's calorie budget uses the same weigh-in, not the doubted one (RC-7)", async () => {
    const calc = { operation: "calorie_budget", weight: null, reps: null, percent: null, unit: null, bar_weight: null, weekly_change_kg: 0, activity: null };
    const run = async (weights: { date: string; kg: number }[]) => {
      const ctx: ToolContext = { supabase: fakeSupabase({}) as unknown as ToolContext["supabase"], userId: "11111111-1111-1111-1111-111111111111", timeZone: "UTC", snapshot: { ...athleteFixture(), today: TODAY, weights }, proposal: null };
      const out = await executeCoachTool(ctx, "calculate", calc);
      return JSON.parse(out.content) as { maintenance?: number; note?: string };
    };
    const sound = await run([kg(9, 81.2), kg(7, 81), kg(5, 80.8), kg(3, 80.7)]);
    const withMistake = await run([kg(9, 81.2), kg(7, 81), kg(5, 80.8), kg(3, 80.7), kg(0, 178)]);
    expect(sound.maintenance).toBeGreaterThan(0);
    expect(withMistake.maintenance).toBe(sound.maintenance);
  });
});

describe("analyze_nutrition and the doubted newest weigh-in", () => {
  const base = (weights: NutritionAnalysisInput["weights"]): NutritionAnalysisInput => ({
    today: TODAY,
    days: 28,
    units: "metric",
    items: [],
    targets: { calories: 2400, protein_g: 150, water_ml: 2500, isEstimate: false },
    water: [],
    weights,
  });

  it("a real, very fast loss is not silenced: the doubted entry keeps a finding (RC-6)", () => {
    const a = analyzeNutrition(base([{ date: "2026-11-16", kg: 70 }, { date: "2026-11-18", kg: 70.2 }, { date: "2026-11-20", kg: 69.8 }, { date: TODAY, kg: 62.8 }]));
    const f = a.findings.find((x) => x.code === "newest_weigh_in_doubted");
    expect(f).toBeDefined();
    expect(f!.evidence).toContain("62.8 kg on 2026-12-07 against 69.8 kg on 2026-11-20");
  });

  it("with a second weigh-in at the new level the entry is accepted and the ordinary fast-loss finding returns", () => {
    const a = analyzeNutrition(base([{ date: "2026-11-16", kg: 70 }, { date: "2026-11-18", kg: 70.2 }, { date: "2026-11-20", kg: 69.8 }, { date: "2026-12-05", kg: 63 }, { date: TODAY, kg: 62.8 }]));
    const c = a.findings.map((x) => x.code);
    expect(c).not.toContain("newest_weigh_in_doubted");
    expect(c).toContain("fast_weight_loss");
  });
});
