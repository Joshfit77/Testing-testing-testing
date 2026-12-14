import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OPENING_LAUNCH_COOKIE } from "@/lib/opening";

/**
 * The private preview's front door answers "/" itself and sends each arrival to /demo/enter, so the app's middleware
 * never sees a launch. When the sample member's sign-in fails, the arrival ends on /login, where the opening plays
 * only if a launch ended there: that redirect must carry the launch mark (docs/OPENING.md, "Where a launch goes").
 */
const state = { demo: true, account: { email: "sample@example.test", password: "x" } as { email: string; password: string } | null, signInError: null as Error | null, signedInAs: null as string | null };
vi.mock("@/server/demo", () => ({ isDemoMode: () => state.demo, demoAccount: () => state.account }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ delete: () => {} }) }));
vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: async () => ({
    auth: {
      getUser: async () => ({ data: { user: state.signedInAs ? { email: state.signedInAs } : null } }),
      signOut: async () => ({ error: null }),
      signInWithPassword: async () => ({ error: state.signInError }),
    },
  }),
}));

const { GET } = await import("@/app/demo/enter/route");

const PAGE = { accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" };
const FETCH = { accept: "*/*", "sec-fetch-dest": "empty", "sec-fetch-mode": "cors" };
const enter = (headers: Record<string, string>, query = "") => GET(new NextRequest(new URL(`/demo/enter${query}`, "https://preview.narrowgate.test"), { headers }));
const where = (res: Response) => new URL(res.headers.get("location")!).pathname;

describe("/demo/enter and the opening", () => {
  beforeEach(() => {
    state.demo = true;
    state.account = { email: "sample@example.test", password: "x" };
    state.signInError = null;
    state.signedInAs = null;
  });

  it("marks the launch when the sample sign-in fails and the arrival lands on sign-in", async () => {
    state.signInError = new Error("Invalid login credentials");
    const res = await enter(PAGE);
    expect(res.status).toBe(303);
    expect(where(res)).toBe("/login");
    const mark = res.cookies.get(OPENING_LAUNCH_COOKIE);
    expect(mark?.value).toBe("1");
    expect(mark?.maxAge).toBeLessThanOrEqual(30);
    expect(mark?.httpOnly).toBeFalsy();
  });

  it("marks the launch when no sample account is configured", async () => {
    state.account = null;
    const res = await enter(PAGE);
    expect(where(res)).toBe("/login");
    expect(res.cookies.get(OPENING_LAUNCH_COOKIE)?.value).toBe("1");
  });

  it("leaves the normal path as it was: Home, where the opening plays on every full load, gets no mark", async () => {
    const res = await enter(PAGE);
    expect(where(res)).toBe("/home");
    expect(res.cookies.get(OPENING_LAUNCH_COOKIE)).toBeUndefined();
    state.signedInAs = "sample@example.test";
    expect((await enter(PAGE, "?next=/faith")).cookies.get(OPENING_LAUNCH_COOKIE)).toBeUndefined();
  });

  it("never marks a request that isn't a page load", async () => {
    state.signInError = new Error("Invalid login credentials");
    const res = await enter(FETCH);
    expect(where(res)).toBe("/login");
    expect(res.cookies.get(OPENING_LAUNCH_COOKIE)).toBeUndefined();
  });

  it("does not exist outside a demo server", async () => {
    state.demo = false;
    expect((await enter(PAGE)).status).toBe(404);
  });
});
