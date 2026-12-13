// @vitest-environment node
import { NextRequest, type NextResponse } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Under load, the middleware's sign-in check can pass and the page's own check (requireUser), a moment later, fail
 * because Supabase Auth can't be reached ("fetch failed"). The member hadn't signed out, but the error reached the
 * generic error screen (a 500) instead of the "you're still signed in, try again" page the middleware shows. Now the
 * page sends the member to that page (/try-again: 503, Retry-After, no-store, the crisis link), with the way back.
 *
 * Real Supabase clients, middleware, requireUser and /try-again route, with a stand-in for the network: the first
 * sign-in check (the middleware's) is answered, the next one (the page's) fails as the network does.
 */
vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key-for-tests");
vi.stubEnv("SUPABASE_INTERNAL_URL", "");

// What the page sees of the request: the cookies and the headers the middleware passed on.
let jar: { name: string; value: string }[] = [];
let forwarded = new Headers();
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => jar, set: () => {} }),
  headers: async () => forwarded,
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
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/server/legal", () => ({ hasCurrentAcceptance: vi.fn(), reacceptRequired: vi.fn() }));

const USER = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", email: "m@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
/** How Auth answers each sign-in check, in order; once the list is used up, every check is answered "healthy". */
type Answer = "healthy" | "fetch failed" | "invalid";
let answers: Answer[] = [];
let checks = 0;
vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
  new Headers(init?.headers); // like the platform fetch: a header value it can't send throws before anything is sent
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes("/auth/v1/user")) return Promise.resolve(new Response("{}", { status: 400 }));
  checks += 1;
  const answer = answers.shift() ?? "healthy";
  if (answer === "fetch failed") return Promise.reject(new TypeError("fetch failed"));
  if (answer === "invalid") return Promise.resolve(new Response(JSON.stringify({ code: 403, error_code: "bad_jwt", msg: "invalid JWT" }), { status: 403 }));
  return Promise.resolve(new Response(JSON.stringify(USER), { status: 200 }));
});

