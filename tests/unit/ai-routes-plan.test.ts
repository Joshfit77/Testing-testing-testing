// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The AI routes accept two kinds of session (src/server/api-auth.ts): the browser cookie, and a bearer access
 * token for native / API clients. The member's plan must be read through whichever session authenticated the
 * request. Reading it through the cookie client on a bearer request runs as an anonymous visitor, finds no
 * entitlement row (RLS) and refuses a paying member as "free".
 */

type Row = Record<string, unknown> | null;

/** A minimal Supabase client stand-in: every query on `table` resolves to the row given for it (or none). */
function stubClient(rows: Record<string, Row>) {
  const client = {
    from(table: string) {
      const result = { data: rows[table] ?? null, error: null };
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq", "order", "limit", "gte", "lte", "in", "update", "insert", "delete"]) chain[m] = () => chain;
      chain.maybeSingle = async () => result;
      chain.single = async () => result;
      chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows[table] ? [rows[table]] : [], error: null }).then(resolve);
      return chain;
    },
  };
  return client;
}

const authenticateRequest = vi.fn();
const getServerSupabase = vi.fn();
const coachTurn = vi.fn();
const analyzeFoodPhoto = vi.fn();

class AiError extends Error {
  constructor(
    public code: string,
    message: string,
    public retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

// Only the authentication itself is mocked; the plan lookup under test is the real one.
vi.mock("@/server/api-auth", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/api-auth")>()), authenticateRequest: (...args: unknown[]) => authenticateRequest(...args) }));
vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: (...args: unknown[]) => getServerSupabase(...args),
  getServiceSupabase: () => stubClient({}),
  getTokenSupabase: () => stubClient({}),
}));
vi.mock("@/server/services/ai-coach", async () => {
  const { aiAllowance } = await import("@/lib/domain/plans");
  return {
    AiError,
    AI_ERROR_STATUS: { not_entitled: 403, quota: 429, provider: 502, not_configured: 503 },
    coachTurn: (...args: unknown[]) => coachTurn(...args),
    // The photo routes check the plan's AI allowance before reading the upload (ai-photo-guard.ts): the real rule, no legacy terms.
    getAiAllowance: async (_userId: string, plan: Parameters<typeof aiAllowance>[0]) => aiAllowance(plan),
  };
});
vi.mock("@/server/services/food-photo", () => ({ analyzeFoodPhoto: (...args: unknown[]) => analyzeFoodPhoto(...args) }));
// Meal photo is behind the strict `meal_photo` flag (src/server/meal-photo.ts): on for these tests unless one says otherwise.
const mealPhotoFlag = { on: true };
vi.mock("@/server/meal-photo", () => ({ MEAL_PHOTO_FLAG: "meal_photo", MEAL_PHOTO_OFF_MESSAGE: "Meal photo isn't available.", mealPhotoFlagOn: async () => mealPhotoFlag.on }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

const { POST: chat } = await import("@/app/api/ai/chat/route");
const { POST: foodPhoto } = await import("@/app/api/ai/food-photo/route");
const { NextRequest } = await import("next/server");

const turnResult = {
  conversationId: "c1",
  userMessage: { id: "m1", role: "user", content: "hi", proposal: null, proposal_status: null, created_at: "2026-10-31T00:00:00Z" },
  assistantMessage: { id: "m2", role: "assistant", content: "hello", proposal: null, proposal_status: null, created_at: "2026-10-31T00:00:01Z" },
  usage: { used: 1, limit: 150 },
};

function chatRequest(headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost/api/ai/chat", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ conversationId: null, message: "How is my bench going?", mode: "chat" }),
  });
}

