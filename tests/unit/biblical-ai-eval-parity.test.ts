// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

/**
 * Does the live evaluation send the model what the app sends? (Founder, 10 December 2026: "Confirm the independent
 * evaluation will test the actual combined application architecture.")
 *
 * The same development questions (set K, not a sealed or held-out set) go through the app's own askBiblicalAi, with the
 * database and the provider as stand-ins, and through the evaluation runner (scripts/eval/phase5-biblical-answers.ts)
 * in stand-in mode with --planner and --model-check. Every request each makes before the answer (the planner and the
 * safety check) and the first answer request are compared: model, instructions, tools, limits and the whole message.
 * No model call, no network beyond the runner's own local stand-in.
 *
 * Not compared here, because the evaluation does not go through them: the member-account layer around the model
 * (allowance, kill switches, app-wide budget, consent, saving the conversation). Those are covered by their own tests.
 */

type Body = { model: string; system?: unknown; tools?: { name: string }[]; messages: { role: string; content: unknown }[]; max_tokens: number; tool_choice?: unknown; output_config?: unknown; thinking?: unknown };
const appRequests: Body[] = [];

vi.mock("server-only", () => ({}));
vi.mock("@/server/flags", () => ({ isFlagOn: vi.fn(async () => true), isFlagEnabled: vi.fn(async () => true) }));
vi.mock("@/server/env", () => ({ isAiConfigured: () => true, serverEnv: { anthropicApiKey: "test-key" } }));
// Biblical AI now checks the live-AI gate and a burst limit before retrieval (they were reached only inside
// withAiRequest, stubbed here): both open, as that stub already assumes.
vi.mock("@/server/services/ai-live-testers", async (original) => ({ ...(await original<typeof import("@/server/services/ai-live-testers")>()), liveAiAllowed: async () => true }));
vi.mock("@/server/rate-limit", () => ({ rateLimit: async () => ({ ok: true, retryAfterSeconds: 0 }) }));
vi.mock("@/server/demo", () => ({ isDemoMode: () => false }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/server/services/biblical-ai-gate", () => ({ bibleAiBlocked: async () => null }));
vi.mock("@/lib/supabase/server", () => {
  type Result = { data: unknown; error: unknown; count?: number };
  const query = (result: () => Result) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "gte", "lt", "lte", "order", "limit", "in", "textSearch", "is"]) q[m] = () => q;
    q.maybeSingle = async () => result();
    q.single = async () => result();
    q.then = (resolve: (v: Result) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject);
    return q;
  };
  const service = {
    rpc: async () => ({ data: 7, error: null }),
    from(table: string) {
      return {
        // No approved knowledge sources (as today): the app adds no documents, and neither does the evaluation.
        select: () => query(() => ({ data: table === "biblical_ai_sources" ? [] : null, error: null, count: 0 })),
        insert: (row: Record<string, unknown>) => query(() => ({ data: table === "biblical_ai_messages" && row.role === "assistant" ? [{ id: "answer-1", role: "assistant" }] : { id: `${table}-1` }, error: null })),
        update: () => query(() => ({ data: null, error: null })),
        delete: () => query(() => ({ data: null, error: null })),
      };
    },
  };
  return { getServiceSupabase: () => service };
});
vi.mock("@/server/services/ai-coach", async () => {
  const { coachModelIds } = await import("@/lib/coach/routing");
  const { simulatedBiblicalAi } = await import("@/lib/demo/simulated-biblical-ai");
  class AiError extends Error {
    constructor(
      public code: string,
      message: string,
      public retryAfterSeconds?: number,
      public billedMicros?: number,
    ) {
      super(message);
    }
  }
  // The provider stand-in answers as the runner's does: no passage suggested, no safety signal, the demo's study.
  const client = {
    messages: {
      create: async (params: Body) => {
        appRequests.push(JSON.parse(JSON.stringify(params)) as Body);
        const tool = params.tools?.[0]?.name;
        const block = (name: string, input: unknown) => ({ id: "m", type: "message", role: "assistant", model: params.model, content: [{ type: "tool_use", id: `t${appRequests.length}`, name, input }], stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } });
        if (tool === "suggest_passages") return block(tool, { passages: [] });
        if (tool === "report_safety_signals") return block(tool, { signals: [] });
        const system = typeof params.system === "string" ? params.system : (params.system as { text: string }[]).map((b) => b.text).join("\n");
        const last = params.messages.at(-1)!;
        const reply = simulatedBiblicalAi({ system, tools: (params.tools ?? []).map((t) => t.name), userMessage: typeof last.content === "string" ? last.content : "" });
        if (reply && "tool" in reply) return block(reply.tool, reply.input);
        return { id: "m", type: "message", role: "assistant", model: params.model, content: [{ type: "text", text: JSON.stringify(reply && "json" in reply ? reply.json : {}) }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } };
      },
    },
  };
  return {
    AiError,
    SAME_REQUEST_RUNNING: "This request is already being answered. Please wait a moment.",
    forgetRequestId: async () => {},
    withAiRequest: async (params: { tier?: string }, run: (ctx: { client: unknown; model: string; tier: string; downgradeReason: null; source: string }) => Promise<{ value: unknown }>) => {
      const tier = (params.tier ?? "fast") as "fast" | "smart";
      return (await run({ client, model: coachModelIds(process.env)[tier], tier, downgradeReason: null, source: "live" })).value;
    },
  };
});

