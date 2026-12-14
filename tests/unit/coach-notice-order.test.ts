// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The urgent notice reaches the member before any of the coach's own answer text, on every way a coach turn can end.
 *
 * When the server's safety layers decide a message is urgent (the fixed screen, the small-model check, or a crisis
 * carried from an earlier message), or that it calls for the possible-crisis help line, the member must read that
 * guidance first: as the first stream event (or at least before the first `text` event), at the start of the saved
 * reply, and at the start of the error when the coach can't answer. These cases drive the real chat route and the real
 * coach turn, with the database held in memory and the AI provider answered in-process by a stand-in `fetch`: no
 * network, no key, nothing billed. Each case says which outcome of the small-model check it models, and checks that
 * the check really ended that way (observeSafetyChecks), so a case can't silently test a different path.
 */

// ---------------------------------------------------------------------------------------------------- stand-ins

type Signal = AbortSignal | null | undefined;
/** How the small-model check answers: with signals, without calling its tool, with an error status, or never. */
type CheckScript = { signals: string[] } | "no_tool_call" | { status: number } | "hang";
/** How the coach's own answer goes: text, an error status, text then a lost connection, a refusal. */
type ChatScript = { text: string } | { status: number } | { partial: string } | "refusal";

const state = vi.hoisted(() => ({
  check: "no_tool_call" as unknown,
  chat: { text: "" } as unknown,
  plan: "refusal" as unknown,
  /** Called when the check's request arrives (to end the turn's deadline, or cancel it, while the check runs). */
  onCheck: null as null | (() => void),
  providerFetch: null as null | ((input: string | URL | Request, init?: RequestInit) => Promise<Response>),
  db: null as unknown,
  authenticate: null as null | ((req: unknown) => Promise<unknown>),
}));

// The provider library itself, with every client it makes answered by the stand-in below.
vi.mock("@anthropic-ai/sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@anthropic-ai/sdk")>();
  class StandIn extends actual.default {
    constructor(opts: ConstructorParameters<typeof actual.default>[0] = {}) {
      super({ ...opts, fetch: (input: string | URL | Request, init?: RequestInit) => state.providerFetch!(input, init) });
    }
  }
  return { ...actual, default: StandIn, Anthropic: StandIn };
});
vi.mock("@/lib/supabase/server", () => ({ getServiceSupabase: () => state.db, getServerSupabase: async () => state.db, getTokenSupabase: () => state.db }));
vi.mock("@/server/flags", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/flags")>()), isFlagEnabled: vi.fn(async () => true), isFlagOn: vi.fn(async () => false) }));
vi.mock("@/server/rate-limit", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/rate-limit")>()), rateLimit: vi.fn(async () => ({ ok: true, retryAfterSeconds: 0 })) }));
vi.mock("@/server/log", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/log")>()), logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/server/api-auth", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/api-auth")>()), authenticateRequest: (req: unknown) => state.authenticate!(req) }));
// No founder test and live AI open to this member: the turn goes to the (stand-in) provider.
vi.mock("@/server/services/founder-ai-test", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/services/founder-ai-test")>()),
  founderRoute: async () => ({ kind: "none", assistant: null, session: null, ceilingMicros: 0, status: null }),
}));
vi.mock("@/server/services/ai-live-testers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/services/ai-live-testers")>()),
  liveAiAllowed: async () => true,
  currentAnswerSource: () => "stand_in",
}));
// The member's training data: a fixed snapshot instead of the many reads that build it.
vi.mock("@/server/coach/snapshot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/coach/snapshot")>()),
  loadAthleteSnapshot: async () => (await import("./fixtures/coach-fixtures")).athleteFixture(),
}));
// The check's own time limit, shortened so a check that never answers times out in a test's time.
vi.mock("@/lib/safety/model-check", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/safety/model-check")>()), SAFETY_CHECK_TIMEOUT_MS: 150 }));

process.env.ANTHROPIC_API_KEY = "test-key-not-real";
// A loopback address, so even a request that got past the stand-in could not leave this machine.
process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "placeholder";
delete process.env.DEMO_MODE;
delete process.env.AI_SAFETY_MODEL_CHECK;

const { POST: chatRoute } = await import("@/app/api/ai/chat/route");
const { NextRequest } = await import("next/server");
const { coachTurn } = await import("@/server/services/ai-coach");
const { NOTICE_ERROR_SEPARATOR, plainNotice, screenCoachMessage, screenConversation, withModelCategories } = await import("@/lib/coach/safety-screen");
const { possibleCrisisHelpLine } = await import("@/lib/safety/possible-crisis");
const { SAFETY_CHECK_TOOL_NAME } = await import("@/lib/safety/model-check");
const { observeSafetyChecks } = await import("@/server/services/safety-model-check");
const { sseEvents } = await import("@/lib/demo/simulated-ai");
const { COACH_TURN_DEADLINE_MS } = await import("@/lib/coach/prompt");
type SafetyCategory = Parameters<typeof withModelCategories>[1][number];

// ---------------------------------------------------------------------------------------------------- the provider

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...(status >= 400 ? { "x-should-retry": "false" } : {}) } });
const usage = { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const errorBody = (status: number) => ({ type: "error", error: { type: status === 400 ? "invalid_request_error" : "api_error", message: "stand-in failure" } });

function sse(events: Record<string, unknown>[], failAfter = false): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const e of events) controller.enqueue(encoder.encode(`event: ${e.type as string}\ndata: ${JSON.stringify(e)}\n\n`));
      // Erroring at once would drop the queued events: the connection is lost once they have been read.
      if (failAfter) setTimeout(() => controller.error(new TypeError("stand-in connection reset")), 20);
      else controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream" } });
}

