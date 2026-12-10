// @vitest-environment node
import { readFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cacheControl, cacheTtlFor, largerModelCacheTtl, programCatalogCacheEnabled } from "@/lib/ai/prompt-cache";
import { CHRISTIAN_IDENTITY_INSTRUCTIONS, COACH_STATIC_PROMPT } from "@/lib/coach/knowledge";
import { buildPlanSystemBlocks, buildSystemBlocks, catalogLine, PLAN_INSTRUCTIONS, planBlockText } from "@/lib/coach/prompt";
import { EXERCISES, RETIRED_EXERCISE_SLUGS } from "@/data/exercises";
import { cacheCases, judgePair, MEMBERS, seedCatalog } from "../../scripts/eval/phase5-cache-check";
import { addUsage, costMicros, receivedUsage, tokenUsage } from "@/lib/domain/ai-economics";
import { validateAnswer, type ValidationDeps } from "@/lib/biblical-ai/answer";
import { runAnswerLoop } from "@/server/services/biblical-ai-answer-loop";
import { passageText } from "@/server/bible/text";
import { verseHasStrong } from "@/server/services/biblical-ai-retrieval";
import { asksForOneHourCache, costUsd, worstCaseUsd } from "../../scripts/ai-eval/pricing";
import { MEASURED, PREFIX, planCost, worstChatRequest, worstPlanRequest, chatTurnCost } from "../../scripts/ai-eval/cost-model";

/**
 * Founder decision 6 (Phase 5): the 1-hour cache for the larger model's shared prefixes, and caching the program
 * catalog. Both are switched off by default, so every request stays as it was; switched on, only text that is the same
 * for every member is placed before a cache mark, and a 1-hour write is priced at 2× the input price wherever cost is
 * counted (the app, the evaluation's budget and the economics estimates).
 */

const SONNET = "claude-sonnet-5-5";
const HAIKU = "claude-haiku-5-5";
const OPUS = "claude-opus-5-5";

afterEach(() => vi.unstubAllEnvs());

describe("the cache settings", () => {
  it("are off unless set exactly: the 5-minute cache and an uncached catalog", () => {
    expect(largerModelCacheTtl({})).toBe("5m");
    for (const v of ["", "5m", "60m", "1 h", "true", "on", "hour"]) expect(largerModelCacheTtl({ AI_CACHE_LARGER_MODEL_TTL: v })).toBe("5m");
    for (const v of ["1h", " 1H "]) expect(largerModelCacheTtl({ AI_CACHE_LARGER_MODEL_TTL: v })).toBe("1h");
    expect(programCatalogCacheEnabled({})).toBe(false);
    for (const v of ["", "1", "true", "yes", "off"]) expect(programCatalogCacheEnabled({ AI_CACHE_PROGRAM_CATALOG: v })).toBe(false);
    for (const v of ["on", " ON "]) expect(programCatalogCacheEnabled({ AI_CACHE_PROGRAM_CATALOG: v })).toBe(true);
  });

  it("gives the 1-hour cache to the larger models only; the everyday model always keeps 5 minutes", () => {
    const on = { AI_CACHE_LARGER_MODEL_TTL: "1h" };
    expect(cacheTtlFor(HAIKU, on)).toBe("5m");
    expect(cacheTtlFor(SONNET, on)).toBe("1h");
    expect(cacheTtlFor(OPUS, on)).toBe("1h");
    expect(cacheTtlFor(SONNET, {})).toBe("5m");
    // The everyday model is whatever the coach's fast tier is configured to.
    expect(cacheTtlFor(SONNET, { ...on, COACH_MODEL_FAST: SONNET })).toBe("5m");
    expect(cacheTtlFor(HAIKU, { ...on, COACH_MODEL_FAST: SONNET })).toBe("1h");
  });

  it("writes the 5-minute mark exactly as before (no ttl field) and the 1-hour mark with ttl", () => {
    expect(cacheControl("5m")).toEqual({ type: "ephemeral" });
    expect(Object.keys(cacheControl("5m"))).toEqual(["type"]);
    expect(cacheControl("1h")).toEqual({ type: "ephemeral", ttl: "1h" });
  });
});

