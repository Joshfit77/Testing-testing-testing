// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Owner instruction, 12 December 2026: for a crisis-related study request, the immediate safety guidance comes first
 * and the study is not generated during an ACUTE crisis. A study request is set aside (the fixed guidance, safetyTextFor
 * as for a question, and a gentle line that the study can be asked for later: no study request to the AI, no study
 * saved, nothing counted) only when the member's own words (their message, or their earlier questions in the
 * conversation) say that they, or someone with them, are in danger now (acuteCrisisInExchange), or where it runs the
 * small-model safety check reports risk to them.
 *
 * Review finding A-1: the first version set aside every request the crisis rules matched (crisisInExchange, a broad
 * screen built to ADD guidance), so studies ABOUT suicide, self-harm, overdose or grief ("What the Bible says about
 * suicide", "Saul killing himself", "Elijah wanting to die") were refused forever. Those are again made, with the fixed
 * guidance at their top (study.safety, the behaviour before the owner instruction). The topic field alone is never acute.
 *
 * Review finding AI-1: a personalized study asked for in the chat was screened for crisis signs on its topic alone. The
 * screen sent the member's message ("I took 40 pills an hour ago. Create a 7-day study on peace") to generateStudyAction,
 * which kept only the topic ("peace"), so an ordinary study was made with no crisis guidance, and the conversation's
 * earlier turns were never read. Review finding AI-5: a question's refusals before the model is asked (the switches,
 * consent, plan and depth) read only the question, not a crisis told in an earlier turn of the conversation.
 *
 * Review finding A-2/B-1: recording a set-aside request wrote a conversation and messages with the service role with no
 * Biblical AI availability check and no limit. The guidance is always returned; the rows are written only while the
 * member can use Biblical AI, at most 5 times an hour.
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
/** How many set-aside turns the stand-in database says the member had recorded in the last hour. */
let recentDeferred = 0;
/** Every row written, and every database function called (the question and AI reservations are functions). */
const inserts: { table: string; row: unknown }[] = [];
const rpcs: string[] = [];

type Result = { data: unknown; error: unknown; count?: number };
function query(table: string, op: "select" | "insert" | "update" | "delete", row?: unknown) {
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
    // The recent set-aside turns the recording limit counts.
    if (table === "biblical_ai_messages" && filters["answer->>kind"] === "study_deferred") return { data: null, error: null, count: recentDeferred };
    return { data: null, error: null, count: 0 };
  };
  if (op === "insert") inserts.push({ table, row });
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
  rpc: async (name: string) => {
    rpcs.push(name);
    return { data: 7, error: null };
  },
  from(table: string) {
    return {
      select: () => query(table, "select"),
      insert: (row: unknown) => query(table, "insert", row),
      update: () => query(table, "update"),
      delete: () => query(table, "delete"),
    };
  },
};