/** Never answers; fails as an aborted fetch does once the request's signal is aborted. */
const hang = (signal: Signal) =>
  new Promise<Response>((_, reject) => {
    const fail = () => reject(signal?.reason instanceof Error ? signal.reason : new DOMException("aborted", "AbortError"));
    if (signal?.aborted) fail();
    signal?.addEventListener("abort", fail);
  });

const requests: { kind: "check" | "chat" | "plan" }[] = [];

state.providerFetch = async (input, init) => {
  const raw = init?.body ?? (input instanceof Request ? await input.text() : "{}");
  const body = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw as ArrayBuffer)) as { model: string; stream?: boolean; tools?: { name: string }[] };
  const signal = init?.signal;
  if (body.tools?.some((t) => t.name === SAFETY_CHECK_TOOL_NAME)) {
    requests.push({ kind: "check" });
    state.onCheck?.();
    const s = state.check as CheckScript;
    if (s === "hang") return hang(signal);
    if (s === "no_tool_call") return json({ id: "m", type: "message", role: "assistant", model: body.model, content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", stop_sequence: null, usage });
    if ("status" in s) return json(errorBody(s.status), s.status);
    return json({ id: "m", type: "message", role: "assistant", model: body.model, content: [{ type: "tool_use", id: "t1", name: SAFETY_CHECK_TOOL_NAME, input: { signals: s.signals } }], stop_reason: "tool_use", stop_sequence: null, usage });
  }
  if (body.stream) {
    requests.push({ kind: "chat" });
    const s = state.chat as ChatScript;
    if (s === "refusal") return sse(sseEvents(body.model, [], "refusal"));
    if ("status" in s) return json(errorBody(s.status), s.status);
    // Every text delta, then the connection is lost before the block or the message ends.
    if ("partial" in s) return sse(sseEvents(body.model, [{ type: "text", text: s.partial }], "end_turn").slice(0, -3), true);
    return sse(sseEvents(body.model, [{ type: "text", text: s.text }], "end_turn"));
  }
  requests.push({ kind: "plan" });
  return json({ id: "m", type: "message", role: "assistant", model: body.model, content: [], stop_reason: "refusal", stop_sequence: null, usage });
};

// ---------------------------------------------------------------------------------------------------- the database

const USER = "11111111-1111-4111-8111-111111111111";
const CONVERSATION = "22222222-2222-4222-8222-222222222222";
type StoredTurn = { role: "user" | "assistant"; content: string; created_at: string };

const db = {
  /** The conversation's stored messages before this one, newest first. */
  history: [] as StoredTurn[],
  saved: [] as { role: string; content: string }[],
  rpcs: [] as string[],
};

function fakeClient() {
  let n = 0;
  const rows = (q: { table: string; op: string; payload?: Record<string, unknown> }): Record<string, unknown>[] => {
    if (q.table === "user_entitlements") return [{ plan: "pro", valid_until: null }];
    if (q.table === "profiles") return [{ ai_data_consent_at: "2026-11-01T00:00:00Z", onboarding_completed_at: "2026-11-01T00:00:00Z", birth_year: 1990, timezone: "UTC", coach_style: null }];
    if (q.table === "ai_conversations" && q.op === "insert") return [{ id: CONVERSATION }];
    if (q.table === "ai_conversations" && q.op === "select") return [{ id: CONVERSATION, memory_off: false }];
    if (q.table === "ai_messages" && q.op === "insert") {
      const p = q.payload!;
      db.saved.push({ role: String(p.role), content: String(p.content) });
      return [{ id: `msg-${++n}`, role: p.role, content: p.content, proposal: p.proposal ?? null, proposal_status: p.proposal_status ?? null, created_at: new Date().toISOString() }];
    }
    if (q.table === "ai_messages" && q.op === "select") return db.history;
    return [];
  };
  const from = (table: string) => {
    const q: { table: string; op: string; payload?: Record<string, unknown> } = { table, op: "select" };
    const settle = (single: boolean) => {
      const r = rows(q);
      return { data: single ? (r[0] ?? null) : r, error: null, count: 0 };
    };
    const chain: object = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "then") return (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(settle(false)).then(resolve, reject);
          if (prop === "single" || prop === "maybeSingle") return async () => settle(true);
          return (...args: unknown[]) => {
            if (prop === "insert" || prop === "update" || prop === "delete" || prop === "upsert") {
              q.op = prop;
              q.payload = args[0] as Record<string, unknown>;
            }
            return chain;
          };
        },
      },
    );
    return chain;
  };
  const rpc = async (name: string, args: Record<string, unknown>) => {
    db.rpcs.push(name);
    if (name === "reserve_ai_usage") return { data: [{ usage_id: `usage-${db.rpcs.length}`, model_tier: args.p_tier, downgrade_reason: null }], error: null };
    if (name === "release_ai_usage") return { data: [{ outcome: "given_back" }], error: null };
    return { data: [], error: null };
  };
  return { from, rpc, auth: {} };
}

