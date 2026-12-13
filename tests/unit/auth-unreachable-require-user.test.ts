// @vitest-environment node
import { AuthRetryableFetchError, AuthSessionMissingError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A page or action that needs the member (requireUser) used to read "Supabase Auth couldn't be reached" as "signed
 * out" and redirect to /login. Now the member stays signed in: a server action gets AuthUnavailableError and answers
 * with its own "try again", and a page is sent to the "still signed in, try again" page (/try-again, a 503) with the
 * way back. A missing session still redirects to /login, for both.
 */
let result: { user: { id: string } | null; error: Error | null } = { user: null, error: null };
vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: async () => ({
    auth: {
      getUser: async () => ({ data: { user: result.user }, error: result.error }),
      getSession: async () => ({ data: { session: null } }),
    },
  }),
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
let requestHeaders = new Headers();
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));
const PAGE = () => new Headers({ "x-request-path": "/train/workout?day=d1" });
const ACTION = () => new Headers({ "next-action": "7f3a0c1d2e", "x-request-path": "/train/workout?day=d1" });
vi.mock("@/server/legal", () => ({ hasCurrentAcceptance: vi.fn(), reacceptRequired: vi.fn() }));

const auth = await import("@/server/auth");
const outcome = () =>
  auth.requireUser().then(
    (u) => `user ${u.id}`,
    (e: unknown) => (e instanceof Redirect ? `redirect ${e.to}` : (e as Error).name),
  );

beforeEach(() => {
  result = { user: null, error: null };
  requestHeaders = PAGE();
});

describe("requireUser when Supabase Auth can't be reached", () => {
  it("a server action gets AuthUnavailableError instead of a redirect to /login", async () => {
    requestHeaders = ACTION();
    result = { user: null, error: new AuthRetryableFetchError("fetch failed", 0) };
    expect(await outcome()).toBe("AuthUnavailableError");
  });

  it("the same for a 5xx from Auth", async () => {
    requestHeaders = ACTION();
    result = { user: null, error: new AuthRetryableFetchError("Service Unavailable", 503) };
    expect(await outcome()).toBe("AuthUnavailableError");
  });

  it("a page goes to the outage page with the way back, not to /login", async () => {
    result = { user: null, error: new AuthRetryableFetchError("fetch failed", 0) };
    expect(await outcome()).toBe(`redirect /try-again?next=${encodeURIComponent("/train/workout?day=d1")}`);
    result = { user: null, error: new AuthRetryableFetchError("Service Unavailable", 503) };
    expect(await outcome()).toBe(`redirect /try-again?next=${encodeURIComponent("/train/workout?day=d1")}`);
  });

  it("a page's way back is always a same-site path (Home when it isn't one, or is missing)", async () => {
    result = { user: null, error: new AuthRetryableFetchError("fetch failed", 0) };
    requestHeaders = new Headers({ "x-request-path": "//evil.example/home" });
    expect(await outcome()).toBe(`redirect /try-again?next=${encodeURIComponent("/home")}`);
    requestHeaders = new Headers();
    expect(await outcome()).toBe(`redirect /try-again?next=${encodeURIComponent("/home")}`);
  });

  it("a missing session still redirects to /login, from a page or an action", async () => {
    result = { user: null, error: new AuthSessionMissingError() };
    expect(await outcome()).toBe("redirect /login");
    requestHeaders = ACTION();
    expect(await outcome()).toBe("redirect /login");
  });

  it("a verified member passes", async () => {
    result = { user: { id: "u1" }, error: null };
    expect(await outcome()).toBe("user u1");
    requestHeaders = ACTION();
    expect(await outcome()).toBe("user u1");
  });
});