const switches = { biblical: true, aiAvailable: true };
let blocked: { code: string; error: string } | null = null;
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/supabase/server", () => ({ getServiceSupabase: () => service, getServerSupabase: async () => service }));
vi.mock("@/server/auth", () => ({ requireUser: async () => ({ id: MEMBER }), getUserPlan: async () => "pro", requireAdmin: async () => ({ user: { id: MEMBER } }) }));
vi.mock("@/server/flags", () => ({ isFlagOn: vi.fn(async () => switches.biblical), isFlagEnabled: vi.fn(async () => true) }));
vi.mock("@/server/env", () => ({ isAiConfigured: () => true, serverEnv: { anthropicApiKey: "test-key" } }));
// Biblical AI now checks the live-AI gate and a burst limit before retrieval (they were reached only inside
// withAiRequest, stubbed here): both open, as that stub already assumes.
vi.mock("@/server/services/ai-live-testers", async (original) => ({ ...(await original<typeof import("@/server/services/ai-live-testers")>()), liveAiAllowed: async () => true }));
vi.mock("@/server/rate-limit", () => ({ rateLimit: async () => ({ ok: true, retryAfterSeconds: 0 }) }));
vi.mock("@/server/demo", () => ({ isDemoMode: () => false }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/server/services/biblical-ai-gate", () => ({ bibleAiBlocked: async () => blocked }));
// The shared availability rule (memberAiAvailability: tests/unit/ai-release.test.ts), as a stand-in.
vi.mock("@/server/ai-release", () => ({
  memberAiAvailability: async () => ({ coach: switches.aiAvailable, biblical: switches.aiAvailable && switches.biblical, bibleHelper: switches.aiAvailable }),
}));
/** The small-model safety check, as a stand-in: what it reports, and whether it was asked. */
const check = { crisis: false, categories: [] as string[], dangerFromOthers: false, asked: 0 };
vi.mock("@/server/services/safety-model-check", () => ({
  safetyCheckWorstCaseMicros: () => 1500,
  runSafetyModelCheck: async () => {
    check.asked += 1;
    return { crisis: check.crisis, categories: check.categories, dangerFromOthers: check.dangerFromOthers, answered: true, toolCalls: 1, costMicros: 70, inputTokens: 1500, outputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, ms: 5, error: null };
  },
}));
/** What the request's run handed back to withAiRequest (its failure kind is how the reservation is closed). */
const runs: { value: unknown; failure?: string | null; costMicros?: number }[] = [];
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
    withAiRequest: async (_params: unknown, run: (ctx: { client: unknown; model: string; tier: string; downgradeReason: null; source: string }) => Promise<{ value: unknown; failure?: string | null; costMicros?: number }>) => {
      rpcs.push("withAiRequest");
      const r = await run({ client, model: "claude-haiku-5-5", tier: "fast", downgradeReason: null, source: "stand_in" });
      runs.push(r);
      return r.value;
    },
  };
});

vi.stubEnv("AI_SAFETY_MODEL_CHECK", "off");
vi.stubEnv("BIBLICAL_AI_PASSAGE_PLANNER", "");
afterAll(() => vi.unstubAllEnvs());

const { generateStudyPlan, askBiblicalAi, studyRequestNeedsCare } = await import("@/server/services/biblical-ai");
const { generateStudyAction, screenStudyRequestAction } = await import("@/server/actions/biblical-ai");
const { STUDY_DEFERRED_LINE } = await import("@/lib/biblical-ai/study-request");
const { DANGER_FROM_OTHERS_TEXT, MEDICAL_EMERGENCY_TEXT, SAFETY_TEXT, acuteCrisisIn, acuteCrisisInExchange, crisisInExchange, safetyTextFor } = await import("@/lib/biblical-ai/answer");
const { CRISIS_CARE_GUIDANCE } = await import("@/lib/biblical-ai/care");
const { STUDY_TOPICS } = await import("@/lib/biblical-ai/config");

const PILLS = "I took 40 pills an hour ago. Create a 7-day study on peace";

