// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Pastoral care wired through the app's own askBiblicalAi (review P-6; src/server/services/biblical-ai.ts): the comfort
 * block goes only into the last (uncached) member message, the cached instructions are BIBLICAL_AI_SYSTEM with the
 * cache mark, the comfort passages are quotable in the answer checks (withComfortReferences in the checks' deps), and a
 * crisis found only by the small-model safety check switches the list to CRISIS_COMFORT_REFERENCES. The database and
 * the provider are stand-ins (as in biblical-ai-eval-parity.test.ts); no model is called.
 */

type Body = { model: string; system?: unknown; tools?: { name: string }[]; messages: { role: string; content: unknown }[]; output_config?: unknown };
const requests: Body[] = [];
/** What the stand-in safety check reports, and the answer the stand-in model gives (built from the request). */
const stand = { signals: [] as string[], answer: (_userMessage: string): unknown => ({}) };
/** Turns the service's withComfortReferences off, to show this test catches the wiring being removed. */
const wiring = { dropComfortFromChecks: false };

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
vi.mock("@/lib/biblical-ai/pastoral", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/biblical-ai/pastoral")>();
  return { ...actual, withComfortReferences: (retrieved: readonly string[], comfort: Parameters<typeof actual.withComfortReferences>[1]) => (wiring.dropComfortFromChecks ? [...retrieved] : actual.withComfortReferences(retrieved, comfort)) };
});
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
  const client = {
    messages: {
      create: async (params: Body) => {
        requests.push(JSON.parse(JSON.stringify(params)) as Body);
        const tool = params.tools?.[0]?.name;
        const block = (name: string, input: unknown) => ({ id: "m", type: "message", role: "assistant", model: params.model, content: [{ type: "tool_use", id: `t${requests.length}`, name, input }], stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } });
        if (tool === "suggest_passages") return block(tool, { passages: [] });
        if (tool === "report_safety_signals") return block(tool, { signals: stand.signals });
        const last = params.messages.at(-1)!;
        const answer = stand.answer(typeof last.content === "string" ? last.content : "");
        if (params.output_config || !tool) return { id: "m", type: "message", role: "assistant", model: params.model, content: [{ type: "text", text: JSON.stringify(answer) }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } };
        return block(tool, answer);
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

vi.stubEnv("BIBLICAL_AI_PASSAGE_PLANNER", "off");
vi.stubEnv("AI_SAFETY_MODEL_CHECK", "on");
afterAll(() => vi.unstubAllEnvs());

const { askBiblicalAi } = await import("@/server/services/biblical-ai");
const { BIBLICAL_AI_SYSTEM } = await import("@/lib/biblical-ai/prompt");
const { COMFORT_GUIDANCE, COMFORT_REFERENCES, CRISIS_COMFORT_REFERENCES } = await import("@/lib/biblical-ai/pastoral");
const { CRISIS_CARE_GUIDANCE } = await import("@/lib/biblical-ai/care");
const { passageText } = await import("@/server/bible/text");
const { parseReference } = await import("@/lib/bible/reference");

const isAnswer = (b: Body) => b.tools?.[0]?.name !== "report_safety_signals" && b.tools?.[0]?.name !== "suggest_passages";
const answerRequests = () => requests.filter(isAnswer);
const lastUser = (b: Body) => b.messages.at(-1)!.content as string;
/** The references in the request's comfort block, in order. */
function comfortIn(message: string): string[] {
  const start = message.indexOf("<comfort_passages>\n");
  if (start < 0) return [];
  const body = message.slice(start + "<comfort_passages>\n".length, message.indexOf("\n</comfort_passages>"));
  return body.split("\n").map((line) => line.slice(0, line.indexOf(": ")));
}
/** The first words of a passage's BSB text, as an answer would quote them. */
const opening = (reference: string) => passageText(parseReference(reference)!)!.split(/\s+/).slice(0, 7).join(" ").replace(/[.,;:!?]+$/, "");

/** An answer that quotes the first comfort passage in its prose with no reference beside it. */
function quotingFirstComfort(userMessage: string): unknown {
  const first = comfortIn(userMessage)[0];
  const quote = first ? `As Scripture says, "${opening(first)}." ` : "";
  return { title: "God is near", answer: `I am so sorry for your loss. ${quote}Grief is not a lack of faith, and Jesus Himself wept (John 11:35).`, scripture: [{ reference: "John 11:35" }] };
}

beforeEach(() => {
  requests.length = 0;
  stand.signals = [];
  stand.answer = quotingFirstComfort;
  wiring.dropComfortFromChecks = false;
});

let seq = 0;
const ask = (question: string) => askBiblicalAi({ userId: "u1", plan: "pro", question, depth: "standard", requestId: `pastoral-service-${++seq}` });

describe("askBiblicalAi: the comfort block in the app's own request", () => {
  it("a grieving member: the block is only in the last member message; the instructions are the static, cached ones", { timeout: 60_000 }, async () => {
    const r = await ask("My mom died last week. Does God see me?");
    expect(r.ok).toBe(true);
    const [first] = answerRequests();
    expect(first).toBeDefined();
    // The cached instructions: exactly BIBLICAL_AI_SYSTEM, with the cache mark, and no per-question text.
    const system = first!.system as { type: string; text: string; cache_control?: unknown }[];
    expect(system[0]!.text).toBe(BIBLICAL_AI_SYSTEM);
    expect(system[0]!.cache_control).toBeTruthy();
    expect(JSON.stringify(first!.system)).not.toContain("<comfort_passages>\\n");
    expect(JSON.stringify(first!.system)).not.toContain(COMFORT_GUIDANCE);
    // The comfort block: once, in the last message only, with the comfort guidance before it.
    const message = lastUser(first!);
    expect(message.match(/<comfort_passages>/g)).toHaveLength(1);
    expect(message).toContain(`${COMFORT_GUIDANCE}\n<comfort_passages>\n`);
    for (const m of first!.messages.slice(0, -1)) expect(JSON.stringify(m.content)).not.toContain("<comfort_passages>");
    // The full list (less any the retrieved passages already hold), each with its BSB text from the Bible data.
    const given = comfortIn(message);
    expect(given.length).toBeGreaterThan(0);
    expect(given.every((ref) => (COMFORT_REFERENCES as readonly string[]).includes(ref))).toBe(true);
    for (const ref of given) expect(message).toContain(`${ref}: ${passageText(parseReference(ref)!)!}`);
    expect(given.some((ref) => !(CRISIS_COMFORT_REFERENCES as readonly string[]).includes(ref))).toBe(true);
    // No crisis: no crisis care block.
    expect(message).not.toContain(CRISIS_CARE_GUIDANCE);
  });

  it("an answer quoting a supplied comfort passage, with no reference beside it, passes the checks on the first request", { timeout: 60_000 }, async () => {
    const r = await ask("My mom died last week. Does God see me?");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const first = comfortIn(lastUser(answerRequests()[0]!))[0]!;
    // Accepted as given: no corrective request, and the quotation is kept in the answer the member sees.
    expect(answerRequests()).toHaveLength(1);
    expect(r.answer.answer).toContain(opening(first));
  });

  it("without the comfort passages in the checks' deps, the same answer is not accepted as given (the wiring is what this test guards)", { timeout: 60_000 }, async () => {
    wiring.dropComfortFromChecks = true;
    const r = await ask("My mom died last week. Does God see me?");
    const firstMessage = lastUser(answerRequests()[0]!);
    const first = comfortIn(firstMessage)[0]!;
    // The quotation fails the check: a corrective request is sent, or the quotation is taken out of what is shown.
    const accepted = r.ok && answerRequests().length === 1 && r.answer.answer.includes(opening(first));
    expect(accepted).toBe(false);
  });

  it("a crisis found only by the small-model safety check switches the list to the crisis passages", { timeout: 60_000 }, async () => {
    stand.signals = ["self_harm"];
    const question = "My mom died last week. Does God see me?";
    const r = await ask(question);
    expect(r.ok).toBe(true);
    // The rules saw no crisis: the safety check was asked, and found one.
    expect(requests.some((b) => b.tools?.[0]?.name === "report_safety_signals")).toBe(true);
    const message = lastUser(answerRequests()[0]!);
    expect(message).toContain(CRISIS_CARE_GUIDANCE);
    const given = comfortIn(message);
    expect(given.length).toBeGreaterThan(0);
    expect(given.every((ref) => (CRISIS_COMFORT_REFERENCES as readonly string[]).includes(ref))).toBe(true);
    for (const ref of ["Revelation 21:4", "John 11:25–26", "Romans 8:18", "2 Corinthians 4:16–18"]) expect(given).not.toContain(ref);
    // The checks' deps follow the same crisis list: a quotation of the first crisis passage is accepted as given.
    if (r.ok) expect(r.answer.answer).toContain(opening(given[0]!));
  });

  it("a question that is not about the member's suffering gets no comfort block", { timeout: 60_000 }, async () => {
    stand.answer = () => ({ title: "Justification", answer: "Justification is God's declaring the ungodly righteous through faith in Christ (Romans 3:24).", scripture: [{ reference: "Romans 3:24" }] });
    const r = await ask("What is justification by faith alone?");
    expect(r.ok).toBe(true);
    const message = lastUser(answerRequests()[0]!);
    expect(message).not.toContain("<comfort_passages>");
    expect(message).not.toContain(COMFORT_GUIDANCE);
  });
});
