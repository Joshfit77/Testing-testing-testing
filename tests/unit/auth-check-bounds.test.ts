// @vitest-environment node
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Checking a member's sign-in during an outage, with the real Supabase clients and a stand-in for the network. With
 * an expired session, auth-js retries the refresh with growing pauses for up to 30 seconds, so a page waited about 25
 * seconds before its answer (and the AI routes about 50: the middleware and the route each waited). The check is now
 * bounded, and once it gives up no further request reaches the network.
 */
vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key-for-tests");
vi.stubEnv("SUPABASE_INTERNAL_URL", "");

let jar: { name: string; value: string }[] = [];
let requestHeaders = new Headers();
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => jar, set: () => {} }),
  headers: async () => requestHeaders,
}));
class Redirect extends Error {
  constructor(public to: string) {
    super(`redirect ${to}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));
vi.mock("@/server/legal", () => ({ hasCurrentAcceptance: vi.fn(), reacceptRequired: vi.fn() }));

type Mode = "healthy" | "refused" | "hangs";
let mode: Mode = "healthy";
const sent: string[] = [];
const hung: AbortSignal[] = [];
const USER = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", email: "m@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };

// Behaves like the platform fetch where it matters: a header value it can't send throws before anything is sent.
vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
  new Headers(init?.headers);
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  sent.push(url);
  if (mode === "refused") return Promise.reject(new TypeError("fetch failed"));
  if (mode === "hangs")
    return new Promise((_, reject) => {
      const signal = init?.signal;
      if (signal) {
        hung.push(signal);
        signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      }
    });
  const auth = new Headers(init?.headers).get("authorization") ?? "";
  if (url.includes("/auth/v1/user")) {
    if (auth === "Bearer a.b.c") return Promise.resolve(new Response(JSON.stringify({ code: 403, error_code: "bad_jwt", msg: "invalid JWT" }), { status: 403 }));
    return Promise.resolve(new Response(JSON.stringify(USER), { status: 200 }));
  }
  return Promise.resolve(new Response("{}", { status: 400 }));
});

const { updateSession } = await import("@/lib/supabase/middleware");
const { authenticateRequest } = await import("@/server/api-auth");
const { requireUser } = await import("@/server/auth");
const { AUTH_CHECK_DEADLINE_MS } = await import("@/lib/supabase/auth-check");

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const far = () => Math.floor(Date.now() / 1000) + 3600;
const session = (accessToken: string, expiresAt = far()) =>
  [{ name: "sb-abc-auth-token", value: "base64-" + Buffer.from(JSON.stringify({ access_token: accessToken, refresh_token: "refresh-1", expires_at: expiresAt, expires_in: 3600, token_type: "bearer", user: USER })).toString("base64url") }];
const JWT = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: USER.id, amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) - 60 }] })).toString("base64url")}.c2ln`;
const page = (path: string, cookies: { name: string; value: string }[], headers: Record<string, string> = {}) =>
  new NextRequest(new URL(path, "https://app.narrowgate.test"), { headers: { cookie: cookies.map((c) => `${c.name}=${c.value}`).join("; "), ...headers } });
const api = (cookies: { name: string; value: string }[], headers: Record<string, string> = {}) => {
  jar = cookies;
  return new NextRequest(new URL("/api/ai/chat", "https://app.narrowgate.test"), { method: "GET", headers });
};
const outcome = () =>
  requireUser().then(
    (u) => `user ${u.id}`,
    (e: unknown) => (e instanceof Redirect ? `redirect ${e.to}` : (e as Error).name),
  );

beforeEach(() => {
  mode = "healthy";
  sent.length = 0;
  hung.length = 0;
  jar = [];
  requestHeaders = new Headers();
});

describe("the sign-in check is bounded during an outage", () => {
  it("expired session, Auth refusing connections: the page answers 503 within the deadline, and retries stop reaching the network", async () => {
    mode = "refused";
    const started = Date.now();
    const res = await updateSession(page("/home", session(JWT, 1)));
    const took = Date.now() - started;
    expect(res.status).toBe(503);
    expect(took).toBeLessThan(AUTH_CHECK_DEADLINE_MS + 1_500);
    const after = sent.length;
    await new Promise((r) => setTimeout(r, 1_700));
    expect(sent.length).toBe(after);
  }, 20_000);

  it("expired session, Auth refusing connections: the API check and requireUser answer 'unavailable' within the deadline", async () => {
    mode = "refused";
    let started = Date.now();
    expect(await authenticateRequest(api(session(JWT, 1)))).toEqual({ error: "unauthorized", authUnavailable: true });
    expect(Date.now() - started).toBeLessThan(AUTH_CHECK_DEADLINE_MS + 1_500);
    jar = session(JWT, 1);
    // From a server action: AuthUnavailableError, for the action to answer "try again".
    requestHeaders = new Headers({ "next-action": "7f3a0c1d2e" });
    started = Date.now();
    expect(await outcome()).toBe("AuthUnavailableError");
    expect(Date.now() - started).toBeLessThan(AUTH_CHECK_DEADLINE_MS + 1_500);
    // From a page: the "still signed in, try again" page, with the way back.
    requestHeaders = new Headers({ "x-request-path": "/train/workout" });
    started = Date.now();
    expect(await outcome()).toBe(`redirect /try-again?next=${encodeURIComponent("/train/workout")}`);
    expect(Date.now() - started).toBeLessThan(AUTH_CHECK_DEADLINE_MS + 1_500);
  }, 45_000);

  it("Auth not answering at all: 503 at the deadline, and the hung request is cancelled", async () => {
    mode = "hangs";
    const started = Date.now();
    const res = await updateSession(page("/train/workout", session(JWT)));
    expect(res.status).toBe(503);
    expect(Date.now() - started).toBeGreaterThanOrEqual(AUTH_CHECK_DEADLINE_MS - 50);
    expect(Date.now() - started).toBeLessThan(AUTH_CHECK_DEADLINE_MS + 1_500);
    expect(hung.length).toBeGreaterThan(0);
    expect(hung.every((s) => s.aborted)).toBe(true);
  }, 20_000);
});