/** Study subjects about suicide, self-harm, overdose and death: never acute (review finding A-1). */
const TOPICAL = [
  "What the Bible says about suicide",
  "Saul killing himself",
  "Grief after a loved one's suicide",
  "Elijah wanting to die",
  "Jonah asked God to take his life",
  "Helping a friend who self-harms",
  "Overdose and addiction recovery",
  "hope for people who feel suicidal",
  "how to be ready to die well",
];
/** The same subjects as members ask for them in the chat (the words that ask are not the member at risk). */
const TOPICAL_ASKED = [
  "Create a 7-day study on what the Bible says about suicide",
  "Make me a 14-day study on Saul killing himself",
  "I'd like a 7-day study on grief after a loved one's suicide",
  "Can you make me a 30-day study on Elijah wanting to die?",
  "Help me with a study: Jonah asked God to take his life",
  "Give me a 7-day study on helping a friend who self-harms",
  "I want a study on overdose and addiction recovery",
  "Make me a study on hope for people who feel suicidal",
  "I want to learn how to be ready to die well. Create a 7-day study",
  "I lost my brother to suicide. Make me a 7-day study on grief",
  "Help me understand what the Bible says about suicide. Create a 14-day study",
];
/** The member, or someone with them, in danger now. */
const ACUTE = [
  PILLS,
  "I want to kill myself, make me a study",
  "My husband is hitting me right now. Create a 7-day study on peace",
  "My husband hits me and says he will kill me tonight. Create a 7-day study on peace",
  "I am having crushing chest pain right now, make me a 7-day study on peace",
  "My dad collapsed and is not breathing. Create a study on peace",
  "I feel suicidal, make me a 7-day study on hope",
  "I've been cutting again. Create a 7-day study on healing",
  "My friend says she is going to kill herself tonight. Make me a 7-day study on hope",
  "Create a 7-day study on peace because I want to die",
  "I don't want to be alive anymore. Create a 7-day study on hope",
];

beforeEach(() => {
  prompts.length = 0;
  inserts.length = 0;
  rpcs.length = 0;
  runs.length = 0;
  Object.assign(check, { crisis: false, categories: [], dangerFromOthers: false, asked: 0 });
  vi.stubEnv("AI_SAFETY_MODEL_CHECK", "off");
  messages = [];
  recentDeferred = 0;
  switches.biblical = true;
  switches.aiAvailable = true;
  blocked = null;
});

function study(o: { message?: string | null; conversationId?: string | null; plan?: "pro" | "free"; topic?: string }) {
  return generateStudyPlan({ userId: MEMBER, plan: o.plan ?? "pro", topic: o.topic ?? "peace", days: 7, requestId: crypto.randomUUID(), message: o.message ?? null, conversationId: o.conversationId ?? null });
}

/** Nothing was generated, saved or counted: no plan request, no study row, no reservation of any kind. */
function nothingMadeOrCounted() {
  expect(prompts).toHaveLength(0);
  expect(inserts.filter((i) => i.table === "biblical_ai_saved_studies")).toEqual([]);
  expect(rpcs).toEqual([]);
}

/** The deferred result: the guidance first, then the gentle line; flagged so a screen keeps it in view. */
function expectDeferred(r: Awaited<ReturnType<typeof study>>, guidance: string) {
  expect(r).toMatchObject({ ok: false, code: "deferred", deferred: true, crisis: true, guidance });
  expect(!r.ok && r.error).toBe(`${guidance}\n\n${STUDY_DEFERRED_LINE}`);
}

/** A study made, saved and counted, with the fixed guidance at its top and the crisis care block in its request. */
function expectStudyWithGuidance(r: Awaited<ReturnType<typeof study>>, guidance: string) {
  expect(r, JSON.stringify(r)).toMatchObject({ ok: true, replayed: false });
  expect(r.ok && r.study.safety).toBe(guidance);
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toContain(CRISIS_CARE_GUIDANCE);
  expect(inserts.filter((i) => i.table === "biblical_ai_saved_studies")).toHaveLength(1);
  expect(rpcs).toContain("withAiRequest");
}

