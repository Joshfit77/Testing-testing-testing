import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { authCheckGlobal, getUserWithin } from "@/lib/supabase/auth-check";
import { safeNextPath } from "@/lib/safe-redirect";
import { sessionMaxAgeDays, sessionTooOld } from "@/lib/auth/session-age";
import { OPENING_LAUNCH_COOKIE, OPENING_LAUNCH_COOKIE_MAX_AGE, RETURNING_COOKIE } from "@/lib/opening";
import { CRISIS_HELP_PATH } from "@/lib/safety/crisis-help-path";

// Every signed-in area. A signed-out visit is sent to /login with `next` (path + query) so signing in
// lands back on the same screen instead of bouncing to /home.
export const PROTECTED_PREFIXES = ["/home", "/train", "/run", "/coach", "/nutrition", "/progress", "/calendar", "/plan", "/faith", "/profile", "/friends", "/search", "/onboarding", "/admin", "/preview-guide"];
const AUTH_PAGES = ["/login", "/signup"];

/**
 * A launch: the full page load of "/" (the iPhone app's address, a typed address or a bookmark), not an in-app
 * navigation, a prefetch or a form action. Next.js removes its own navigation headers (RSC, Next-Router-*) before
 * middleware runs, so this goes by what the browser says: a page load asks for HTML and, where the browser sends
 * Fetch Metadata (Safari 16.4+, Chrome), is a navigation to a document. A page load the service worker (public/sw.js)
 * passes on keeps the "navigate" mode but loses the "document" destination, so either one counts. The app's own
 * fetches (any type accepted, mode "cors", destination "empty") are neither.
 */
export function isLaunch(request: NextRequest): boolean {
  if (request.method !== "GET" || request.nextUrl.pathname !== "/") return false;
  if (!(request.headers.get("accept") ?? "").includes("text/html")) return false;
  const dest = request.headers.get("sec-fetch-dest");
  const mode = request.headers.get("sec-fetch-mode");
  return !dest || dest === "document" || mode === "navigate";
}

/** Marks the response to a launch, so the opening plays over the page the launch ends on (src/lib/opening.ts). */
export function markLaunch(response: NextResponse, request: NextRequest): NextResponse {
  response.cookies.set(OPENING_LAUNCH_COOKIE, "1", {
    path: "/",
    maxAge: OPENING_LAUNCH_COOKIE_MAX_AGE,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    httpOnly: false, // read and removed by the opening's head script
  });
  return response;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * The answer to a page visit while Supabase Auth can't be reached (the request to it failed, or it answered 5xx). The
 * member's session can't be checked, but it hasn't ended, so this is not the sign-in page: a short "still signed in,
 * try again" page (503, Retry-After), never the protected page itself. It needs no script (the content security
 * policy allows inline styles only), and it carries the "Need help now?" link to the static crisis numbers, which
 * are public and need no sign-in. Any session cookie Supabase refreshed on the way is kept.
 */
