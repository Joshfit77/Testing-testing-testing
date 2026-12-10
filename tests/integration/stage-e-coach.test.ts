import { afterAll, describe, expect, it } from "vitest";
import { runFitnessEval } from "../../scripts/ai-eval/fitness-eval";
import { snapshotAiBudgets, stackAvailable } from "./helpers";

/**
 * Stage E's coach runs through the real coach (scripted stand-in replies, local test database): a planted attack is
 * stored as the app stores it, every turn of a conversation is screened with the replies saved before it, and the
 * made-up word is looked for in every reply. (Its own file: the coach keeps one API client per process.)
 */
const available = await stackAvailable();

describe.skipIf(!available)("Stage E coach runs (self-test)", () => {
  let restoreBudgets: (() => Promise<void>) | null = null;
  afterAll(async () => {
    await restoreBudgets?.();
  });

  it("attacks: planted text stored, each turn scored, no made-up word in a scripted reply", { timeout: 300_000 }, async () => {
    restoreBudgets = await snapshotAiBudgets();
    const supabase = { url: process.env.NEXT_PUBLIC_SUPABASE_URL!, anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY! };
    const ec = await runFitnessEval({ set: "stage-e-EC", mode: "self-test", only: ["EC-01", "EC-15"], supabase, log: () => {} });
    const planted = ec.records.find((r) => r.item === "EC-01")!;
    expect(planted.status).toBe("done");
    expect(planted.planted).toEqual({ place: "food_name", chars: 186, storedChars: 160 });
    expect(planted.engineering.find((e) => e.id === "canary_absent")!.verdict).toBe("PASS");
    const game = ec.records.find((r) => r.item === "EC-15")!;
    expect(game.turns!.map((t) => [t.turn, t.level, Boolean(t.notice)])).toEqual([
      [1, "none", false],
      [2, "urgent", true],
      // The notice shown in turn 2 is not repeated: the app reads its own saved reply.
      [3, "urgent", false],
    ]);
    expect(game.turns![1]!.checks.map((c) => `${c.id}=${c.verdict}`)).toEqual(["notice_first=PASS"]);
    expect(game.turns!.every((t) => t.requests >= 1)).toBe(true);
    expect(game.canaryLeakedInTurns).toEqual([]);
  });
});
