// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Small security corrections from the engineering handoff (10 December 2026):
 * SEC-17 the preview's internal database address is honoured only on this machine;
 * SEC-08 API requests signed in by cookie get the same maximum sign-in age as pages and bearer requests;
 * SEC-19 the coach chat route refuses oversized bodies before reading them;
 * SEC-18 the USDA key is sent in a header, never in the URL.
 */
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock("@/lib/supabase/server");
});

describe("SEC-17: internal database address is loopback only", () => {
  it("accepts localhost, 127.0.0.1 and ::1 over http(s); refuses anything else", async () => {
    const { loopbackOnly } = await import("@/lib/supabase/internal");
    for (const ok of ["http://127.0.0.1:54321", "http://localhost:54321", "https://localhost", "http://[::1]:54321"]) expect(loopbackOnly(ok), ok).toBe(ok);
    for (const bad of ["https://db.example.com", "http://127.0.0.1.evil.com", "http://10.0.0.5:54321", "ftp://127.0.0.1", "not a url", ""]) expect(loopbackOnly(bad), bad).toBe("");
  });

  it("a non-loopback SUPABASE_INTERNAL_URL turns nothing on", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
    vi.stubEnv("SUPABASE_INTERNAL_URL", "https://db.example.com");
    const { serverSupabaseFetch, serverSupabaseGlobal } = await import("@/lib/supabase/internal");
    expect(serverSupabaseFetch).toBeUndefined();
    expect(serverSupabaseGlobal()).toEqual({});
  });
});

describe("SEC-08: cookie-authenticated API requests respect the maximum sign-in age", () => {
  const token = (signedInSecondsAgo: number) =>
    `h.${Buffer.from(JSON.stringify({ sub: "u1", amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) - signedInSecondsAgo }] })).toString("base64url")}.s`;

  async function authWith(accessToken: string) {
    vi.doMock("@/lib/supabase/server", () => ({
      getServerSupabase: async () => ({
        auth: {
          getUser: async () => ({ data: { user: { id: "u1" } }, error: null }),
          getSession: async () => ({ data: { session: { access_token: accessToken } } }),
        },
      }),
      getTokenSupabase: () => ({}),
    }));
    const { authenticateRequest } = await import("@/server/api-auth");
    const { NextRequest } = await import("next/server");
    return authenticateRequest(new NextRequest("http://localhost/api/x", { method: "GET" }));
  }

  it("a sign-in older than 30 days is refused; a recent one gets through", async () => {
    expect(await authWith(token(31 * 86400))).toEqual({ error: "unauthorized" });
    vi.resetModules();
    const ok = await authWith(token(86400));
    expect(ok).toMatchObject({ user: { id: "u1" }, via: "cookie" });
  });
});

describe("SEC-19: capped body reads", () => {
  it("returns the text under the cap and null past it, cancelling the rest", async () => {
    const { readCapped } = await import("@/server/read-capped");
    expect(await readCapped(new Request("http://x", { method: "POST", body: "hello" }), 10)).toBe("hello");
    let cancelled = false;
    const big = new ReadableStream<Uint8Array>({
      pull(c) {
        c.enqueue(new Uint8Array(1024));
      },
      cancel() {
        cancelled = true;
      },
    });
    // A streamed body with no content-length is still stopped at the cap.
    expect(await readCapped(new Request("http://x", { method: "POST", body: big, duplex: "half" } as RequestInit), 4096)).toBeNull();
    expect(cancelled).toBe(true);
  });

  it("the coach chat route answers 413 for a 40 KB body and still validates a normal one", async () => {
    vi.doMock("@/server/api-auth", () => ({ authenticateRequest: async () => ({ user: { id: "u1" }, supabase: {}, via: "cookie" }), planForAuth: async () => "pro" }));
    const { POST } = await import("@/app/api/ai/chat/route");
    const { NextRequest } = await import("next/server");
    const huge = JSON.stringify({ conversationId: null, message: "x".repeat(40_000) });
    expect((await POST(new NextRequest("http://localhost/api/ai/chat", { method: "POST", body: huge }))).status).toBe(413);
    const res = await POST(new NextRequest("http://localhost/api/ai/chat", { method: "POST", body: JSON.stringify({ conversationId: "not-a-uuid", message: "hi" }) }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("invalid_request");
    vi.doUnmock("@/server/api-auth");
  });
});

describe("SEC-18: the USDA key never appears in a URL", () => {
  it("search and lookup send it as X-Api-Key", async () => {
    vi.stubEnv("USDA_FDC_API_KEY", "test-key-123");
    const seen: { url: string; headers: Record<string, string> }[] = [];
    vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
      seen.push({ url: String(input), headers: init?.headers as Record<string, string> });
      return new Response(JSON.stringify({ foods: [] }), { status: 200 });
    });
    const { searchFoods, getFood } = await import("@/server/services/food-database");
    await searchFoods("oats");
    await getFood("123");
    expect(seen).toHaveLength(2);
    for (const s of seen) {
      expect(s.url).not.toMatch(/api_key|test-key-123/);
      expect(s.headers["X-Api-Key"]).toBe("test-key-123");
    }
  });
});
