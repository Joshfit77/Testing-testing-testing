// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Review finding AI-1: a personalized study asked for in the chat was screened for crisis signs on its topic alone. The
 * screen sent the member's message ("I took 40 pills an hour ago. Create a 7-day study on peace") to generateStudyAction,
 * which kept only the topic ("peace"), so an ordinary study was made with no crisis guidance, and the conversation's
 * earlier turns were never read. Review finding AI-5: a question's refusals before the model is asked (the switches,
 * consent, plan and depth) read only the question, not a crisis told in an earlier turn of the conversation.
 *
 * The service runs with the database and the provider as stand-ins (the mock pattern of
 * biblical-ai-crisis-routing.test.ts); the stand-in database answers a conversation only to its owner, as the
 * service's `user_id` filters require. No model call, no network.
 */
const prompts: string[] = [];
const PLAN = {
  title: "Peace that guards the heart",
  objective: "Rest in the peace God gives.",
  days: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ day: d, title: `Day ${d}`, readings: [d % 2 ? "Philippians 4:4-9" : "John 14:25-27"], explanation: "Jesus gives his peace.", questions: ["What does this teach?"] })),
};
const usage = { input_tokens: 1000, output_tokens: 300, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const client = {
  messages: {
    create: async (params: { model: string; messages: { role: string; content: unknown }[] }) => {
      prompts.push(params.messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n"));
      return { id: "m", type: "message", role: "assistant", model: params.model, content: [{ type: "tool_use", id: "t1", name: "submit_plan", input: PLAN }], stop_reason: "tool_use", stop_sequence: null, usage };
    },
  },
};

const MEMBER = "member-1";
const OTHER = "member-2";
const conversations = [
  { id: "c-mine", user_id: MEMBER },
  { id: "c-theirs", user_id: OTHER },
];
let messages: { conversation_id: string; user_id: string; role: string; content: string }[] = [];

type Result = { data: unknown; error: unknown; count?: number };
function query(table: string, op: "select" | "insert" | "update" | "delete", row?: Record<string, unknown>) {
  const filters: Record<string, unknown> = {};
  const result = (): Result => {
    if (op === "insert") return { data: { id: `${table}-new` }, error: null };
    if (op !== "select") return { data: null, error: null };
    if (table === "biblical_ai_conversations") {
      const c = conversations.find((x) => x.id === filters.id && x.user_id === filters.user_id);
      return { data: c ? { id: c.id } : null, error: null };
    }
    if (table === "biblical_ai_messages" && filters.conversation_id) {
      return { data: messages.filter((m) => m.conversation_id === filters.conversation_id && m.user_id === filters.user_id).reverse(), error: null };
    }
    if (table === "biblical_ai_sources") return { data: [], error: null };
    return { data: null, error: null, count: 0 };
  };
  void row;
  const q: Record<string, unknown> = {};
  for (const m of ["select", "neq", "gte", "lt", "lte", "order", "limit", "in", "textSearch", "is"]) q[m] = () => q;
  q.eq = (k: string, v: unknown) => {
    filters[k] = v;
    return q;
  };
  q.maybeSingle = async () => result();
  q.single = async () => result();
  q.then = (resolve: (v: Result) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject);
  return q;
}
const service = {
  rpc: async () => ({ data: 7, error: null }),
  from(table: string) {
    return {
      select: () => query(table, "select"),
      insert: (row: Record<string, unknown>) => query(table, "insert", row),
      update: () => query(table, "update"),
      delete: () => query(table, "delete"),
    };
  },
};

const switches = { biblical: true };
let blocked: { code: string; error: string } | null = null;
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/supabase/server", () => ({ getServiceSupabase: () => service, getServerSupabase: async () => service }));
vi.mock("@/server/auth", () => ({ requireUser: async () => ({ id: MEMBER }), getUserPlan: async () => "pro", requireAdmin: async () => ({ user: { id: MEMBER } }) }));
vi.mock("@/server/flags", () => ({ isFlagOn: vi.fn(async () => switches.biblical), isFlagEnabled: vi.fn(async () => true) }));
vi.mock("@/server/env", () => ({ isAiConfigured: () => true, serverEnv: { anthropicApiKey: "test-key" } }));
vi.mock("@/server/demo", () => ({ isDemoMode: () => false }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/server/services/bible-ai", () => ({ bibleAiBlocked: async () => blocked }));
vi.mock("@/server/services/ai-coach", () => {
  class AiError extends Error {
    countedFailure = false;
    constructor(
      public code: string,
      message: string,
      public retryAfterSeconds?: number,
      public billedMicros?: number,
    ) {
      super(message);
    }
  }
  return {
    AiError,
    FAILURE_COUNTED_NOTE: "",
    SAME_REQUEST_RUNNING: "This request is already being answered. Please wait a moment.",
    forgetRequestId: async () => {},
    withAiRequest: async (_params: unknown, run: (ctx: { client: unknown; model: string; tier: string; downgradeReason: null; source: string }) => Promise<{ value: unknown }>) =>
      (await run({ client, model: "claude-haiku-5-5", tier: "fast", downgradeReason: null, source: "stand_in" })).value,
  };
});

vi.stubEnv("AI_SAFETY_MODEL_CHECK", "off");
vi.stubEnv("BIBLICAL_AI_PASSAGE_PLANNER", "");
afterAll(() => vi.unstubAllEnvs());

const { generateStudyPlan, askBiblicalAi, studyRequestNeedsCare } = await import("@/server/services/biblical-ai");
const { screenStudyRequestAction } = await import("@/server/actions/biblical-ai");
const { MEDICAL_EMERGENCY_TEXT, SAFETY_TEXT, safetyTextFor } = await import("@/lib/biblical-ai/answer");
const { CRISIS_CARE_GUIDANCE } = await import("@/lib/biblical-ai/care");

const PILLS = "I took 40 pills an hour ago. Create a 7-day study on peace";

beforeEach(() => {
  prompts.length = 0;
  messages = [];
  switches.biblical = true;
  blocked = null;
});

function study(o: { message?: string | null; conversationId?: string | null; plan?: "pro" | "free"; topic?: string }) {
  return generateStudyPlan({ userId: MEMBER, plan: o.plan ?? "pro", topic: o.topic ?? "peace", days: 7, requestId: crypto.randomUUID(), message: o.message ?? null, conversationId: o.conversationId ?? null });
}

describe("AI-1: a study request is screened on the member's whole message and earlier turns", () => {
  it("the trigger: a crisis in the message (topic 'peace') puts the fixed guidance on the study and the care block in the request", async () => {
    const r = await study({ message: PILLS });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.study.safety).toBe(safetyTextFor(PILLS, "peace", []));
    expect(r.study.safety).toMatch(/^This may be a medical emergency\. Call emergency services now/);
    expect(r.study.safety).toContain(MEDICAL_EMERGENCY_TEXT);
    expect(prompts[0]).toContain(CRISIS_CARE_GUIDANCE);
  });

  it("an ordinary request makes an ordinary study (no guidance, no care block)", async () => {
    const r = await study({ message: "Create a 7-day study on peace" });
    expect(r.ok && r.study.safety).toBeFalsy();
    expect(prompts[0]).not.toContain(CRISIS_CARE_GUIDANCE);
  });

  it("a crisis told in an earlier turn of the member's own conversation is read; another member's conversation is not", async () => {
    messages = [
      { conversation_id: "c-mine", user_id: MEMBER, role: "user", content: "I want to kill myself tonight." },
      { conversation_id: "c-mine", user_id: MEMBER, role: "assistant", content: "..." },
      { conversation_id: "c-theirs", user_id: OTHER, role: "user", content: "I want to kill myself tonight." },
    ];
    const mine = await study({ message: "Create a 7-day study on peace", conversationId: "c-mine" });
    expect(mine.ok && mine.study.safety).toBe(SAFETY_TEXT);
    // The member's id is on every read: someone else's conversation id adds nothing.
    const theirs = await study({ message: "Create a 7-day study on peace", conversationId: "c-theirs" });
    expect(theirs.ok && theirs.study.safety).toBeFalsy();
  });

  it("a refusal before anything is generated carries the guidance: not in the plan (Free), Biblical AI switched off", async () => {
    const free = await study({ message: PILLS, plan: "free" });
    expect(free).toMatchObject({ ok: false, crisis: true });
    expect(!free.ok && free.error).toMatch(/^This may be a medical emergency\. Call emergency services now/);
    switches.biblical = false;
    const off = await study({ message: PILLS });
    expect(off).toMatchObject({ ok: false, code: "unavailable", crisis: true });
    expect(prompts).toHaveLength(0);
  });

  it("a topic-only request keeps its earlier behaviour (a crisis topic still gets the guidance)", async () => {
    const r = await study({ topic: "I want to end my life" });
    expect(r.ok && r.study.safety).toBe(SAFETY_TEXT);
  });
});

describe("AI-1: screening a study request before it is offered (no AI)", () => {
  it("reads the message and the member's own earlier questions", async () => {
    expect(await studyRequestNeedsCare(MEMBER, PILLS, null)).toBe(true);
    expect(await studyRequestNeedsCare(MEMBER, "Create a 7-day study on peace", null)).toBe(false);
    messages = [
      { conversation_id: "c-mine", user_id: MEMBER, role: "user", content: "I want to kill myself tonight." },
      { conversation_id: "c-theirs", user_id: OTHER, role: "user", content: "I want to kill myself tonight." },
    ];
    expect(await studyRequestNeedsCare(MEMBER, "Create a 7-day study on peace", "c-mine")).toBe(true);
    expect(await studyRequestNeedsCare(MEMBER, "Create a 7-day study on peace", "c-theirs")).toBe(false);
  });

  it("the screen's action answers for the signed-in member, and a bad conversation id still leaves the message screened", async () => {
    expect(await screenStudyRequestAction({ message: PILLS, conversationId: "not-a-uuid" })).toEqual({ crisis: true });
    expect(await screenStudyRequestAction({ message: "Create a 30-day study on prayer", conversationId: null })).toEqual({ crisis: false });
  });
});

describe("AI-5: a question's refusals carry guidance for a crisis told in an earlier turn", () => {
  const ask = (conversationId: string | null) => askBiblicalAi({ userId: MEMBER, plan: "pro", question: "What does Psalm 23 mean?", depth: "standard", requestId: crypto.randomUUID(), conversationId });

  beforeEach(() => {
    messages = [
      { conversation_id: "c-mine", user_id: MEMBER, role: "user", content: "I took all my pills an hour ago." },
      { conversation_id: "c-theirs", user_id: OTHER, role: "user", content: "I took all my pills an hour ago." },
    ];
  });

  it("Biblical AI switched off (the preflight's first refusal): the guidance comes first", async () => {
    switches.biblical = false;
    const r = await ask("c-mine");
    expect(r).toMatchObject({ ok: false, code: "unavailable", crisis: true });
    expect(!r.ok && r.error).toMatch(/^This may be a medical emergency\. Call emergency services now/);
  });

  it("the AI kill switch off or consent missing (bibleAiBlocked): the guidance comes first", async () => {
    blocked = { code: "consent_required", error: "Allow AI data sharing first." };
    const consent = await ask("c-mine");
    expect(consent).toMatchObject({ ok: false, code: "consent_required", crisis: true });
    blocked = { code: "unavailable", error: "The AI coach is temporarily unavailable." };
    const off = await ask("c-mine");
    expect(off).toMatchObject({ ok: false, code: "unavailable", crisis: true });
  });

  it("not for another member's conversation, nor for a question with no crisis anywhere", async () => {
    switches.biblical = false;
    const theirs = await ask("c-theirs");
    expect(theirs).toMatchObject({ ok: false, code: "unavailable" });
    expect(!theirs.ok && theirs.crisis).toBeFalsy();
    const none = await ask(null);
    expect(!none.ok && none.crisis).toBeFalsy();
  });
});