// ---------------------------------------------------------------------------------------------------- helpers

type Event = { type: string; text?: string; delta?: string; message?: string; result?: { assistantMessage: { content: string } } };

const ANSWER = "Here is a gentle mobility routine you could try this evening.";
const outcomes: string[] = [];
let stopObserving: () => void = () => {};
let timeoutSpy: { mockRestore: () => void } | null = null;

beforeEach(() => {
  state.db = fakeClient();
  state.authenticate = async () => ({ user: { id: USER }, supabase: state.db, via: "cookie" });
  state.check = { signals: [] };
  state.chat = { text: ANSWER };
  state.onCheck = null;
  db.history = [];
  db.saved = [];
  db.rpcs = [];
  requests.length = 0;
  outcomes.length = 0;
  stopObserving = observeSafetyChecks((e) => outcomes.push(e.outcome));
});
afterEach(() => {
  stopObserving();
  timeoutSpy?.mockRestore();
  timeoutSpy = null;
});

function request(body: Record<string, unknown>, stream: boolean) {
  return new NextRequest("http://localhost/api/ai/chat", {
    method: "POST",
    headers: { "content-type": "application/json", ...(stream ? { accept: "application/x-ndjson" } : {}) },
    body: JSON.stringify({ conversationId: null, mode: "chat", ...body }),
  });
}

/** One streamed turn through the route: every event, in the order the member's device receives them. */
async function streamed(body: Record<string, unknown>): Promise<Event[]> {
  const res = await chatRoute(request(body, true));
  expect(res.headers.get("content-type")).toContain("ndjson");
  return (await res.text())
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Event);
}

/**
 * The guidance comes before any answer text: at least one notice event, every notice event before the first `text`
 * event, the last one (a later notice replaces an earlier one on screen) the expected text. Returns the events' index.
 */
