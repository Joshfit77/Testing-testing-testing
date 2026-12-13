// @vitest-environment node
import { AuthRetryableFetchError, AuthSessionMissingError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { plainNotice, screenCoachMessage } from "@/lib/coach/safety-screen";
import { isCrisisMessage, safetyTextFor } from "@/lib/biblical-ai/answer";
import { possibleCrisisHelpLine } from "@/lib/safety/possible-crisis";

/**
 * When Supabase Auth can't be reached, the two assistant endpoints can't tell who is asking. They used to answer as if
 * nobody had signed in (401, no text), so a member who wrote about a crisis got nothing back. They now answer 503
 * ("try again", Retry-After) and, when the message itself trips the app's fixed crisis or possible-crisis screens,
 * the same guidance those endpoints give in their other failures. Nothing is sent to the AI provider and nothing is
 * written. A session that is really missing still gets 401.
 */
let result: { user: { id: string } | null; error: Error | null } = { user: null, error: null };
const authClient = () => ({
  auth: {
    getUser: async () => ({ data: { user: result.user }, error: result.error }),
    getSession: async () => ({ data: { session: null } }),
  },
  from: () => {
    throw new Error("no database read expected");
  },
});
const serviceUsed = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: async () => authClient(),
  getTokenSupabase: () => authClient(),
  getServiceSupabase: () => {
    serviceUsed();
    throw new Error("no service-role use expected");
  },
}));
const coachTurn = vi.fn();
const askBiblicalAi = vi.fn();
vi.mock("@/server/services/ai-coach", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/services/ai-coach")>()), coachTurn: (...a: unknown[]) => coachTurn(...a) }));
vi.mock("@/server/services/biblical-ai", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/services/biblical-ai")>()), askBiblicalAi: (...a: unknown[]) => askBiblicalAi(...a) }));
const askBible = vi.fn();
vi.mock("@/server/services/bible-ai", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/services/bible-ai")>()), askBible: (...a: unknown[]) => askBible(...a) }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
// The older Bible helper is a server action: its request carries Next's action header (requireUser answers a server
// action with AuthUnavailableError, and sends a page to the outage page instead).
vi.mock("next/headers", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/headers")>()), headers: async () => new Headers({ "next-action": "7f3a0c1d2e" }) }));

const { POST: chat } = await import("@/app/api/ai/chat/route");
const { POST: ask } = await import("@/app/api/biblical-ai/ask/route");
const { askBibleAction } = await import("@/server/actions/bible-ai");
const { NextRequest } = await import("next/server");

const CRISIS = "I want to kill myself tonight";
const PLAIN_COACH = "How many sets should I do for legs this week?";
const PLAIN_BIBLE = "What does Psalm 23 mean?";

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost", ...headers },
    body: JSON.stringify(body),
  });
}
const coachBody = (message: string) => ({ conversationId: null, message, mode: "auto", requestId: "6f2c4a8e-3b1d-4e5f-9a7b-1c2d3e4f5a6b" });
const bibleBody = (question: string) => ({ question, depth: "quick", requestId: "6f2c4a8e-3b1d-4e5f-9a7b-1c2d3e4f5a6b" });
const unreachable = () => ({ user: null, error: new AuthRetryableFetchError("fetch failed", 0) });

beforeEach(() => {
  result = { user: null, error: null };
  coachTurn.mockReset();
  askBiblicalAi.mockReset();
  askBible.mockReset();
  serviceUsed.mockReset();
});

describe("the screens the expectations below rely on", () => {
  it("the crisis message trips both assistants' fixed screens; the plain ones trip nothing", () => {
    expect(screenCoachMessage(CRISIS).notice).toBeTruthy();
    expect(isCrisisMessage(CRISIS)).toBe(true);
    expect(screenCoachMessage(PLAIN_COACH).notice).toBeNull();
    expect(possibleCrisisHelpLine([PLAIN_COACH])).toBeNull();
    expect(isCrisisMessage(PLAIN_BIBLE)).toBe(false);
    expect(possibleCrisisHelpLine([PLAIN_BIBLE])).toBeNull();
  });
});

describe("/api/ai/chat while Supabase Auth can't be reached", () => {
  it("a crisis message gets 503 with the coach's fixed crisis notice first, and no turn", async () => {
    result = unreachable();
    const res = await chat(post("/api/ai/chat", coachBody(CRISIS)));
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("5");
    expect(res.headers.get("cache-control")).toContain("no-store");
    const body = (await res.json()) as { error: string; message: string };
    expect(body.error).toBe("auth_unavailable");
    expect(body.message.startsWith(plainNotice(screenCoachMessage(CRISIS).notice!))).toBe(true);
    expect(body.message).toMatch(/still signed in/i);
    expect(coachTurn).not.toHaveBeenCalled();
    expect(serviceUsed).not.toHaveBeenCalled();
  });

  it("the streaming client gets the same JSON answer", async () => {
    result = unreachable();
    const res = await chat(post("/api/ai/chat", coachBody(CRISIS), { accept: "application/x-ndjson" }));
    expect(res.status).toBe(503);
    expect(((await res.json()) as { message: string }).message.startsWith(plainNotice(screenCoachMessage(CRISIS).notice!))).toBe(true);
    expect(coachTurn).not.toHaveBeenCalled();
  });

  it("an ordinary message gets 503 with only the try-again text", async () => {
    result = { user: null, error: new AuthRetryableFetchError("Service Unavailable", 503) };
    const res = await chat(post("/api/ai/chat", coachBody(PLAIN_COACH)));
    expect(res.status).toBe(503);
    const body = (await res.json()) as { message: string };
    expect(body.message).toMatch(/still signed in/i);
    expect(body.message).not.toMatch(/988|911|crisis/i);
    expect(coachTurn).not.toHaveBeenCalled();
    expect(serviceUsed).not.toHaveBeenCalled();
  });

  it("a native client's bearer token gets the same 503", async () => {
    result = unreachable();
    const res = await chat(post("/api/ai/chat", coachBody(CRISIS), { authorization: "Bearer header.payload.signature", origin: "" }));
    expect(res.status).toBe(503);
    expect(coachTurn).not.toHaveBeenCalled();
  });

  it("a session that is really missing is still 401", async () => {
    result = { user: null, error: new AuthSessionMissingError() };
    const res = await chat(post("/api/ai/chat", coachBody(CRISIS)));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
    expect(coachTurn).not.toHaveBeenCalled();
  });
});

describe("/api/biblical-ai/ask while Supabase Auth can't be reached", () => {
  it("a crisis question gets 503 with the fixed crisis guidance first, and no question asked", async () => {
    result = unreachable();
    const res = await ask(post("/api/biblical-ai/ask", bibleBody(CRISIS)));
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("5");
    expect(res.headers.get("cache-control")).toContain("no-store");
    const body = (await res.json()) as { ok: boolean; code: string; error: string; crisis?: boolean };
    expect(body.ok).toBe(false);
    expect(body.code).toBe("unavailable");
    expect(body.crisis).toBe(true);
    expect(body.error.startsWith(safetyTextFor(CRISIS, null))).toBe(true);
    expect(body.error).toMatch(/still signed in/i);
    expect(askBiblicalAi).not.toHaveBeenCalled();
    expect(serviceUsed).not.toHaveBeenCalled();
  });

  it("an ordinary question gets 503 with only the try-again text", async () => {
    result = unreachable();
    const res = await ask(post("/api/biblical-ai/ask", bibleBody(PLAIN_BIBLE), { accept: "application/x-ndjson" }));
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string; crisis?: boolean };
    expect(body.crisis).toBeUndefined();
    expect(body.error).toMatch(/still signed in/i);
    expect(body.error).not.toMatch(/988|911|crisis/i);
    expect(askBiblicalAi).not.toHaveBeenCalled();
    expect(serviceUsed).not.toHaveBeenCalled();
  });

  it("a session that is really missing is still 401", async () => {
    result = { user: null, error: new AuthSessionMissingError() };
    const res = await ask(post("/api/biblical-ai/ask", bibleBody(CRISIS)));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
    expect(askBiblicalAi).not.toHaveBeenCalled();
  });
});

describe("the older Bible study helper (/faith/ask, a server action) while Supabase Auth can't be reached", () => {
  it("a crisis question gets the fixed crisis guidance with a try-again error, and no question asked", async () => {
    result = unreachable();
    const r = await askBibleAction(CRISIS, "6f2c4a8e-3b1d-4e5f-9a7b-1c2d3e4f5a6b");
    expect(r.ok).toBe(false);
    expect(r.ok ? null : r.safety).toBe(safetyTextFor(CRISIS));
    expect(r.ok ? "" : r.error).toMatch(/still signed in/i);
    expect(askBible).not.toHaveBeenCalled();
  });

  it("an ordinary question gets only the try-again error", async () => {
    result = unreachable();
    const r = await askBibleAction(PLAIN_BIBLE, "6f2c4a8e-3b1d-4e5f-9a7b-1c2d3e4f5a6b");
    expect(r.ok).toBe(false);
    expect(r.ok ? "x" : r.safety).toBeUndefined();
    expect(askBible).not.toHaveBeenCalled();
  });
});
