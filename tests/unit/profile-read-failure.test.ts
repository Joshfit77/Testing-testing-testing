// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A profile read that failed (a network error, a 5xx, or the read deadline) used to come back as "no profile", and
 * requireOnboardedUser sent the member, who had finished onboarding long ago, to /onboarding (measured 5 of 5 with the
 * REST API answering 503). A failed read is now an outage like an unreachable Auth: a page goes to the "still signed
 * in, try again" page with the way back, and a server action gets an error its "try again" handling already answers.
 * A profile row that really isn't there still goes to onboarding.
 */
type ProfileAnswer = { data: Record<string, unknown> | null; error: { message: string; code?: string } | null; status: number };
let profileAnswer: ProfileAnswer = { data: null, error: null, status: 200 };
let profileReads = 0;
vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "u1" } }, error: null }),
      getSession: async () => ({ data: { session: null } }),
    },
    from: (table: string) => {
      if (table !== "profiles") throw new Error(`unexpected table ${table}`);
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => {
          profileReads += 1;
          return profileAnswer;
        },
      };
      return chain;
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
vi.mock("@/server/legal", () => ({ hasCurrentAcceptance: vi.fn(async () => true), reacceptRequired: vi.fn(() => false) }));

const PAGE = () => new Headers({ "x-request-path": "/home?tab=today" });
const ACTION = () => new Headers({ "next-action": "7f3a0c1d2e", "x-request-path": "/nutrition" });
const auth = await import("@/server/auth");
const { assertRead, isReadOutage, isReadOutageError, DatabaseReadError } = await import("@/lib/supabase/read-error");

const outcome = (p: Promise<unknown>) =>
  p.then(
    (r) => `ok ${JSON.stringify(r)}`,
    (e: unknown) => (e instanceof Redirect ? `redirect ${e.to}` : `error ${(e as Error).name}`),
  );

// As supabase-js answers them: status 0 when no answer came (it catches the fetch error), else the HTTP status.
const FAILURES: [string, Omit<ProfileAnswer, "data">][] = [
  ["a network error", { error: { message: "TypeError: fetch failed", code: "" }, status: 0 }],
  ["a 5xx", { error: { message: "Service Unavailable", code: "503" }, status: 503 }],
  ["the read deadline", { error: { message: "AbortError: The database read took longer than 8000 ms", code: "" }, status: 0 }],
];