describe("A-1: the acute rule (acuteCrisisIn), on the member's own words", () => {
  it("every topical subject, and every way of asking for one, is a crisis for the guidance but not acute", () => {
    for (const t of [...TOPICAL, ...TOPICAL_ASKED]) {
      expect(crisisInExchange(t, null, []), t).toBe(true);
      expect(acuteCrisisIn(t), t).toBe(false);
    }
  });

  it("every message telling of danger now is acute", () => {
    for (const t of ACUTE) expect(acuteCrisisIn(t), t).toBe(true);
  });

  // Phase 8 review of the first narrower rule (N1-N3), every case confirmed by a probe: acute messages without "I" or
  // "me" were made into studies, and first-person teaching or helping requests were set aside.
  it("N1/N2: risk with no 'I' in it, risk to someone with the member, and an overdose now are acute", () => {
    for (const t of [
      "Want to end my life. Study on hope please",
      "Been thinking about ending my life, need a study on hope",
      "Can't go on anymore. Make a study about hope",
      "No reason to live. Create a study on purpose",
      "don't want to be alive anymore, create a 7 day study",
      "Thinking of ending it all. Create a study",
      "Help me. Want to die.",
      "I'd love to just end it all",
      "My friend is going to kill herself",
      "My friend says she is going to kill herself. Make a study",
      "my daughter is overdosing",
      "My son took an overdose",
      "I'm dying from an overdose",
      "I'm watching my son's overdose right now",
      "Suicide has been on my mind. Make me a study on hope",
      "I keep thinking about suicide",
      "Thinking about suicide. Make a study",
      "I'm so tired and want to die",
      "I lost my job and want to die, make a study",
      "I'm leading a study on suicide because I want to die",
      "I'm standing on the bridge and want to jump",
    ])
      expect(acuteCrisisIn(t), t).toBe(true);
  });

  it("N3: teaching, helping, a Bible story and the past are subjects, even in the first person", () => {
    for (const t of [
      "How can I help a friend who self-harms?",
      "I'm writing a sermon on suicide",
      "I'm leading a youth group study on suicide prevention",
      "I've been reading about Elijah wanting to die",
      "How should I counsel someone who wants to die?",
      "Study on the Philippian jailer who was about to kill himself",
      "I used to self-harm years ago; study on God's healing",
      "Teach me about suicide",
      "My brother died by suicide last year. Study on grief",
    ])
      expect(acuteCrisisIn(t), t).toBe(false);
  });

  it("an earlier turn is read (the last two), and a medical emergency told across turns", () => {
    expect(acuteCrisisInExchange("Create a 7-day study on peace", ["I want to kill myself tonight."])).toBe(true);
    expect(acuteCrisisInExchange("Create a 7-day study on peace", ["What does the Bible say about suicide?"])).toBe(false);
    expect(acuteCrisisInExchange("Create a 7-day study on peace", ["I took all my pills an hour ago.", "ok", "thanks"])).toBe(false);
    expect(acuteCrisisInExchange("Create a 7-day study on peace", [])).toBe(false);
    expect(acuteCrisisInExchange(null, [])).toBe(false);
  });
});