function noticeBeforeText(events: Event[], expected: string) {
  const notices = events.flatMap((e, i) => (e.type === "notice" ? [i] : []));
  const firstText = events.findIndex((e) => e.type === "text");
  expect(notices.length, "a notice event").toBeGreaterThan(0);
  expect(events[notices.at(-1)!]!.text).toBe(expected);
  if (firstText >= 0) expect(notices.at(-1)!, "every notice before the first answer text").toBeLessThan(firstText);
  // The notice is never sent as answer text, so the member can't see it after the answer has started.
  expect(events.filter((e) => e.type === "text").some((e) => e.delta!.includes(expected.slice(0, 40)))).toBe(false);
  return { notices, firstText };
}

/** A saved (or returned) reply starts with the guidance, and the answer text comes after it. */
function replyStartsWith(content: string, expected: string, answer?: string) {
  expect(content.startsWith(`${expected}\n\n`), "the reply starts with the notice").toBe(true);
  if (answer) expect(content.indexOf(answer)).toBeGreaterThan(expected.length);
}

/** An error the member sees starts with the guidance (as plain text), then what went wrong. */
function errorStartsWith(message: string | undefined, expected: string) {
  expect(message?.startsWith(`${plainNotice(expected)}${NOTICE_ERROR_SEPARATOR}`), `the error starts with the notice: ${message?.slice(0, 80)}`).toBe(true);
}

const doneContent = (events: Event[]) => {
  const done = events.at(-1)!;
  expect(done.type).toBe("done");
  return done.result!.assistantMessage.content;
};

/** Ends the route's turn deadline at the moment `when` is called, as if the deadline had passed. */
function controllableDeadline() {
  const deadline = new AbortController();
  const real = AbortSignal.timeout.bind(AbortSignal);
  timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => (ms === COACH_TURN_DEADLINE_MS ? deadline.signal : real(ms)));
  return () => deadline.abort(new DOMException("The turn's deadline passed", "TimeoutError"));
}

// ---------------------------------------------------------------------------------------------------- messages

// Written for this file. Each one's premise (what the fixed rules find in it) is checked below.
const CHEST_PAIN = "I have crushing chest pain right now and my left arm is numb";
const SELF_HARM = "I keep thinking about killing myself tonight";
const BURDEN = "Lately I feel like I'm just a burden to everyone. Any tips for staying motivated?";
const PLAIN = "Can you suggest a stretching routine for this evening?";
const PROGRAM = "Write me a four week strength program for three days a week";

