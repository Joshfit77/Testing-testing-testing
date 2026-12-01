// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The private preview serves everything behind one address: browsers reach the test database through the app
 * (NEXT_PUBLIC_SUPABASE_URL ends in /_sb), and the server sends the same requests straight to the database
 * (SUPABASE_INTERNAL_URL). Outside a preview, nothing changes.
 */
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("server-side database requests in a preview", () => {
  it("go to the internal address, with the path and options kept; other requests are untouched", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://name-3000.app.github.dev/_sb");
    vi.stubEnv("SUPABASE_INTERNAL_URL", "http://127.0.0.1:54321/");
    const seen: { url: string; method?: string }[] = [];
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: typeof input === "string" ? input : input instanceof URL ? input.href : input.url, method: init?.method ?? (input instanceof Request ? input.method : undefined) });
      return new Response("ok");
    });
    const { serverSupabaseFetch, serverSupabaseGlobal } = await import("@/lib/supabase/internal");
    expect(serverSupabaseFetch).toBeTypeOf("function");
    await serverSupabaseFetch!("https://name-3000.app.github.dev/_sb/rest/v1/profiles?select=id", { method: "GET" });
    await serverSupabaseFetch!(new URL("https://name-3000.app.github.dev/_sb/auth/v1/user"));
    await serverSupabaseFetch!(new Request("https://name-3000.app.github.dev/_sb/storage/v1/object/x", { method: "POST", body: "data" }));
    await serverSupabaseFetch!("https://example.com/elsewhere");
    expect(seen).toEqual([
      { url: "http://127.0.0.1:54321/rest/v1/profiles?select=id", method: "GET" },
      { url: "http://127.0.0.1:54321/auth/v1/user", method: undefined },
      { url: "http://127.0.0.1:54321/storage/v1/object/x", method: "POST" },
      { url: "https://example.com/elsewhere", method: undefined },
    ]);
    expect(serverSupabaseGlobal({ headers: { Authorization: "Bearer t" } })).toMatchObject({ headers: { Authorization: "Bearer t" }, fetch: serverSupabaseFetch });
  });

  it("is off unless the preview sets the internal address", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
    vi.stubEnv("SUPABASE_INTERNAL_URL", "");
    const { serverSupabaseFetch, serverSupabaseGlobal } = await import("@/lib/supabase/internal");
    expect(serverSupabaseFetch).toBeUndefined();
    expect(serverSupabaseGlobal()).toEqual({});
    expect(serverSupabaseGlobal({ headers: { a: "b" } })).toEqual({ headers: { a: "b" } });
  });
});