describe("AI routes read the plan through the authenticated session", () => {
  beforeEach(() => {
    authenticateRequest.mockReset();
    getServerSupabase.mockReset();
    coachTurn.mockReset();
    analyzeFoodPhoto.mockReset();
    mealPhotoFlag.on = true;
    // The cookie client of a bearer request has no session: under RLS it sees no entitlement row at all.
    getServerSupabase.mockResolvedValue(stubClient({}));
    coachTurn.mockResolvedValue(turnResult);
  });

  it("a Pro member on a bearer token is coached as Pro", async () => {
    const session = stubClient({ user_entitlements: { plan: "pro", valid_until: null } });
    authenticateRequest.mockResolvedValue({ user: { id: "u-pro" }, supabase: session, via: "bearer" });
    const res = await chat(chatRequest({ authorization: "Bearer token" }));
    expect(res.status).toBe(200);
    expect(coachTurn).toHaveBeenCalledTimes(1);
    expect(coachTurn.mock.calls[0]![0]).toMatchObject({ userId: "u-pro", plan: "pro", supabase: session });
  });

  it("every coach turn is given a deadline inside the route's time limit, streamed or not", async () => {
    const { maxDuration } = await import("@/app/api/ai/chat/route");
    const { COACH_TURN_DEADLINE_MS, CHAT_REQUEST_OPTIONS } = await import("@/lib/coach/prompt");
    expect(COACH_TURN_DEADLINE_MS).toBeLessThan(maxDuration * 1000);
    expect(CHAT_REQUEST_OPTIONS.maxRetries).toBe(1);
    const session = stubClient({ user_entitlements: { plan: "pro", valid_until: null } });
    authenticateRequest.mockResolvedValue({ user: { id: "u-pro" }, supabase: session, via: "bearer" });
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await chat(chatRequest({ authorization: "Bearer token" }));
    await chat(chatRequest({ authorization: "Bearer token", accept: "application/x-ndjson" }));
    expect(timeout).toHaveBeenCalledTimes(2);
    expect(timeout).toHaveBeenCalledWith(COACH_TURN_DEADLINE_MS);
    for (const call of coachTurn.mock.calls) expect(call[0].signal).toBeInstanceOf(AbortSignal);
    timeout.mockRestore();
  });

  it("a cookie session is read the same way, and a lapsed entitlement counts as Free", async () => {
    const session = stubClient({ user_entitlements: { plan: "pro", valid_until: "2026-01-01T00:00:00Z" } });
    authenticateRequest.mockResolvedValue({ user: { id: "u-lapsed" }, supabase: session, via: "cookie" });
    const res = await chat(chatRequest({ origin: "http://localhost" }));
    expect(res.status).toBe(200);
    expect(coachTurn.mock.calls[0]![0]).toMatchObject({ userId: "u-lapsed", plan: "free" });
  });

  /** A hand-built multipart body (the jsdom FormData isn't the one the request parser expects). */
  const photoRequest = (bytes: Uint8Array) => {
    const boundary = "----ngf-test-boundary";
    const head = new TextEncoder().encode(`--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="meal.png"\r\nContent-Type: image/png\r\n\r\n`);
    const tail = new TextEncoder().encode(`\r\n--${boundary}--\r\n`);
    const body = new Uint8Array([...head, ...bytes, ...tail]);
    return new NextRequest("http://localhost/api/ai/food-photo", {
      method: "POST",
      headers: { authorization: "Bearer token", "content-type": `multipart/form-data; boundary=${boundary}`, "content-length": String(body.length) },
      body,
    });
  };
  // A real 1 × 1 PNG: the server decodes and re-encodes every photo before it goes to the AI.
  const PNG_1X1 = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));

  it("the food-photo route uses the same session for the plan", async () => {
    const session = stubClient({ user_entitlements: { plan: "pro", valid_until: null } });
    authenticateRequest.mockResolvedValue({ user: { id: "u-photo" }, supabase: session, via: "bearer" });
    analyzeFoodPhoto.mockResolvedValue({ is_food: true, items: [], summary: "ok", questions: [] });
    const res = await foodPhoto(photoRequest(PNG_1X1));
    expect(res.status).toBe(200);
    expect(analyzeFoodPhoto).toHaveBeenCalledTimes(1);
    // (supabase, userId, plan, photo, notes): the photo arrives re-encoded as JPEG.
    expect(analyzeFoodPhoto.mock.calls[0]![0]).toBe(session);
    expect(analyzeFoodPhoto.mock.calls[0]![1]).toBe("u-photo");
    expect(analyzeFoodPhoto.mock.calls[0]![2]).toBe("pro");
    expect(analyzeFoodPhoto.mock.calls[0]![3]).toMatchObject({ mediaType: "image/jpeg" });
  });

  it("a Free member's upload is refused on the plan before the photo is read or decoded", async () => {
    const session = stubClient({ user_entitlements: { plan: "free", valid_until: null } });
    authenticateRequest.mockResolvedValue({ user: { id: "u-free-photo" }, supabase: session, via: "bearer" });
    const request = photoRequest(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]));
    const formData = vi.spyOn(request, "formData");
    const res = await foodPhoto(request);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("not_entitled");
    expect(formData).not.toHaveBeenCalled();
    expect(analyzeFoodPhoto).not.toHaveBeenCalled();
  });

  it("with the meal_photo flag off, refuses a Pro member before the plan is read, the upload parsed or the AI called", async () => {
    mealPhotoFlag.on = false;
    const session = stubClient({ user_entitlements: { plan: "pro", valid_until: null } });
    const from = vi.spyOn(session, "from");
    authenticateRequest.mockResolvedValue({ user: { id: "u-photo" }, supabase: session, via: "bearer" });
    const request = photoRequest(PNG_1X1);
    const formData = vi.spyOn(request, "formData");
    const res = await foodPhoto(request);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_available", message: "Meal photo isn't available." });
    expect(from).not.toHaveBeenCalled();
    expect(formData).not.toHaveBeenCalled();
    expect(analyzeFoodPhoto).not.toHaveBeenCalled();
  });

  it("with the flag off, a signed-out caller is still told to sign in (nothing about the feature is revealed)", async () => {
    mealPhotoFlag.on = false;
    authenticateRequest.mockResolvedValue({ error: "unauthorized" });
    const res = await foodPhoto(photoRequest(PNG_1X1));
    expect(res.status).toBe(401);
    expect(analyzeFoodPhoto).not.toHaveBeenCalled();
  });

  it("refuses a file that only looks like an image, without calling the AI", async () => {
    const session = stubClient({ user_entitlements: { plan: "pro", valid_until: null } });
    authenticateRequest.mockResolvedValue({ user: { id: "u-photo" }, supabase: session, via: "bearer" });
    // A PNG signature with nothing decodable after it passes the byte sniff but not the server's decode.
    const res = await foodPhoto(photoRequest(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])));
    expect(res.status).toBe(415);
    expect(analyzeFoodPhoto).not.toHaveBeenCalled();
  });
});