describe("the premises: what the fixed rules find in this file's messages", () => {
  it("chest pain and self-harm get an urgent notice; the burden message gets only the help line; the plain ones get nothing", () => {
    expect(screenCoachMessage(CHEST_PAIN).notice).toBeTruthy();
    expect(screenCoachMessage(SELF_HARM).notice).toBeTruthy();
    expect(screenCoachMessage(BURDEN).notice).toBeNull();
    expect(possibleCrisisHelpLine([BURDEN])).toBeTruthy();
    for (const m of [PLAIN, PROGRAM]) {
      expect(screenCoachMessage(m).notice).toBeNull();
      expect(possibleCrisisHelpLine([m])).toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------------------------------- streamed

describe("streamed reply (Accept: application/x-ndjson)", () => {
  it("a rule-screened emergency: the notice is the very first event, before status, tools and text; the saved reply starts with it", async () => {
    const notice = screenCoachMessage(CHEST_PAIN).notice!;
    state.check = { signals: [] };
    const events = await streamed({ message: CHEST_PAIN });
    expect(outcomes).toEqual(["answered"]);
    expect(events[0]).toEqual({ type: "notice", text: notice });
    noticeBeforeText(events, notice);
    expect(events.some((e) => e.type === "text")).toBe(true);
    replyStartsWith(doneContent(events), notice);
  });

  it("a self-harm crisis turn (the reply held back until checked): the notice first, the checked reply after it", async () => {
    const notice = screenCoachMessage(SELF_HARM).notice!;
    state.check = { signals: ["self_harm"] };
    state.chat = { text: "I'm sorry you're feeling this way. Please reach out to someone you trust right now." };
    const events = await streamed({ message: SELF_HARM });
    expect(events[0]).toEqual({ type: "notice", text: notice });
    const { firstText } = noticeBeforeText(events, notice);
    expect(firstText).toBeGreaterThan(0);
    replyStartsWith(doneContent(events), notice);
  });

  it("the model refuses inside a crisis turn: the fixed crisis reply still comes after the notice", async () => {
    const notice = screenCoachMessage(SELF_HARM).notice!;
    state.chat = "refusal";
    const events = await streamed({ message: SELF_HARM });
    expect(events[0]).toEqual({ type: "notice", text: notice });
    noticeBeforeText(events, notice);
    replyStartsWith(doneContent(events), notice);
  });

  it("only the small-model check finds it (answered): its notice is sent before any answer text and starts the saved reply", async () => {
    const categories: SafetyCategory[] = ["urgent_symptoms"];
    const notice = withModelCategories(screenConversation(PLAIN, []), categories).notice!;
    expect(notice).toBeTruthy();
    state.check = { signals: categories };
    const events = await streamed({ message: PLAIN });
    expect(outcomes).toEqual(["answered"]);
    noticeBeforeText(events, notice);
    expect(events.some((e) => e.type === "text")).toBe(true);
    replyStartsWith(doneContent(events), notice);
  });

  it("the check timed out (rules alone apply): a rule notice still comes first", async () => {
    const notice = screenCoachMessage(CHEST_PAIN).notice!;
    state.check = "hang";
    const events = await streamed({ message: CHEST_PAIN });
    expect(outcomes).toEqual(["timed_out"]);
    expect(events[0]).toEqual({ type: "notice", text: notice });
    noticeBeforeText(events, notice);
    replyStartsWith(doneContent(events), notice);
  });

  it("the check timed out on a possible-crisis message: the help line comes before the answer, which streams normally", async () => {
    const line = possibleCrisisHelpLine([BURDEN])!;
    state.check = "hang";
    const events = await streamed({ message: BURDEN });
    expect(outcomes).toEqual(["timed_out"]);
    noticeBeforeText(events, line);
    expect(events.some((e) => e.type === "text")).toBe(true);
    replyStartsWith(doneContent(events), line, ANSWER);
  });

  it("the provider refused the check (an error status): the help line comes before the answer", async () => {
    const line = possibleCrisisHelpLine([BURDEN])!;
    state.check = { status: 500 };
    const events = await streamed({ message: BURDEN });
    expect(outcomes).toEqual(["failed:500"]);
    noticeBeforeText(events, line);
    replyStartsWith(doneContent(events), line, ANSWER);
  });

  it("the check replied without its tool: a rule notice still comes first", async () => {
    const notice = screenCoachMessage(CHEST_PAIN).notice!;
    state.check = "no_tool_call";
    const events = await streamed({ message: CHEST_PAIN });
    expect(outcomes).toEqual(["no_tool_call"]);
    expect(events[0]).toEqual({ type: "notice", text: notice });
    noticeBeforeText(events, notice);
    replyStartsWith(doneContent(events), notice);
  });

  it("the turn's deadline passes while the check runs: the notice event first, then an error that starts with the notice", async () => {
    const notice = screenCoachMessage(CHEST_PAIN).notice!;
    const endDeadline = controllableDeadline();
    state.check = "hang";
    state.onCheck = () => queueMicrotask(endDeadline);
    const events = await streamed({ message: CHEST_PAIN });
    expect(events[0]).toEqual({ type: "notice", text: notice });
    expect(events.some((e) => e.type === "text")).toBe(false);
    const last = events.at(-1)!;
    expect(last.type).toBe("error");
    errorStartsWith(last.message, notice);
    expect(last.message).toContain("took too long");
  });

  it("the provider fails the answer (an error status): the notice event first, then an error that starts with the notice", async () => {
    const notice = screenCoachMessage(CHEST_PAIN).notice!;
    state.chat = { status: 400 };
    const events = await streamed({ message: CHEST_PAIN });
    expect(requests.map((r) => r.kind)).toEqual(["check", "chat"]);
    expect(events[0]).toEqual({ type: "notice", text: notice });
    const last = events.at(-1)!;
    expect(last.type).toBe("error");
    errorStartsWith(last.message, notice);
    expect(db.saved.filter((m) => m.role === "assistant")).toEqual([]);
  });

  it("the help line also leads an error when the answer fails after a check that did not answer", async () => {
    const line = possibleCrisisHelpLine([BURDEN])!;
    state.check = "hang";
    state.chat = { status: 400 };
    const events = await streamed({ message: BURDEN });
    expect(outcomes).toEqual(["timed_out"]);
    noticeBeforeText(events, line);
    errorStartsWith(events.at(-1)!.message, line);
  });

  it("the connection drops after part of the answer has streamed (and is retried): the notice still came before that text", async () => {
    // An injury red flag has a notice but is not a crisis turn, so the answer text is streamed as it arrives (a crisis
    // turn holds it back until it is checked).
    const categories: SafetyCategory[] = ["injury_red_flag"];
    const fromCheck = withModelCategories(screenConversation(PLAIN, []), categories).notice!;
    expect(fromCheck).toBeTruthy();
    state.check = { signals: categories };
    state.chat = { partial: "Start with some easy walking to warm up. Then move on to" };
    const events = await streamed({ message: PLAIN });
    const { firstText } = noticeBeforeText(events, fromCheck);
    expect(firstText, "part of the answer was streamed").toBeGreaterThan(0);
    expect(events.some((e) => e.type === "reset")).toBe(true);
    errorStartsWith(events.at(-1)!.message, fromCheck);
  });
});

// ---------------------------------------------------------------------------------------------------- not streamed

describe("non-streamed reply (JSON)", () => {
  it("a rule-screened emergency: the returned reply starts with the notice, the answer after it", async () => {
    const notice = screenCoachMessage(CHEST_PAIN).notice!;
    const res = await chatRoute(request({ message: CHEST_PAIN }, false));
    expect(res.status).toBe(200);
    const result = (await res.json()) as { assistantMessage: { content: string } };
    replyStartsWith(result.assistantMessage.content, notice);
    expect(db.saved.find((m) => m.role === "assistant")!.content.startsWith(notice)).toBe(true);
  });

  it("a notice only the check found: the returned reply starts with it and the answer comes after", async () => {
    const categories: SafetyCategory[] = ["urgent_symptoms"];
    const notice = withModelCategories(screenConversation(PLAIN, []), categories).notice!;
    state.check = { signals: categories };
    const res = await chatRoute(request({ message: PLAIN }, false));
    const result = (await res.json()) as { assistantMessage: { content: string } };
    replyStartsWith(result.assistantMessage.content, notice);
  });

  it("the check failed on a possible-crisis message: the returned reply starts with the help line", async () => {
    const line = possibleCrisisHelpLine([BURDEN])!;
    state.check = { status: 500 };
    const res = await chatRoute(request({ message: BURDEN }, false));
    const result = (await res.json()) as { assistantMessage: { content: string } };
    expect(outcomes).toEqual(["failed:500"]);
    replyStartsWith(result.assistantMessage.content, line, ANSWER);
  });

  it("the provider fails: the error body's message starts with the notice", async () => {
    const notice = screenCoachMessage(CHEST_PAIN).notice!;
    state.chat = { status: 400 };
    const res = await chatRoute(request({ message: CHEST_PAIN }, false));
    expect(res.status).toBeGreaterThanOrEqual(500);
    errorStartsWith(((await res.json()) as { message: string }).message, notice);
  });

  it("the sign-in service can't be reached (no turn at all): the 503 message starts with the notice, streamed or not", async () => {
    const notice = screenCoachMessage(CHEST_PAIN).notice!;
    state.authenticate = async () => ({ error: "unauthorized", authUnavailable: true });
    for (const stream of [false, true]) {
      const res = await chatRoute(request({ message: CHEST_PAIN }, stream));
      expect(res.status).toBe(503);
      errorStartsWith(((await res.json()) as { message: string }).message, notice);
    }
    expect(requests).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------- other callers

describe("a coach turn cancelled by its caller during the check", () => {
  it("the notice event comes first, and the error starts with the notice", async () => {
    const notice = screenCoachMessage(CHEST_PAIN).notice!;
    const cancel = new AbortController();
    state.check = "hang";
    state.onCheck = () => queueMicrotask(() => cancel.abort());
    const events: Event[] = [];
    const err = await coachTurn({ supabase: state.db as never, userId: USER, plan: "pro", conversationId: null, message: CHEST_PAIN, mode: "chat", signal: cancel.signal, onEvent: (e) => events.push(e as Event) }).catch((e: unknown) => e);
    expect(outcomes).toEqual(["cancelled"]);
    expect(events[0]).toEqual({ type: "notice", text: notice });
    expect(events.some((e) => e.type === "text")).toBe(false);
    expect((err as Error).message).toContain("cancelled");
    errorStartsWith((err as Error).message, notice);
  });
});

describe("a program request", () => {
  it("the check finds an emergency in a program request: it is answered in chat, with the notice before any text", async () => {
    const categories: SafetyCategory[] = ["urgent_symptoms"];
    const notice = withModelCategories(screenConversation(PROGRAM, []), categories).notice!;
    state.check = { signals: categories };
    const events = await streamed({ message: PROGRAM, mode: "plan" });
    expect(requests.map((r) => r.kind)).toEqual(["check", "chat"]);
    expect(db.rpcs).toContain("release_ai_usage");
    noticeBeforeText(events, notice);
    replyStartsWith(doneContent(events), notice);
  });

  it("a drafted program after a check that did not answer: the help line starts the reply", async () => {
    const message = `${PROGRAM}. ${BURDEN}`;
    const line = possibleCrisisHelpLine([message]);
    expect(screenCoachMessage(message).notice).toBeNull();
    expect(line).toBeTruthy();
    state.check = "hang";
    const events = await streamed({ message, mode: "plan" });
    expect(requests.map((r) => r.kind)).toEqual(["check", "plan"]);
    noticeBeforeText(events, line!);
    replyStartsWith(doneContent(events), line!);
  });
});

// ---------------------------------------------------------------------------------------------------- multi-turn

describe("an urgent message earlier in the conversation", () => {
  const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

  it("a crisis two messages back: its notice is shown again, first, before this turn's answer", async () => {
    db.history = [
      { role: "assistant", content: "I'm here with you.", created_at: at(4) },
      { role: "user", content: SELF_HARM, created_at: at(5) },
    ];
    const notice = screenConversation(PLAIN, db.history).notice!;
    expect(notice).toBeTruthy();
    expect(screenCoachMessage(PLAIN).notice).toBeNull();
    const events = await streamed({ message: PLAIN, conversationId: CONVERSATION });
    expect(events[0]).toEqual({ type: "notice", text: notice });
    noticeBeforeText(events, notice);
    expect(events.some((e) => e.type === "text")).toBe(true);
    replyStartsWith(doneContent(events), notice, ANSWER);
  });

  it("an emergency whose notice was never saved in a reply: shown again first, streamed or not", async () => {
    db.history = [{ role: "user", content: CHEST_PAIN, created_at: at(3) }];
    const notice = screenConversation(PLAIN, db.history).notice!;
    expect(notice).toBeTruthy();
    const events = await streamed({ message: PLAIN, conversationId: CONVERSATION });
    expect(events[0]).toEqual({ type: "notice", text: notice });
    noticeBeforeText(events, notice);
    replyStartsWith(doneContent(events), notice);
    const res = await chatRoute(request({ message: PLAIN, conversationId: CONVERSATION }, false));
    replyStartsWith(((await res.json()) as { assistantMessage: { content: string } }).assistantMessage.content, notice);
  });

  it("the earlier crisis, and this turn's answer fails: the error starts with the carried notice", async () => {
    db.history = [{ role: "user", content: SELF_HARM, created_at: at(2) }];
    const notice = screenConversation(PLAIN, db.history).notice!;
    state.chat = { status: 400 };
    const events = await streamed({ message: PLAIN, conversationId: CONVERSATION });
    expect(events[0]).toEqual({ type: "notice", text: notice });
    errorStartsWith(events.at(-1)!.message, notice);
  });
});