export function authUnavailableResponse(request: NextRequest, refreshed?: NextResponse): NextResponse {
  const again = escapeHtml(safeNextPath(request.nextUrl.pathname + request.nextUrl.search));
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#090909">
<title>Try again · Narrow Gate Fitness</title>
<style>
:root { color-scheme: dark; }
body { margin: 0; min-height: 100dvh; display: flex; align-items: center; justify-content: center; background: #090909; color: #fff; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; padding: 24px; box-sizing: border-box; }
main { max-width: 420px; text-align: center; }
h1 { font-size: 26px; margin: 0 0 8px; }
p { color: #b7b7b7; line-height: 1.5; margin: 0 0 8px; }
a { display: inline-flex; align-items: center; min-height: 44px; margin-top: 16px; padding: 0 22px; border-radius: 12px; font-weight: 700; font-size: 15px; text-decoration: none; }
a:focus-visible { outline: 2px solid #E6C76E; outline-offset: 3px; }
.again { background: linear-gradient(135deg,#E6C76E,#C9A54C 50%,#8C7139); color: #0b0b0b; }
.help { border: 1px solid #C9A54C; color: #E6C76E; margin-left: 8px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
</head>
<body>
<main>
<h1>You're still signed in</h1>
<p role="status">We couldn't reach the server just now, so this page couldn't load. Try again in a moment.</p>
<a class="again" href="${again}">Try again</a>
<a class="help" href="${CRISIS_HELP_PATH}">Need help now?<span class="sr"> Emergency and crisis numbers</span></a>
</main>
</body>
</html>
`;
  const response = new NextResponse(html, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8", "Retry-After": "5", "Cache-Control": "no-store" },
  });
  for (const c of refreshed?.cookies.getAll() ?? []) response.cookies.set(c);
  return response;
}

/**
 * Refreshes the Supabase session cookie and guards protected routes. On a launch it sends someone who has signed in
 * on this device before, and is signed out now, to sign-in rather than the welcome page, and signed-in people Home
 * (from there to onboarding if it isn't finished, by the (app) layout); a new person gets the welcome page.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  // Over HTTPS the session cookies are marked Secure, so a browser never sends them over plain HTTP (F-14).
  const httpsOnly = request.nextUrl.protocol === "https:";

  // The sign-in check is bounded (src/lib/supabase/auth-check.ts): an outage answers within seconds, and a token that
  // isn't a JWT is signed out rather than read as an outage.
  const deadline = new AbortController();
  const supabase = createServerClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, {
    global: authCheckGlobal({ deadline: deadline.signal }),
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, { ...options, secure: httpsOnly || options?.secure });
      },
    },
  });

  // getUser() validates the JWT with Supabase Auth rather than trusting the cookie.
  const verified = await getUserWithin(() => supabase.auth.getUser(), deadline);
  let user = verified.data.user;
  // Supabase Auth couldn't be reached (a network failure or a 5xx; auth-js marks both as retryable). Without a session
  // cookie getUser answers "session missing" without a request, so this only happens to someone who has one.
  const authUnreachable = !user && isAuthRetryableFetchError(verified.error);

  // A sign-in lasts SESSION_MAX_AGE_DAYS (30 by default), however often it is refreshed (F-14): past that, this device
  // is signed out here and asked to sign in again. The age comes from the token getUser just validated.
  if (user) {
    const token = (await supabase.auth.getSession()).data.session?.access_token;
    if (sessionTooOld(token, Date.now(), sessionMaxAgeDays(process.env.SESSION_MAX_AGE_DAYS))) {
      await supabase.auth.signOut({ scope: "local" });
      user = null;
      const path = request.nextUrl.pathname;
      const serverAction = request.method === "POST" && request.headers.has("next-action");
      if (!serverAction && PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) {
        const url = request.nextUrl.clone();
        url.pathname = "/login";
        url.search = "";
        url.searchParams.set("notice", "session_expired");
        const redirect = NextResponse.redirect(url);
        for (const c of response.cookies.getAll()) redirect.cookies.set(c);
        return redirect;
      }
    }
  }

  const path = request.nextUrl.pathname;
  const launch = isLaunch(request);
  const secure = request.nextUrl.protocol === "https:";
  // An outage is not a sign-out: a protected page visit or a launch gets "try again", not the sign-in page. A server
  // action still answers for itself (below), and public pages are served as before.
  if (authUnreachable && !(request.method === "POST" && request.headers.has("next-action")) && (launch || PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`)))) {
    return authUnavailableResponse(request, response);
  }
  if (!user && launch && request.cookies.get(RETURNING_COOKIE)?.value === "1" && !request.nextUrl.searchParams.has("deleted")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    return markLaunch(redirect, request);
  }
  // Remembered on this device once someone has signed in here (a hint for the launch above, not a credential).
  if (user && request.cookies.get(RETURNING_COOKIE)?.value !== "1") {
    response.cookies.set(RETURNING_COOKIE, "1", { path: "/", maxAge: 365 * 24 * 3600, sameSite: "lax", secure, httpOnly: true });
  }
  // Signed in: the launch goes Home from here (and on to onboarding if it isn't finished). The page would redirect
  // too, but a page's redirect response leaves out the cookies set here, and with them the launch mark.
  if (user && launch) {
    const url = request.nextUrl.clone();
    url.pathname = "/home";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    return markLaunch(redirect, request);
  }
  if (launch) markLaunch(response, request);
  const isProtected = PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));

  // A server action (a POST carrying Next's action header) authenticates itself: every action checks the member, and
  // an action can be called through any page, public ones included, so this redirect never protected one. Redirecting
  // it sent the whole app to /login in the middle of a workout when the sign-in ran out (the backup's own "signed
  // out" answer never arrived); the action now answers, and pages are still guarded as before.
  const serverAction = request.method === "POST" && request.headers.has("next-action");
  if (!user && isProtected && !serverAction) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", path + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  if (user && AUTH_PAGES.includes(path)) {
    // Already signed in: go where the login was meant to lead (e.g. an old tab's /login?next=/run).
    const target = safeNextPath(request.nextUrl.searchParams.get("next"));
    const url = request.nextUrl.clone();
    const [pathname, query = ""] = target.split("?");
    url.pathname = pathname!;
    url.search = query ? `?${query}` : "";
    return NextResponse.redirect(url);
  }
  return response;
}
