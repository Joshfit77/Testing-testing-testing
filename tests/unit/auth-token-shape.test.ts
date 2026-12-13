// @vitest-environment node
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Checking a member's sign-in, with the real Supabase clients and a stand-in for the network.
 *
 * A session cookie whose access token can't be sent in a header (a line break, a character outside Latin-1) made
 * fetch throw before anything was sent, and auth-js reads a thrown fetch as "Auth unreachable": anyone could forge such
 * a cookie and get the outage answers (the "still signed in" page, crisis screening on the AI routes) while Auth was
 * healthy. A token that isn't a JWT now counts as signed out, as Auth itself would answer.
 */
vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key-for-tests");
vi.stubEnv("SUPABASE_INTERNAL_URL", "");

let jar: { name: string; value: string }[] = [];
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => jar, set: () => {} }),
  headers: async () => new Headers(),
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
});

describe("a token that isn't a JWT is signed out, not an outage", () => {
  for (const [label, token] of [["a line break", "abc\ndef"], ["a character outside Latin-1", "abc☃"]] as const) {
    it(`middleware, token with ${label}: /login, and Auth is not asked`, async () => {
      for (const path of ["/home", "/progress"]) {
        const res = await updateSession(page(path, session(token)));
        expect(res.status, path).toBe(307);
        expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
      }
      const launch = await updateSession(page("/", session(token), { accept: "text/html", "sec-fetch-dest": "document" }));
      expect(launch.status).not.toBe(503);
      expect(sent.filter((u) => u.includes("/auth/v1/user"))).toEqual([]);
    });

    it(`API cookie path and requireUser, token with ${label}: unauthorized (no outage flag) and /login`, async () => {
      const auth = await authenticateRequest(api(session(token)));
      expect(auth).toEqual({ error: "unauthorized" });
      jar = session(token);
      expect(await outcome()).toBe("redirect /login");
    });
  }

  it("API bearer path: a token that isn't a JWT is unauthorized without a request to Auth", async () => {
    const auth = await authenticateRequest(api([], { authorization: "Bearer not-a-jwt" }));
    expect(auth).toEqual({ error: "unauthorized" });
    expect(sent).toEqual([]);
  });

  it("a JWT-shaped token Auth rejects is still /login; a valid one still passes", async () => {
    expect((await updateSession(page("/home", session("a.b.c")))).status).toBe(307);
    const ok = await updateSession(page("/home", session(JWT)));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("location")).toBeNull();
  });

  it("during a real outage a JWT-shaped session still gets the 503 page", async () => {
    mode = "refused";
    const res = await updateSession(page("/home", session(JWT)));
    expect(res.status).toBe(503);
    expect(await authenticateRequest(api(session(JWT)))).toEqual({ error: "unauthorized", authUnavailable: true });
  });
});
