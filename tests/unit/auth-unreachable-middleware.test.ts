import { NextRequest } from "next/server";
import { AuthRetryableFetchError, AuthSessionMissingError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * When Supabase Auth can't be reached (the request to it fails, or it answers 5xx), the member's session can't be
 * checked, but it hasn't ended. Load tests and an outage drill both saw signed-in members sent to the sign-in page
 * in that moment, as if they had signed out. A page visit now gets a short "try again" answer (503, Retry-After)
 * instead; a session that is really missing still goes to /login, and server actions still pass through.
 */
let result: { user: { id: string } | null; error: Error | null } = { user: null, error: null };
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: result.user }, error: result.error }),
      getSession: async () => ({ data: { session: null } }),
    },
  }),
}));
const { updateSession } = await import("@/lib/supabase/middleware");
const req = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(new URL(path, "https://app.narrowgate.test"), { method: init.method ?? "GET", headers: init.headers ?? {} });
const ACTION = { method: "POST", headers: { "next-action": "7f3a0c1d2e", accept: "text/x-component" } };
const unreachable = () => ({ user: null, error: new AuthRetryableFetchError("fetch failed", 0) });

beforeEach(() => {
  result = { user: null, error: null };
});

describe("Supabase Auth unreachable", () => {
  it("a protected page answers 503 with Retry-After, not a redirect to /login", async () => {
    result = unreachable();
    const res = await updateSession(req("/train/workout?day=d1"));
    expect(res.headers.get("location")).toBeNull();
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("5");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(await res.text()).toMatch(/still signed in/i);
  });

  it("the same for a gateway error from Auth (502/503/504)", async () => {
    result = { user: null, error: new AuthRetryableFetchError("Bad Gateway", 502) };
    const res = await updateSession(req("/home"));
    expect(res.status).toBe(503);
    expect(res.headers.get("location")).toBeNull();
  });

  it("an app launch from the home screen gets the same answer, not the sign-in page", async () => {
    result = unreachable();
    const res = await updateSession(req("/", { headers: { accept: "text/html", "sec-fetch-dest": "document", cookie: "ngf_member=1" } }));
    expect(res.headers.get("location")).toBeNull();
    expect(res.status).toBe(503);
  });

  it("a server action still passes through to answer for itself", async () => {
    result = unreachable();
    const res = await updateSession(req("/train/workout", ACTION));
    expect(res.headers.get("location")).toBeNull();
    expect(res.status).toBe(200);
  });

  it("a public page is served as before", async () => {
    result = unreachable();
    const res = await updateSession(req("/login"));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("a session that is really missing still goes to /login", async () => {
    result = { user: null, error: new AuthSessionMissingError() };
    const res = await updateSession(req("/home"));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
  });

  it("signed in, nothing changes", async () => {
    result = { user: { id: "member-1" }, error: null };
    const res = await updateSession(req("/home"));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });
});