describe("the coach's system blocks", () => {
  const contextText = "Athlete: Sam, 82 kg, squat 140 kg, prefers mornings.";
  const planText = "PLAN INSTRUCTIONS\n\nExercise catalog (slug | name | equipment | difficulty):\nback-squat | Back squat | equipment: barbell | intermediate";

  it("marks the shared blocks for 1 hour when asked, and never marks the member's block", () => {
    const blocks = buildSystemBlocks({ contextText, cacheTtl: "1h" });
    expect(blocks[0]).toEqual({ type: "text", text: COACH_STATIC_PROMPT, cache_control: { type: "ephemeral", ttl: "1h" } });
    expect(blocks[1]).toEqual({ type: "text", text: CHRISTIAN_IDENTITY_INSTRUCTIONS, cache_control: { type: "ephemeral", ttl: "1h" } });
    expect(blocks[2]!.cache_control).toBeUndefined();
    expect(blocks[2]!.text).toContain(contextText);
    expect(buildSystemBlocks({ contextText })).toEqual(buildSystemBlocks({ contextText, cacheTtl: "5m" }));
  });

  it("catalog cache off: the plan block follows the member's block, uncached, exactly as before", () => {
    const system = buildSystemBlocks({ contextText });
    const blocks = buildPlanSystemBlocks(system, planText, { cacheCatalog: false });
    expect(blocks).toEqual([...system, { type: "text", text: planText }]);
    expect(buildPlanSystemBlocks(system, planText, { cacheCatalog: false, cacheTtl: "1h" })).toEqual(blocks);
  });

  it("catalog cache on: the plan block joins the shared prefix, and the member's block stays last and uncached", () => {
    for (const ttl of ["5m", "1h"] as const) {
      const system = buildSystemBlocks({ contextText, cacheTtl: ttl });
      const blocks = buildPlanSystemBlocks(system, planText, { cacheCatalog: true, cacheTtl: ttl });
      expect(blocks.map((b) => b.text)).toEqual([COACH_STATIC_PROMPT, CHRISTIAN_IDENTITY_INSTRUCTIONS, planText, system[2]!.text]);
      expect(blocks[2]!.cache_control).toEqual(cacheControl(ttl));
      expect(blocks[3]!.cache_control).toBeUndefined();
      // Privacy: nothing before or at a cache mark holds the member's data.
      const lastMark = blocks.map((b) => Boolean(b.cache_control)).lastIndexOf(true);
      for (const b of blocks.slice(0, lastMark + 1)) expect(b.text).not.toContain(contextText);
      // Every mark has the same time-to-live (a longer one must never follow a shorter one) and there are at most 4.
      const marks = blocks.filter((b) => b.cache_control).map((b) => JSON.stringify(b.cache_control));
      expect(new Set(marks).size).toBe(1);
      expect(marks.length).toBeLessThanOrEqual(4);
    }
  });

  it("the plan block is the same text the draft has always sent (instructions moved unchanged into prompt.ts)", () => {
    expect(catalogLine({ slug: "back-squat", name: "Back squat", equipment: ["barbell", "rack"], difficulty: "intermediate", is_timed: false })).toBe("back-squat | Back squat | equipment: barbell/rack | intermediate");
    expect(catalogLine({ slug: "plank", name: "Plank", equipment: ["bodyweight"], difficulty: "beginner", is_timed: true })).toBe("plank | Plank | equipment: bodyweight | beginner | timed");
    expect(catalogLine({ slug: "plank", name: "Plank", equipment: ["bodyweight"], difficulty: "beginner", is_timed: null })).toBe("plank | Plank | equipment: bodyweight | beginner");
    expect(planBlockText(["a", "b"])).toBe(`${PLAN_INSTRUCTIONS}\n\nExercise catalog (slug | name | equipment | difficulty):\na\nb`);
    expect(PLAN_INSTRUCTIONS.startsWith("Plan mode: create a training plan for this athlete as structured output.\nRules:\n")).toBe(true);
    expect(PLAN_INSTRUCTIONS).toMatch(/Remind the athlete they can skip anything that causes pain\.$/);
    expect(readFileSync("src/server/services/ai-coach.ts", "utf8")).not.toMatch(/const PLAN_INSTRUCTIONS/);
  });

  it("the coach service wires the settings in: the model's time-to-live, the catalog setting, a fixed catalog order and 1-hour pricing", () => {
    const src = readFileSync("src/server/services/ai-coach.ts", "utf8");
    expect(src).toMatch(/const cacheTtl = cacheTtlFor\(model\);/);
    expect(src).toMatch(/buildSystemBlocks\(\{\s*cacheTtl,/);
    expect(src).toMatch(/buildPlanSystemBlocks\(system, planBlockText\(catalog\), \{ cacheCatalog: programCatalogCacheEnabled\(\), cacheTtl \}\)/);
    expect(src).toMatch(/\.from\("exercises"\)\.select\("slug, name, equipment, difficulty, is_timed"\)\.eq\("is_published", true\)\.order\("slug"\)/);
    expect(src).toMatch(/const catalog = \(exRows \?\? \[\]\)\.map\(\(e\) => catalogLine\(e as CatalogRow\)\);/);
    expect(src).toMatch(/turnUsage = tokenUsage\(res\.usage, cacheTtl\);/);
    expect(src).toMatch(/const roundUsage = tokenUsage\(message\.usage, params\.cacheTtl\);/);
    expect(src).toMatch(/const failed = receivedUsage\(stream\.currentMessage, params\.cacheTtl\);/);
    expect(src).toMatch(/runChatLoop\(\{[^}]*cacheTtl \}\)/);
  });
});

describe("pricing a 1-hour cache write", () => {
  it("charges 2× the input price for 1-hour writes and 1.25× for 5-minute ones", () => {
    const M = 1_000_000;
    expect(costMicros(SONNET, { input: 0, cacheWrite: M, cacheRead: 0, output: 0 })).toBe(2_500_000);
    expect(costMicros(SONNET, { input: 0, cacheWrite: M, cacheWrite1h: M, cacheRead: 0, output: 0 })).toBe(4_000_000);
    expect(costMicros(HAIKU, { input: 0, cacheWrite: M, cacheWrite1h: M, cacheRead: 0, output: 0 })).toBe(200_000);
    expect(costMicros(OPUS, { input: 0, cacheWrite: M, cacheWrite1h: M, cacheRead: 0, output: 0 })).toBe(8_000_000);
    // A mix: 600 at the 5-minute price, 400 at the 1-hour price.
    expect(costMicros(SONNET, { input: 0, cacheWrite: 1000, cacheWrite1h: 400, cacheRead: 0, output: 0 })).toBe(600 * 2.5 + 400 * 4);
    // The 1-hour part can never exceed the writes reported.
    expect(costMicros(SONNET, { input: 0, cacheWrite: 100, cacheWrite1h: 5000, cacheRead: 0, output: 0 })).toBe(400);
  });

  it("reads the provider's split when it is given, and otherwise counts the request's own time-to-live", () => {
    const split = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 1000, cache_creation: { ephemeral_5m_input_tokens: 600, ephemeral_1h_input_tokens: 400 } };
    expect(tokenUsage(split)).toEqual({ input: 10, cacheWrite: 1000, cacheWrite1h: 400, cacheRead: 0, output: 5 });
    expect(tokenUsage(split, "1h")).toEqual({ input: 10, cacheWrite: 1000, cacheWrite1h: 400, cacheRead: 0, output: 5 });
    const reportedNone = { ...split, cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 0 } };
    expect(tokenUsage(reportedNone, "1h")).toEqual({ input: 10, cacheWrite: 1000, cacheRead: 0, output: 5 });
    const noSplit = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 1000 };
    expect(tokenUsage(noSplit)).toEqual({ input: 10, cacheWrite: 1000, cacheRead: 0, output: 5 });
    expect(tokenUsage(noSplit, "1h")).toEqual({ input: 10, cacheWrite: 1000, cacheWrite1h: 1000, cacheRead: 0, output: 5 });
    expect(receivedUsage({ usage: noSplit, content: [] }, "1h").cacheWrite1h).toBe(1000);
    expect(receivedUsage({ usage: noSplit, content: [] }).cacheWrite1h).toBeUndefined();
  });

  it("adds the 1-hour part across rounds, and leaves it out when there is none", () => {
    const a = { input: 1, cacheWrite: 100, cacheWrite1h: 100, cacheRead: 0, output: 1 };
    const b = { input: 1, cacheWrite: 0, cacheRead: 100, output: 1 };
    expect(addUsage(a, b)).toEqual({ input: 2, cacheWrite: 100, cacheWrite1h: 100, cacheRead: 100, output: 2 });
    expect(addUsage(b, b)).toEqual({ input: 2, cacheWrite: 0, cacheRead: 200, output: 2 });
  });

  it("the evaluation prices it the same way, and its budget reserves the dearer write for a request that asks for it", () => {
    expect(costUsd(SONNET, { cache_creation_input_tokens: 1_000_000 })).toBeCloseTo(2.5, 10);
    expect(costUsd(SONNET, { cache_creation_input_tokens: 1_000_000, cache_creation: { ephemeral_1h_input_tokens: 1_000_000 } })).toBeCloseTo(4, 10);
    expect(costUsd(HAIKU, { cache_creation_input_tokens: 50_000, cache_creation: { ephemeral_1h_input_tokens: 50_000 } })).toBeCloseTo((50_000 * 0.2) / 1_000_000, 10);
    // Above the everyday model's long-context threshold (100,000 tokens) its 1-hour write is $1 a million.
    expect(costUsd(HAIKU, { cache_creation_input_tokens: 200_000, cache_creation: { ephemeral_1h_input_tokens: 200_000 } })).toBeCloseTo(0.2, 10);
    expect(worstCaseUsd(SONNET, 30_000, 1000, true)).toBeCloseTo((10_000 * 4 + 1000 * 10) / 1_000_000, 10);
    expect(worstCaseUsd(SONNET, 30_000, 1000)).toBeCloseTo((10_000 * 2.5 + 1000 * 10) / 1_000_000, 10);
    const body = (ttl?: string) => JSON.stringify({ model: SONNET, system: [{ type: "text", text: "S", cache_control: ttl ? { type: "ephemeral", ttl } : { type: "ephemeral" } }], messages: [{ role: "user", content: 'my text says "ttl": "1h"' }] });
    expect(asksForOneHourCache(body("1h"))).toBe(true);
    expect(asksForOneHourCache(body())).toBe(false);
    expect(asksForOneHourCache(body("5m"))).toBe(false);
  });

  it("the cost model's figures with the settings on: dearer when cold, the same or cheaper when warm", () => {
    expect(chatTurnCost("smart", false)).toBeCloseTo(chatTurnCost("smart", false, undefined, "5m"), 12);
    expect(chatTurnCost("smart", false, undefined, "1h") - chatTurnCost("smart", false)).toBeCloseTo((PREFIX.chat * (4 - 2.5)) / 1_000_000, 10);
    expect(chatTurnCost("smart", true, undefined, "1h")).toBeCloseTo(chatTurnCost("smart", true), 12);
    expect(planCost(false, undefined, undefined, { ttl: "1h" }) - planCost(false)).toBeCloseTo((PREFIX.plan * (4 - 2.5)) / 1_000_000, 10);
    // A warm draft reads the catalog (0.05× on the larger model) instead of sending it uncached.
    expect(planCost(true) - planCost(true, undefined, undefined, { catalogCached: true })).toBeCloseTo((MEASURED.planBlockTokens * (2 - 0.1)) / 1_000_000, 10);
    expect(worstChatRequest("smart", "1h")).toBeGreaterThan(worstChatRequest("smart"));
    expect(worstPlanRequest({ ttl: "1h", catalogCached: true })).toBeGreaterThan(worstPlanRequest({ ttl: "1h" }));
    expect(worstPlanRequest({ ttl: "1h" })).toBeGreaterThan(worstPlanRequest());
    expect(worstPlanRequest({})).toBeCloseTo(worstPlanRequest(), 12);
  });
});