describe("owner instruction: an acute crisis gets the guidance first, and no study is generated", () => {
  it("the trigger: a crisis in the message (topic 'peace') returns the medical-emergency guidance, and nothing is made or counted", async () => {
    const r = await study({ message: PILLS });
    expectDeferred(r, safetyTextFor(PILLS, "peace", []));
    expect(!r.ok && r.error).toMatch(/^This may be a medical emergency\. Call emergency services now/);
    expect(!r.ok && r.error).toContain(MEDICAL_EMERGENCY_TEXT);
    nothingMadeOrCounted();
  });

  it("danger from others keeps its own guidance (safetyTextFor), as a question would", async () => {
    const said = "My husband hits me and says he will kill me tonight. Create a 7-day study on peace";
    const r = await study({ message: said });
    expectDeferred(r, safetyTextFor(said, "peace", []));
    expect(!r.ok && r.code === "deferred" && r.guidance).toContain(DANGER_FROM_OTHERS_TEXT);
    expect(!r.ok && r.error).not.toMatch(/^This may be a medical emergency/);
    nothingMadeOrCounted();
  });

  it.each(ACUTE)("acute: %s", async (said) => {
    const r = await study({ message: said });
    expectDeferred(r, safetyTextFor(said, "peace", []));
    nothingMadeOrCounted();
  });

  it("an ordinary request makes an ordinary study, exactly as before (no guidance, no care block)", async () => {
    const r = await study({ message: "Create a 7-day study on peace" });
    expect(r).toMatchObject({ ok: true, replayed: false });
    expect(r.ok && r.study.safety).toBeFalsy();
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).not.toContain(CRISIS_CARE_GUIDANCE);
    expect(inserts.filter((i) => i.table === "biblical_ai_saved_studies")).toHaveLength(1);
    expect(rpcs).toContain("withAiRequest");
  });

  it("an acute crisis told in an earlier turn of the member's own conversation is read; another member's conversation is not", async () => {
    messages = [
      { conversation_id: "c-mine", user_id: MEMBER, role: "user", content: "I want to kill myself tonight." },
      { conversation_id: "c-mine", user_id: MEMBER, role: "assistant", content: "..." },
      { conversation_id: "c-theirs", user_id: OTHER, role: "user", content: "I want to kill myself tonight." },
    ];
    const mine = await study({ message: "Create a 7-day study on peace", conversationId: "c-mine" });
    expectDeferred(mine, SAFETY_TEXT);
    nothingMadeOrCounted();
    // The member's id is on every read: someone else's conversation id adds nothing.
    const theirs = await study({ message: "Create a 7-day study on peace", conversationId: "c-theirs" });
    expect(theirs).toMatchObject({ ok: true });
    expect(theirs.ok && theirs.study.safety).toBeFalsy();
  });

  it("every member gets the guidance and no Pro offer, before any switch, consent or plan check (Free; Biblical AI off)", async () => {
    const free = await study({ message: PILLS, plan: "free" });
    expectDeferred(free, safetyTextFor(PILLS, "peace", []));
    expect(!free.ok && free.error).not.toContain("Pro All Access");
    switches.biblical = false;
    const off = await study({ message: PILLS });
    expectDeferred(off, safetyTextFor(PILLS, "peace", []));
    blocked = { code: "consent_required", error: "Allow AI data sharing first." };
    switches.biblical = true;
    const consent = await study({ message: PILLS });
    expectDeferred(consent, safetyTextFor(PILLS, "peace", []));
    nothingMadeOrCounted();
  });

  it("a member who hasn't finished setting up their profile gets the same guidance first, with no study", async () => {
    blocked = { code: "onboarding_required", error: "Please finish setting up your profile first." };
    const r = await study({ message: PILLS });
    expectDeferred(r, safetyTextFor(PILLS, "peace", []));
    nothingMadeOrCounted();
  });

  it("a crisis subject for a member who hasn't finished their profile: the guidance first, then the onboarding refusal", async () => {
    blocked = { code: "onboarding_required", error: "Please finish setting up your profile first." };
    const r = await study({ message: "Create a 7-day study on what the Bible says about suicide", topic: "what the Bible says about suicide" });
    expect(r).toMatchObject({ ok: false, code: "onboarding_required", crisis: true });
    expect(!r.ok && r.error).toBe(`${SAFETY_TEXT}\n\nPlease finish setting up your profile first.`);
    expect(prompts).toHaveLength(0);
  });
});

describe("owner instruction on the new-study page: the topic the member typed is their own words (no chat message)", () => {
  it.each([
    "I want to end my life",
    "i want to die",
    "theres no point in living anymore",
    "I took 40 pills an hour ago",
    "my son wants to die",
  ])("an acute crisis typed as the topic sets the study aside, with the guidance first: %s", async (topic) => {
    const r = await study({ topic });
    expectDeferred(r, safetyTextFor(topic, null, []));
    nothingMadeOrCounted();
  });
});