const { updateSession } = await import("@/lib/supabase/middleware");
const { requireUser } = await import("@/server/auth");

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const far = () => Math.floor(Date.now() / 1000) + 3600;
const JWT = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: USER.id, amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) - 60 }] })).toString("base64url")}.c2ln`;
const session = (accessToken: string) => [
  { name: "sb-abc-auth-token", value: "base64-" + Buffer.from(JSON.stringify({ access_token: accessToken, refresh_token: "refresh-1", expires_at: far(), expires_in: 3600, token_type: "bearer", user: USER })).toString("base64url") },
];
const ORIGIN = "https://app.narrowgate.test";
const visit = (path: string, cookies: { name: string; value: string }[], headers: Record<string, string> = {}) =>
  new NextRequest(new URL(path, ORIGIN), { headers: { cookie: cookies.map((c) => `${c.name}=${c.value}`).join("; "), ...headers } });

/** The request headers a pass-through middleware response hands on to the page (Next's x-middleware-request-*). */
function handedOn(request: NextRequest, response: NextResponse): Headers {
  const out = new Headers(request.headers);
  for (const name of (response.headers.get("x-middleware-override-headers") ?? "").split(",").filter(Boolean)) {
    const value = response.headers.get(`x-middleware-request-${name}`);
    if (value !== null) out.set(name, value);
  }
  return out;
}

/** The middleware, then the page's own requireUser, as Next runs them for one request. */
async function middlewareThenPage(request: NextRequest, cookies: { name: string; value: string }[]): Promise<{ middleware: NextResponse; page: string }> {
  jar = cookies;
  const middleware = await updateSession(request);
  forwarded = handedOn(request, middleware);
  const page = await requireUser().then(
    (u) => `user ${u.id}`,
    (e: unknown) => (e instanceof Redirect ? `redirect ${e.to}` : `error ${(e as Error).name}`),
  );
  return { middleware, page };
}

beforeEach(() => {
  answers = [];
  checks = 0;
  forwarded = new Headers();
});

describe("the middleware's sign-in check passes, the page's own check can't reach Auth", () => {
  it("the page sends the member to the 'still signed in, try again' page (503), not an error page and not /login", async () => {
    answers = ["healthy", "fetch failed"];
    const path = "/train/workout?day=d1&focus=legs";
    const { middleware, page } = await middlewareThenPage(visit(path, session(JWT)), session(JWT));
    // The middleware let the page through (its check passed); the page's check was the second one.
    expect(middleware.status).toBe(200);
    expect(middleware.headers.get("location")).toBeNull();
    expect(checks).toBe(2);
    // Before: "error AuthUnavailableError", which reached the generic error screen as a 500.
    expect(page).toBe(`redirect /try-again?next=${encodeURIComponent(path)}`);

    // Following the redirect: the outage page, as the middleware itself answers during an outage.
    const location = page.slice("redirect ".length);
    const { GET } = await import("@/app/try-again/route");
    const res = GET(new NextRequest(new URL(location, ORIGIN)));
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("5");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-type")).toMatch(/^text\/html/);
    const html = await res.text();
    expect(html).toMatch(/You're still signed in/);
    expect(html).toContain('<a class="again" href="/train/workout?day=d1&#38;focus=legs">Try again</a>');
    expect(html).toContain('href="/help/crisis">Need help now?');
    expect(html).not.toMatch(/<script/i);
  });

  it("the outage page is the same page the middleware answers with", async () => {
    const { authUnavailableResponse } = await import("@/lib/supabase/middleware");
    const { GET } = await import("@/app/try-again/route");
    const fromMiddleware = authUnavailableResponse(visit("/nutrition?date=2026-12-13", []));
    const fromPage = GET(new NextRequest(new URL(`/try-again?next=${encodeURIComponent("/nutrition?date=2026-12-13")}`, ORIGIN)));
    expect(fromPage.status).toBe(fromMiddleware.status);
    for (const h of ["retry-after", "cache-control", "content-type"]) expect(fromPage.headers.get(h)).toBe(fromMiddleware.headers.get(h));
    expect(await fromPage.text()).toBe(await fromMiddleware.text());
  });

  it("the way back is always a same-site path, whatever the browser sends", async () => {
    const { GET } = await import("@/app/try-again/route");
    for (const next of ["https://evil.example/", "//evil.example/home", "/\t/evil.example", "javascript:alert(1)", null]) {
      const url = new URL("/try-again", ORIGIN);
      if (next !== null) url.searchParams.set("next", next);
      const html = await GET(new NextRequest(url)).text();
      expect(html).toContain('<a class="again" href="/home">Try again</a>');
    }
    // A path header the browser itself sends is replaced by the middleware's own.
    answers = ["healthy", "fetch failed"];
    const { page } = await middlewareThenPage(visit("/progress", session(JWT), { "x-request-path": "//evil.example/" }), session(JWT));
    expect(page).toBe(`redirect /try-again?next=${encodeURIComponent("/progress")}`);
  });

  it("a server action still gets AuthUnavailableError, to answer for itself; logging food says the member is still signed in", async () => {
    answers = ["healthy", "fetch failed"];
    const action = { "next-action": "7f3a0c1d2e", accept: "text/x-component" };
    const { page } = await middlewareThenPage(visit("/nutrition", session(JWT), action), session(JWT));
    expect(page).toBe("error AuthUnavailableError");

    answers = ["fetch failed"];
    forwarded = new Headers(action);
    const { logFoodAction } = await import("@/server/actions/nutrition");
    const result = await logFoodAction({ date: "2026-12-13", mealType: "breakfast", item: { source: "manual", name: "Toast", calories: 100 } });
    expect(result.ok).toBe(false);
    // Before: "Something went wrong. Please try again."
    expect(result.message).toMatch(/still signed in/i);
    expect(result.message).toMatch(/nothing was saved/i);
  });
});

describe("nothing changes for a member who isn't signed in", () => {
  it("no session: the middleware sends a page visit to /login, and so does the page itself", async () => {
    const { middleware, page } = await middlewareThenPage(visit("/home", []), []);
    expect(middleware.status).toBe(307);
    expect(new URL(middleware.headers.get("location")!).pathname).toBe("/login");
    expect(page).toBe("redirect /login");
    expect(checks).toBe(0);
  });

  it("a session Auth rejects at the page's check: /login, not the outage page", async () => {
    answers = ["healthy", "invalid"];
    const { page } = await middlewareThenPage(visit("/home", session(JWT)), session(JWT));
    expect(page).toBe("redirect /login");
  });

  it("a forged token that isn't a JWT is signed out (middleware and page), never read as an outage", async () => {
    const forged = session("not\na-jwt");
    const { middleware, page } = await middlewareThenPage(visit("/home", forged), forged);
    expect(middleware.status).toBe(307);
    expect(new URL(middleware.headers.get("location")!).pathname).toBe("/login");
    expect(page).toBe("redirect /login");
  });
});
