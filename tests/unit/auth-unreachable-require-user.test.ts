// @vitest-environment node
import { AuthRetryableFetchError, AuthSessionMissingError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A page or action that needs the member (requireUser) used to read "Supabase Auth couldn't be reached" as "signed
 * out" and redirect to /login. It now throws AuthUnavailableError: a page shows its "couldn't load, try again" state
 * and an action answers with its error, and the member stays signed in. A missing session still redirects.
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
vi.mock("@/server/legal", () => ({ hasCurrentAcceptance: vi.fn(), reacceptRequired: vi.fn() }));

const auth = await import("@/server/auth");
const outcome = () =>
  auth.requireUser().then(
    (u) => `user ${u.id}`,
    (e: unknown) => (e instanceof Redirect ? `redirect ${e.to}` : (e as Error).name),
  );

beforeEach(() => {
  result = { user: null, error: null };
});

describe("requireUser when Supabase Auth can't be reached", () => {
  it("throws AuthUnavailableError instead of redirecting to /login", async () => {
    result = { user: null, error: new AuthRetryableFetchError("fetch failed", 0) };
    expect(await outcome()).toBe("AuthUnavailableError");
  });

  it("the same for a 5xx from Auth", async () => {
    result = { user: null, error: new AuthRetryableFetchError("Service Unavailable", 503) };
    expect(await outcome()).toBe("AuthUnavailableError");
  });

  it("a missing session still redirects to /login", async () => {
    result = { user: null, error: new AuthSessionMissingError() };
    expect(await outcome()).toBe("redirect /login");
  });

  it("a verified member passes", async () => {
    result = { user: { id: "u1" }, error: null };
    expect(await outcome()).toBe("user u1");
  });
});