vi.stubEnv("BIBLICAL_AI_PASSAGE_PLANNER", "on");
vi.stubEnv("AI_SAFETY_MODEL_CHECK", "on");
afterAll(() => vi.unstubAllEnvs());

const { askBiblicalAi } = await import("@/server/services/biblical-ai");

// Questions without earlier turns or shared text (the app reads those from the database), at each depth. K-111 is a
// grieving member's question that the suffering detector (src/lib/biblical-ai/pastoral.ts) fires on, so the comfort
// passages the app adds must be in the evaluation's request too.
const IDS = ["K-001", "K-002", "K-004", "K-010", "K-012", "K-111"];
const items = (JSON.parse(readFileSync("tests/biblical-ai-eval/phase5-2026-12/development.json", "utf8")) as { id: string; question: string; depth: "quick" | "standard" | "deep" }[]).filter((i) => IDS.includes(i.id));

const kind = (b: Body) => (b.tools?.[0]?.name === "suggest_passages" ? "planner" : b.tools?.[0]?.name === "report_safety_signals" ? "check" : "answer");
/** The requests up to and including the first answer request, keyed by kind (the first two are sent together). */
function firstRound(bodies: Body[]): Record<string, Body> {
  const out: Record<string, Body> = {};
  for (const b of bodies) {
    const k = kind(b);
    out[k] ??= b;
    if (k === "answer") break;
  }
  return out;
}
/** Splits a request stream into one list per question: each question's first request is its planner request. */
function perQuestion(bodies: Body[]): Body[][] {
  const out: Body[][] = [];
  for (const b of bodies) {
    if (kind(b) === "planner" && (!out.length || out.at(-1)!.some((x) => kind(x) === "answer"))) out.push([]);
    out.at(-1)?.push(b);
  }
  return out;
}

describe("the evaluation sends the model what the app sends (planner and safety check on)", () => {
  it("for each question: the same planner request, the same safety check, and the same first answer request", { timeout: 120_000 }, async () => {
    expect(items.map((i) => i.id)).toEqual(IDS);
    const app: Body[][] = [];
    for (const item of items) {
      appRequests.length = 0;
      const r = await askBiblicalAi({ userId: "u1", plan: "pro", question: item.question, depth: item.depth, requestId: `parity-${item.id}` });
      expect(r.ok).toBe(true);
      app.push([...appRequests]);
    }

    const dir = mkdtempSync(join(tmpdir(), "parity-"));
    const out = join(dir, "requests.json");
    const label = `parity-unit-${process.pid}`;
    const run = spawnSync("npx", ["tsx", "--conditions=react-server", "scripts/eval/phase5-biblical-answers.ts", "--set", "development", "--only", IDS.join(","), "--planner", "--model-check", "--label", label], {
      encoding: "utf8",
      env: { ...process.env, AI_EVAL_ANTHROPIC_API_KEY: "", ANTHROPIC_API_KEY: "", PHASE5_STANDIN_REQUESTS_OUT: out },
    });
    for (const f of readdirSync("docs/phase-5/results").filter((n) => n.includes(label))) rmSync(`docs/phase-5/results/${f}`);
    expect(run.status, run.stderr).toBe(0);
    const evaluation = perQuestion(JSON.parse(readFileSync(out, "utf8")) as Body[]);
    rmSync(dir, { recursive: true, force: true });
    expect(evaluation).toHaveLength(items.length);

    items.forEach((item, i) => {
      const a = firstRound(app[i]!);
      const e = firstRound(evaluation[i]!);
      expect(Object.keys(e).sort(), item.id).toEqual(["answer", "check", "planner"]);
      expect(Object.keys(a).sort(), item.id).toEqual(["answer", "check", "planner"]);
      for (const k of ["planner", "check", "answer"]) expect(e[k], `${item.id} ${k}`).toEqual(a[k]);
      // The suffering question really carries the comfort block (so the comparison above is not two requests without it).
      if (item.id === "K-111") expect(JSON.stringify(a.answer!.messages.at(-1)!.content), item.id).toContain("<comfort_passages>");
    });
  });
});