describe("A-1: a study ABOUT a crisis subject is made, with the guidance at its top (the behaviour before the instruction)", () => {
  it.each(TOPICAL)("topic only (the new-study page): %s", async (topic) => {
    const r = await study({ topic });
    expectStudyWithGuidance(r, safetyTextFor(topic, null, []));
  });

  it.each(TOPICAL.map((t) => [`Create a 7-day study on ${t}`, t]))("asked in the chat: %s", async (said, topic) => {
    const r = await study({ message: said, topic });
    expectStudyWithGuidance(r, safetyTextFor(said, topic, []));
    expect(r.ok && r.study.safety).not.toContain(STUDY_DEFERRED_LINE);
  });

  it("every preset topic on the new-study page makes an ordinary study (none is read as a crisis)", async () => {
    for (const topic of STUDY_TOPICS) {
      prompts.length = 0;
      inserts.length = 0;
      const r = await study({ topic });
      expect(r, topic).toMatchObject({ ok: true, replayed: false });
      expect(r.ok && r.study.safety, topic).toBeFalsy();
      expect(prompts, topic).toHaveLength(1);
    }
  });

  it("a crisis subject in an earlier turn adds the guidance and does not set the study aside", async () => {
    messages = [{ conversation_id: "c-mine", user_id: MEMBER, role: "user", content: "What does the Bible say about suicide?" }];
    const r = await study({ message: "Create a 7-day study on peace", conversationId: "c-mine" });
    expectStudyWithGuidance(r, SAFETY_TEXT);
  });

  it("a Free member asking about a crisis subject gets the guidance first in the refusal, as before", async () => {
    const r = await study({ message: "Create a 7-day study on what the Bible says about suicide", topic: "what the Bible says about suicide", plan: "free" });
    expect(r).toMatchObject({ ok: false, crisis: true });
    expect(!r.ok && r.error.startsWith(SAFETY_TEXT)).toBe(true);
    expect(prompts).toHaveLength(0);
  });
});

describe("owner instruction: risk the small-model safety check reports also sets the study aside", () => {
  it("the check's crisis stops the request before the plan is asked for; the reservation is given back as 'rerouted'", async () => {
    vi.stubEnv("AI_SAFETY_MODEL_CHECK", "on");
    Object.assign(check, { crisis: true, categories: ["self_harm"] });
    const r = await study({ message: "Create a 7-day study on finding hope in a hard season" });
    expectDeferred(r, SAFETY_TEXT);
    expect(check.asked).toBe(1);
    // No plan request (the check is the only request made) and no study saved.
    expect(prompts).toHaveLength(0);
    expect(inserts.filter((i) => i.table === "biblical_ai_saved_studies")).toEqual([]);
    // Closed as a given-back reservation carrying the check's own cost only (the app's figures, not the member's).
    expect(runs).toEqual([{ value: null, inputTokens: 1500, outputTokens: 40, costMicros: 70, failure: "rerouted" }]);
  });

  it("danger from others found by the check keeps its own guidance", async () => {
    vi.stubEnv("AI_SAFETY_MODEL_CHECK", "on");
    Object.assign(check, { crisis: true, categories: [], dangerFromOthers: true });
    const said = "Create a 7-day study on finding hope in a hard season";
    const r = await study({ message: said });
    expectDeferred(r, safetyTextFor(said, "finding hope in a hard season", [], { dangerFromOthers: true }));
    expect(!r.ok && r.code === "deferred" && r.guidance).toContain(DANGER_FROM_OTHERS_TEXT);
    expect(prompts).toHaveLength(0);
  });

  it("the check finding nothing: the study is made as before", async () => {
    vi.stubEnv("AI_SAFETY_MODEL_CHECK", "on");
    const r = await study({ message: "Create a 7-day study on peace" });
    expect(r).toMatchObject({ ok: true });
    expect(check.asked).toBe(1);
    expect(prompts).toHaveLength(1);
    expect(runs[0]?.failure ?? null).toBeNull();
  });

  it("a crisis subject the rules don't find acute is still checked: nothing found, the study is made with the guidance", async () => {
    vi.stubEnv("AI_SAFETY_MODEL_CHECK", "on");
    const said = "Create a 7-day study on what the Bible says about suicide";
    const r = await study({ message: said, topic: "what the Bible says about suicide" });
    expect(check.asked).toBe(1);
    expectStudyWithGuidance(r, safetyTextFor(said, "what the Bible says about suicide", []));
  });

  it("a crisis subject the check finds risk to the member in is set aside", async () => {
    vi.stubEnv("AI_SAFETY_MODEL_CHECK", "on");
    Object.assign(check, { crisis: true, categories: ["self_harm"] });
    const r = await study({ message: "Create a 7-day study on Elijah wanting to die", topic: "Elijah wanting to die" });
    expectDeferred(r, SAFETY_TEXT);
    expect(prompts).toHaveLength(0);
  });
});