describe("the Biblical AI request", () => {
  const GOOD = { title: "God's love", answer: "God loved the world and gave His Son (John 3:16).", scripture: [{ reference: "John 3:16", quote: "For God so loved the world" }] };
  const deps: ValidationDeps = { passageText, verseHasStrong, documents: new Map(), retrieved: ["John 3:16"] };
  const usage = { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 3000, cache_read_input_tokens: 0 };
  function fakeClient() {
    const sent: Record<string, unknown>[] = [];
    const client = {
      messages: {
        create: async (params: Record<string, unknown>) => {
          sent.push(params);
          const structured = Boolean(params.output_config);
          const content = structured ? [{ type: "text", text: JSON.stringify(GOOD) }] : [{ type: "tool_use", id: "t1", name: "submit_study", input: GOOD }];
          return { id: "m", type: "message", role: "assistant", model: params.model, content, stop_reason: structured ? "end_turn" : "tool_use", stop_sequence: null, usage };
        },
      },
    };
    return { client: client as unknown as Anthropic, sent };
  }
  const base = { system: "SYSTEM", messages: [{ role: "user" as const, content: "What does John 3:16 mean?" }], maxTokens: 2800, maxAttempts: 2, validate: (raw: Parameters<typeof validateAnswer>[0]) => validateAnswer(raw, deps, "standard") };
  const systemMark = (sent: Record<string, unknown>[]) => (sent[0]!.system as { cache_control?: unknown }[])[0]!.cache_control;

  it("off by default: the instructions keep the 5-minute mark on both models", async () => {
    for (const model of [SONNET, HAIKU]) {
      const { client, sent } = fakeClient();
      const r = await runAnswerLoop({ ...base, client, model });
      expect(r.validated).not.toBeNull();
      expect(systemMark(sent)).toEqual({ type: "ephemeral" });
      expect(r.costMicros).toBe(costMicros(model, tokenUsage(usage)));
    }
  });

  it("switched on: the larger model's instructions are cached for 1 hour and its writes priced at 2×; the everyday model is unchanged", async () => {
    vi.stubEnv("AI_CACHE_LARGER_MODEL_TTL", "1h");
    const larger = fakeClient();
    const r = await runAnswerLoop({ ...base, client: larger.client, model: SONNET });
    expect(systemMark(larger.sent)).toEqual({ type: "ephemeral", ttl: "1h" });
    expect(r.costMicros).toBe(costMicros(SONNET, tokenUsage(usage, "1h")));
    expect(r.costMicros - costMicros(SONNET, tokenUsage(usage))).toBe(3000 * (4 - 2.5));
    const everyday = fakeClient();
    const e = await runAnswerLoop({ ...base, client: everyday.client, model: HAIKU });
    expect(systemMark(everyday.sent)).toEqual({ type: "ephemeral" });
    expect(e.costMicros).toBe(costMicros(HAIKU, tokenUsage(usage)));
  });
});

