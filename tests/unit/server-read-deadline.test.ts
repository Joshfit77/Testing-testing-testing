// @vitest-environment node
import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Server-side database reads have a deadline (src/lib/supabase/internal.ts). Before, a database that accepted the
 * connection but never answered kept a page waiting for as long as the connection lasted (measured: more than 90 s
 * for Home with sign-in healthy). Now a read (GET or HEAD to the REST API) fails after SERVER_READ_DEADLINE_MS; a
 * write is never cut short; a caller's own signal still works; and the REST client doesn't retry the timed-out read.
 */
vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key-for-tests");
vi.stubEnv("SUPABASE_INTERNAL_URL", "");

const { withReadDeadline, eitherSignal, serverClientGlobal, serverDatabaseFetch, SERVER_READ_DEADLINE_MS } = await import("@/lib/supabase/internal");

const REST = "https://abc.supabase.co/rest/v1";
type Seen = { url: string; method: string; signal: AbortSignal | null | undefined };

/** A stand-in for the network that never answers, except by failing when the request's signal is aborted. */
function hangingFetch(seen: Seen[]): typeof fetch {
  return (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    seen.push({ url, method: (init?.method ?? "GET").toUpperCase(), signal: init?.signal });
    return new Promise((_, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) return reject(signal.reason);
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  };
}

/** Settles a promise into a label, so a test can check it is still pending. */
function track(p: Promise<unknown>) {
  const state: { done: boolean; value?: unknown; error?: unknown } = { done: false };
  p.then(
    (value) => Object.assign(state, { done: true, value }),
    (error: unknown) => Object.assign(state, { done: true, error }),
  );
  return state;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the deadline on server-side database reads", () => {
  it("is 6 to 8 seconds", () => {
    expect(SERVER_READ_DEADLINE_MS).toBeGreaterThanOrEqual(6_000);
    expect(SERVER_READ_DEADLINE_MS).toBeLessThanOrEqual(8_000);
  });

  it("a GET that never answers fails at the deadline, not before, as an abort", async () => {
    const seen: Seen[] = [];
    const read = track(withReadDeadline(hangingFetch(seen))(`${REST}/profiles?select=*&id=eq.u1`, { method: "GET" }));
    await vi.advanceTimersByTimeAsync(SERVER_READ_DEADLINE_MS - 1);
    expect(read.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(read.done).toBe(true);
    expect((read.error as Error).name).toBe("AbortError");
    expect((read.error as Error).message).toMatch(/took longer than/);
    // Every read carries a signal (which is also what keeps Next.js from holding its own copy of the response).
    expect(seen[0]!.signal).toBeInstanceOf(AbortSignal);
  });

  it("so does a HEAD (a count) and a read with no method given", async () => {
    const seen: Seen[] = [];
    const f = withReadDeadline(hangingFetch(seen));
    const head = track(f(`${REST}/workout_sessions?select=id`, { method: "HEAD" }));
    const plain = track(f(new URL(`${REST}/meals?select=id`)));
    await vi.advanceTimersByTimeAsync(SERVER_READ_DEADLINE_MS);
    expect((head.error as Error).name).toBe("AbortError");
    expect((plain.error as Error).name).toBe("AbortError");
  });

  it("a read that answers in time is returned as it came", async () => {
    const answer = new Response("[]", { status: 200 });
    const f = withReadDeadline(async () => answer);
    expect(await f(`${REST}/profiles?select=*`, { method: "GET" })).toBe(answer);
  });

  it("once a read's body has been read, its timer is gone: nothing is aborted when the deadline would have passed", async () => {
    const seen: Seen[] = [];
    const f = withReadDeadline(async (input, init) => {
      seen.push({ url: String(input), method: "GET", signal: init?.signal });
      return new Response('[{"id":1}]', { status: 200 });
    });
    const res = await f(`${REST}/profiles?select=*`, { method: "GET" });
    expect(await res.text()).toBe('[{"id":1}]');
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(SERVER_READ_DEADLINE_MS * 2);
    expect(seen[0]!.signal!.aborted).toBe(false);
  });

  it("a response without a body (a HEAD count) clears its timer at once", async () => {
    const f = withReadDeadline(async () => new Response(null, { status: 200, headers: { "content-range": "*/3" } }));
    await f(`${REST}/meals?select=*`, { method: "HEAD" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a body that hasn't been read yet is still bounded: the deadline aborts it", async () => {
    const seen: Seen[] = [];
    const f = withReadDeadline(async (input, init) => {
      seen.push({ url: String(input), method: "GET", signal: init?.signal });
      return new Response('[]', { status: 200 });
    });
    await f(`${REST}/profiles?select=*`, { method: "GET" });
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(SERVER_READ_DEADLINE_MS);
    expect(seen[0]!.signal!.aborted).toBe(true);
  });

  it("writes are never cut short: POST (an RPC or an insert), PATCH, PUT and DELETE go out unchanged", async () => {
    const seen: Seen[] = [];
    const f = withReadDeadline(hangingFetch(seen));
    const writes = [
      track(f(`${REST}/rpc/record_award`, { method: "POST", body: "{}" })),
      track(f(`${REST}/meals`, { method: "POST", body: "{}" })),
      track(f(`${REST}/profiles?id=eq.u1`, { method: "PATCH", body: "{}" })),
      track(f(`${REST}/profiles?id=eq.u1`, { method: "PUT", body: "{}" })),
      track(f(`${REST}/meals?id=eq.m1`, { method: "DELETE" })),
    ];
    await vi.advanceTimersByTimeAsync(SERVER_READ_DEADLINE_MS * 10);
    expect(writes.map((w) => w.done)).toEqual([false, false, false, false, false]);
    expect(seen.map((s) => s.signal)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it("Auth and Storage requests, and other hosts, pass through unchanged (Auth has its own bound)", async () => {
    const seen: Seen[] = [];
    const f = withReadDeadline(hangingFetch(seen));
    const others = [
      track(f("https://abc.supabase.co/auth/v1/user", { method: "GET" })),
      track(f("https://abc.supabase.co/storage/v1/object/progress-photos/a.jpg", { method: "GET" })),
      track(f("https://elsewhere.example/rest/v1/profiles", { method: "GET" })),
    ];
    await vi.advanceTimersByTimeAsync(SERVER_READ_DEADLINE_MS * 2);
    expect(others.map((o) => o.done)).toEqual([false, false, false]);
    expect(seen.map((s) => s.signal)).toEqual([undefined, undefined, undefined]);
  });
});

describe("with the caller's own signal", () => {
  it("the caller stopping first fails the read with the caller's reason, before the deadline", async () => {
    const seen: Seen[] = [];
    const own = new AbortController();
    const read = track(withReadDeadline(hangingFetch(seen))(`${REST}/profiles?select=*`, { method: "GET", signal: own.signal }));
    await vi.advanceTimersByTimeAsync(1_000);
    own.abort(new Error("caller stopped"));
    await vi.advanceTimersByTimeAsync(0);
    expect((read.error as Error).message).toBe("caller stopped");
    // The signal sent is a combination, not the caller's alone (the deadline still applies).
    expect(seen[0]!.signal).not.toBe(own.signal);
  });

  it("a caller's signal that doesn't fire doesn't lift the deadline", async () => {
    const own = new AbortController();
    const read = track(withReadDeadline(hangingFetch([]))(`${REST}/profiles?select=*`, { method: "GET", signal: own.signal }));
    await vi.advanceTimersByTimeAsync(SERVER_READ_DEADLINE_MS);
    expect((read.error as Error).name).toBe("AbortError");
    expect((read.error as Error).message).toMatch(/took longer than/);
    expect(own.signal.aborted).toBe(false);
  });

  it("a Request's own signal counts as the caller's", async () => {
    const own = new AbortController();
    const read = track(withReadDeadline(hangingFetch([]))(new Request(`${REST}/profiles?select=*`, { signal: own.signal })));
    own.abort(new Error("request stopped"));
    await vi.advanceTimersByTimeAsync(0);
    expect((read.error as Error).message).toBe("request stopped");
  });

  it("eitherSignal aborts with whichever fires first, also where AbortSignal.any is missing", async () => {
    const native = AbortSignal.any;
    for (const withAny of [true, false]) {
      if (!withAny) (AbortSignal as { any?: unknown }).any = undefined;
      try {
        const a = new AbortController();
        const b = new AbortController();
        const both = eitherSignal(a.signal, b.signal);
        expect(both.aborted).toBe(false);
        b.abort("b first");
        expect(both.aborted).toBe(true);
        expect(both.reason).toBe("b first");
        const early = new AbortController();
        early.abort("already");
        expect(eitherSignal(early.signal, new AbortController().signal).reason).toBe("already");
      } finally {
        AbortSignal.any = native;
      }
    }
  });
});

describe("through a real Supabase client (the server's clients use serverDatabaseFetch)", () => {
  it("a hung read answers { data: null, error } at the deadline, after one attempt, not four with pauses between", async () => {
    const seen: Seen[] = [];
    vi.stubGlobal("fetch", hangingFetch(seen));
    const client = createClient("https://abc.supabase.co", "anon-key-for-tests", { global: serverClientGlobal(), auth: { persistSession: false, autoRefreshToken: false } });
    const read = track(Promise.resolve(client.from("profiles").select("*").eq("id", "u1").maybeSingle()));
    await vi.advanceTimersByTimeAsync(SERVER_READ_DEADLINE_MS);
    expect(read.done).toBe(true);
    const { data, error } = read.value as { data: unknown; error: { message: string } | null };
    expect(data).toBeNull();
    expect(error?.message).toMatch(/AbortError/);
    // postgrest-js retries a failed GET up to three times unless the failure is an abort.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(seen.filter((s) => s.url.includes("/rest/v1/profiles"))).toHaveLength(1);
  });

  it("a write through the same client is not cut short", async () => {
    const seen: Seen[] = [];
    vi.stubGlobal("fetch", hangingFetch(seen));
    const client = createClient("https://abc.supabase.co", "anon-key-for-tests", { global: { fetch: serverDatabaseFetch }, auth: { persistSession: false, autoRefreshToken: false } });
    const write = track(Promise.resolve(client.from("weight_entries").insert({ weight_kg: 80 })));
    const rpc = track(Promise.resolve(client.rpc("record_award", { a: 1 })));
    await vi.advanceTimersByTimeAsync(SERVER_READ_DEADLINE_MS * 5);
    expect(write.done).toBe(false);
    expect(rpc.done).toBe(false);
  });
});