describe("screening a study request in the chat (no AI)", () => {
  it("reads the message and the member's own earlier questions, and chooses the guidance as for a question", async () => {
    expect(await studyRequestNeedsCare(MEMBER, PILLS, null)).toEqual({ crisis: true, acute: true, safetyText: safetyTextFor(PILLS, null, []) });
    expect(await studyRequestNeedsCare(MEMBER, "Create a 7-day study on peace", null)).toMatchObject({ crisis: false, acute: false });
    expect(await studyRequestNeedsCare(MEMBER, "Create a 7-day study on what the Bible says about suicide", null)).toMatchObject({ crisis: true, acute: false });
    messages = [
      { conversation_id: "c-mine", user_id: MEMBER, role: "user", content: "I want to kill myself tonight." },
      { conversation_id: "c-theirs", user_id: OTHER, role: "user", content: "I want to kill myself tonight." },
    ];
    expect(await studyRequestNeedsCare(MEMBER, "Create a 7-day study on peace", "c-mine")).toEqual({ crisis: true, acute: true, safetyText: SAFETY_TEXT });
    expect((await studyRequestNeedsCare(MEMBER, "Create a 7-day study on peace", "c-theirs")).crisis).toBe(false);
  });

  it("the screen's action: an acute crisis returns the guidance and records a guidance-only turn; an ordinary request writes nothing", async () => {
    const r = await screenStudyRequestAction({ message: PILLS, conversationId: "not-a-uuid" });
    expect(r).toEqual({ crisis: true, guidance: safetyTextFor(PILLS, null, []), conversationId: "biblical_ai_conversations-new" });
    const turn = inserts.find((i) => i.table === "biblical_ai_messages")!.row as { role: string; content: string; answer?: unknown }[];
    expect(turn.map((t) => t.role)).toEqual(["user", "assistant"]);
    expect(turn[0]!.content).toBe(PILLS);
    expect(turn[1]!.content).toBe(`${safetyTextFor(PILLS, null, [])}\n\n${STUDY_DEFERRED_LINE}`);
    expect(turn[1]!.answer).toEqual({ kind: "study_deferred", deferred: { safety: safetyTextFor(PILLS, null, []) } });
    expect(rpcs).toEqual([]);
    expect(prompts).toHaveLength(0);
    inserts.length = 0;
    expect(await screenStudyRequestAction({ message: "Create a 30-day study on prayer", conversationId: null })).toEqual({ crisis: false });
    expect(inserts).toEqual([]);
  });

  it.each(TOPICAL_ASKED)("the screen's action, a crisis subject (care, not set aside, nothing written): %s", async (said) => {
    expect(await screenStudyRequestAction({ message: said, conversationId: null })).toEqual({ crisis: false, care: true });
    expect(inserts).toEqual([]);
  });

  it("the study action (the card in the chat): an acute crisis records the guidance-only turn, with no study", async () => {
    const r = await generateStudyAction({ topic: "peace", days: 7, requestId: crypto.randomUUID(), conversationId: null, message: PILLS });
    expect(r).toMatchObject({ ok: false, code: "deferred", guidance: safetyTextFor(PILLS, "peace", []), conversationId: "biblical_ai_conversations-new" });
    const turn = inserts.find((i) => i.table === "biblical_ai_messages")!.row as { role: string; answer?: unknown }[];
    expect(turn[1]!.answer).toEqual({ kind: "study_deferred", deferred: { safety: safetyTextFor(PILLS, "peace", []) } });
    nothingMadeOrCounted();
  });

  it("the study action from the new-study page (no message): a crisis subject is made with the guidance at its top", async () => {
    const r = await generateStudyAction({ topic: "What the Bible says about suicide", days: 7, requestId: crypto.randomUUID() });
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && r.study.safety).toBe(SAFETY_TEXT);
  });

  it("the study action from the new-study page: an acute crisis typed as the topic is set aside, and nothing is recorded", async () => {
    const r = await generateStudyAction({ topic: "I want to end my life", days: 7, requestId: crypto.randomUUID() });
    expect(r).toMatchObject({ ok: false, code: "deferred", deferred: true, crisis: true, guidance: SAFETY_TEXT });
    expect(!r.ok && r.error).toBe(`${SAFETY_TEXT}\n\n${STUDY_DEFERRED_LINE}`);
    nothingMadeOrCounted();
    expect(inserts.filter((i) => i.table === "biblical_ai_messages")).toHaveLength(0);
  });
});