beforeEach(() => {
  requestHeaders = PAGE();
  profileAnswer = { data: null, error: null, status: 200 };
  profileReads = 0;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("requireOnboardedUser when the profile can't be read", () => {
  for (const [what, failure] of FAILURES) {
    it(`${what}: a page goes to the "try again" page with the way back, never to /onboarding`, async () => {
      profileAnswer = { data: null, ...failure };
      // Before: "redirect /onboarding".
      expect(await outcome(auth.requireOnboardedUser())).toBe(`redirect /try-again?next=${encodeURIComponent("/home?tab=today")}`);
    });
  }

  // PostgREST answers 401 for a JWT it can't accept (PGRST301/PGRST303: a signing-key change, clock skew) and 403 for a
  // request its role may not make: neither says whether the row exists. Before: "redirect /onboarding" for every member.
  for (const status of [401, 403]) {
    it(`a ${status} (the database didn't accept the request): the "try again" page, never /onboarding`, async () => {
      profileAnswer = { data: null, error: { message: "JWT expired", code: status === 401 ? "PGRST303" : "42501" }, status };
      expect(await outcome(auth.requireOnboardedUser())).toBe(`redirect /try-again?next=${encodeURIComponent("/home?tab=today")}`);
      requestHeaders = ACTION();
      expect(await outcome(auth.getProfile("u1"))).toBe("error DataUnavailableError");
    });
  }

  it("a server action gets an error that its existing 'try again' handling (AuthUnavailableError) answers", async () => {
    requestHeaders = ACTION();
    profileAnswer = { data: null, ...FAILURES[1]![1] };
    const err = await auth.requireOnboardedUser().then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(auth.AuthUnavailableError);
    expect((err as Error).name).toBe("DataUnavailableError");
  });

  it("requireAdmin: a failed read is the outage page too, not 'not an admin' (Home)", async () => {
    profileAnswer = { data: null, ...FAILURES[0]![1] };
    expect(await outcome(auth.requireAdmin())).toBe(`redirect /try-again?next=${encodeURIComponent("/home?tab=today")}`);
  });

  it("getProfile itself: a failed read is never returned as null ('no profile')", async () => {
    profileAnswer = { data: null, ...FAILURES[2]![1] };
    expect(await outcome(auth.getProfile("u1"))).toMatch(/^redirect \/try-again/);
    requestHeaders = ACTION();
    expect(await outcome(auth.getProfile("u1"))).toBe("error DataUnavailableError");
  });

  it("the outage is logged once per place and interval, without the query or the member", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 3_600_000 });
    try {
      profileAnswer = { data: null, ...FAILURES[1]![1] };
      await outcome(auth.requireOnboardedUser());
      const lines = warn.mock.calls.map((c) => JSON.parse(c[0] as string) as Record<string, unknown>).filter((l) => l.scope === "data.unavailable");
      expect(lines.map((l) => [l.where, l.route])).toEqual([["page", "/home"]]);
      expect(JSON.stringify(warn.mock.calls)).not.toMatch(/tab=|u1/);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("unchanged when the profile is read", () => {
  it("no profile row: onboarding, as before", async () => {
    profileAnswer = { data: null, error: null, status: 200 };
    expect(await outcome(auth.requireOnboardedUser())).toBe("redirect /onboarding");
  });

  it("a 4xx (a query the database refused, not an outage) keeps its old meaning: no profile", async () => {
    profileAnswer = { data: null, error: { message: "Bad Request", code: "PGRST100" }, status: 400 };
    expect(await outcome(auth.getProfile("u1"))).toBe("ok null");
  });

  it("a profile that hasn't finished onboarding: onboarding, as before", async () => {
    profileAnswer = { data: { id: "u1", onboarding_completed_at: null }, error: null, status: 200 };
    expect(await outcome(auth.requireOnboardedUser())).toBe("redirect /onboarding");
  });

  it("an onboarded member passes, from a page or an action", async () => {
    profileAnswer = { data: { id: "u1", onboarding_completed_at: "2026-01-02T00:00:00Z", role: "member" }, error: null, status: 200 };
    expect(await outcome(auth.requireOnboardedUser())).toMatch(/^ok .*"onboarding_completed_at":"2026-01-02T00:00:00Z"/);
    requestHeaders = ACTION();
    expect(await outcome(auth.requireOnboardedUser())).toMatch(/^ok /);
    expect(profileReads).toBeGreaterThan(0);
  });
});

describe("which failed reads are an outage", () => {
  it("no answer (status 0) or a 5xx is; a success or a 4xx isn't", () => {
    expect(isReadOutage({ error: { message: "fetch failed" }, status: 0 })).toBe(true);
    expect(isReadOutage({ error: { message: "x" }, status: 500 })).toBe(true);
    expect(isReadOutage({ error: { message: "x" }, status: 504 })).toBe(true);
    expect(isReadOutage({ error: null, status: 200 })).toBe(false);
    expect(isReadOutage({ error: { message: "x" }, status: 400 })).toBe(false);
    expect(isReadOutage({ error: { message: "x" }, status: 406 })).toBe(false);
  });
  it("an error a loader threw as it got it: no answer, or PostgREST unable to reach the database, is; a 4xx isn't", () => {
    // As supabase-js builds them: no answer gives an empty code and "<ErrorName>: <message>".
    expect(isReadOutageError({ message: "AbortError: The database read took longer than 8000 ms", details: "", hint: "", code: "" })).toBe(true);
    expect(isReadOutageError({ message: "TypeError: fetch failed", details: "", hint: "", code: "" })).toBe(true);
    expect(isReadOutageError({ message: "Could not connect", code: "PGRST000" })).toBe(true);
    expect(isReadOutageError({ message: "schema cache", code: "PGRST002" })).toBe(true);
    expect(isReadOutageError({ message: "canceling statement due to statement timeout", code: "57014" })).toBe(true);
    expect(isReadOutageError(new DatabaseReadError("dashboard"))).toBe(true);
    expect(isReadOutageError({ message: "column x does not exist", code: "42703" })).toBe(false);
    expect(isReadOutageError({ message: "JWT expired", code: "PGRST303" })).toBe(false);
    expect(isReadOutageError({ message: "Bad Request", code: "" })).toBe(false);
    expect(isReadOutageError(new Error("something else"))).toBe(false);
    expect(isReadOutageError(null)).toBe(false);
  });
  it("outageOnReadError: such an error is the 'try again' page; anything else is thrown on unchanged", async () => {
    const noAnswer = { message: "AbortError: The database read took longer than 8000 ms", details: "", hint: "", code: "" };
    expect(await outcome(auth.outageOnReadError(noAnswer))).toBe(`redirect /try-again?next=${encodeURIComponent("/home?tab=today")}`);
    const refused = { message: "column x does not exist", code: "42703" };
    expect(await auth.outageOnReadError(refused).catch((e: unknown) => e)).toBe(refused);
  });
  it("assertRead throws only for an outage, naming the scope and nothing else", () => {
    expect(() => assertRead("dashboard", { error: null, status: 200 }, { error: { message: "x" }, status: 400 })).not.toThrow();
    expect(() => assertRead("dashboard", { error: null, status: 200 }, { error: { message: "q" }, status: 503 })).toThrow(DatabaseReadError);
    expect(() => assertRead("dashboard", { error: { message: "q" }, status: 0 })).toThrow("A database read failed (dashboard)");
  });
});