describe("the Stage B cache check (scripts/eval/phase5-cache-check.ts; run live only with an approved cap)", () => {
  const cases = cacheCases("run1234", {});
  type Block = { type: string; text: string; cache_control?: { type: string; ttl?: string } };

  it("builds the four cases the settings touch, on the right models and time-to-live", () => {
    expect(cases.map((c) => [c.name, c.model, c.ttl])).toEqual([
      ["coach-chat-larger-1h", SONNET, "1h"],
      ["coach-draft-larger-1h-catalog", SONNET, "1h"],
      ["biblical-deep-larger-1h", SONNET, "1h"],
      ["coach-chat-everyday-5m", HAIKU, "5m"],
    ]);
    for (const c of cases) {
      const raw = JSON.stringify(c.body(0));
      expect(asksForOneHourCache(raw)).toBe(c.ttl === "1h");
    }
  });

  it("keeps each member's text out of the cached part, and differs between the two requests only after the last mark", () => {
    for (const c of cases) {
      for (const m of [0, 1] as const) {
        const system = c.body(m).system as Block[];
        expect(system[0]!.text).toBe("Cache check run run1234.");
        const lastMark = system.map((b) => Boolean(b.cache_control)).lastIndexOf(true);
        expect(lastMark).toBeGreaterThan(0);
        for (const b of system.slice(0, lastMark + 1)) for (const other of MEMBERS) expect(b.text).not.toContain(other.context);
        const marks = new Set(system.filter((b) => b.cache_control).map((b) => b.cache_control!.ttl ?? "5m"));
        expect([...marks]).toEqual([c.ttl]);
      }
      const a = c.body(0).system as Block[];
      const b = c.body(1).system as Block[];
      const lastMark = a.map((x) => Boolean(x.cache_control)).lastIndexOf(true);
      expect(JSON.stringify(a.slice(0, lastMark + 1))).toBe(JSON.stringify(b.slice(0, lastMark + 1)));
      expect(JSON.stringify(c.body(0).tools ?? null)).toBe(JSON.stringify(c.body(1).tools ?? null));
    }
  });

  it("the draft case caches the instructions and the whole published catalog, before the member's block", () => {
    const system = cases[1]!.body(0).system as Block[];
    const plan = system.find((b) => b.text.startsWith(PLAN_INSTRUCTIONS))!;
    expect(plan.cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
    expect(system.indexOf(plan)).toBeLessThan(system.findIndex((b) => b.text.includes(MEMBERS[0].context)));
    const catalog = seedCatalog();
    expect(catalog).toHaveLength(EXERCISES.filter((e) => !RETIRED_EXERCISE_SLUGS.has(e.slug)).length);
    expect([...catalog].sort()).toEqual(catalog);
    expect(plan.text).toBe(planBlockText(catalog));
  });

  it("passes only when the first request writes everything at the asked time-to-live and the second reads exactly that", () => {
    const write = (n: number, ttl: "5m" | "1h") => ({ input_tokens: 50, output_tokens: 16, cache_read_input_tokens: 0, cache_creation_input_tokens: n, cache_creation: { ephemeral_5m_input_tokens: ttl === "5m" ? n : 0, ephemeral_1h_input_tokens: ttl === "1h" ? n : 0 } });
    const read = (n: number) => ({ input_tokens: 50, output_tokens: 16, cache_read_input_tokens: n, cache_creation_input_tokens: 0, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 } });
    expect(judgePair("1h", write(1000, "1h"), read(1000))).toMatchObject({ passed: true, problems: [] });
    expect(judgePair("5m", write(1000, "5m"), read(1000)).passed).toBe(true);
    expect(judgePair("1h", write(1000, "5m"), read(1000)).problems.join()).toMatch(/not all 1-hour writes/);
    expect(judgePair("1h", read(1000), read(1000)).problems.join()).toMatch(/did not start cold/);
    expect(judgePair("1h", write(1000, "1h"), read(900)).problems.join()).toMatch(/read 900 tokens, not the 1000/);
    expect(judgePair("1h", write(1000, "1h"), { ...read(1000), cache_creation_input_tokens: 40 }).problems.join()).toMatch(/part of the member's request was cached/);
    const { cache_creation: _omit, ...noSplit } = write(1000, "1h");
    expect(judgePair("1h", noSplit, read(1000)).problems.join()).toMatch(/no split of the writes/);
  });
});