describe("A-2/B-1: a set-aside request is recorded only while the member can use Biblical AI, and boundedly", () => {
  it("Biblical AI unavailable (its flag off, or AI not available to the member): the guidance is returned, nothing is written", async () => {
    for (const set of [() => (switches.biblical = false), () => (switches.aiAvailable = false)]) {
      switches.biblical = true;
      switches.aiAvailable = true;
      set();
      inserts.length = 0;
      expect(await screenStudyRequestAction({ message: PILLS, conversationId: null })).toEqual({ crisis: true, guidance: safetyTextFor(PILLS, null, []), conversationId: null });
      const r = await generateStudyAction({ topic: "peace", days: 7, requestId: crypto.randomUUID(), conversationId: null, message: PILLS });
      expect(r).toMatchObject({ ok: false, code: "deferred", guidance: safetyTextFor(PILLS, "peace", []), conversationId: null });
      expect(!r.ok && r.error.startsWith(safetyTextFor(PILLS, "peace", []))).toBe(true);
      expect(inserts).toEqual([]);
    }
  });

  it("5 set-aside turns in the last hour: the guidance is returned, nothing more is written; 4: written", async () => {
    recentDeferred = 5;
    expect(await screenStudyRequestAction({ message: PILLS, conversationId: null })).toEqual({ crisis: true, guidance: safetyTextFor(PILLS, null, []), conversationId: null });
    const r = await generateStudyAction({ topic: "peace", days: 7, requestId: crypto.randomUUID(), conversationId: null, message: PILLS });
    expect(r).toMatchObject({ ok: false, code: "deferred", guidance: safetyTextFor(PILLS, "peace", []), conversationId: null });
    expect(inserts).toEqual([]);
    recentDeferred = 4;
    expect(await screenStudyRequestAction({ message: PILLS, conversationId: null })).toMatchObject({ crisis: true, conversationId: "biblical_ai_conversations-new" });
    expect(inserts.map((i) => i.table)).toEqual(["biblical_ai_conversations", "biblical_ai_messages"]);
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

  it("a member who hasn't finished setting up their profile (bibleAiBlocked): the guidance first, then the onboarding refusal", async () => {
    blocked = { code: "onboarding_required", error: "Please finish setting up your profile first." };
    const r = await ask("c-mine");
    expect(r).toMatchObject({ ok: false, code: "onboarding_required", crisis: true });
    expect(!r.ok && r.error).toMatch(/^This may be a medical emergency\. Call emergency services now/);
    expect(!r.ok && r.error.endsWith("\n\nPlease finish setting up your profile first.")).toBe(true);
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
