import { safeNextPath } from "@/lib/safe-redirect";
import { CRISIS_HELP_PATH } from "@/lib/safety/crisis-help-path";

/**
 * The "you're still signed in, try again" page shown while Supabase Auth can't be reached. Two places answer with it:
 * the middleware, when its own sign-in check fails, and the /try-again route, where a page whose sign-in check failed
 * after the middleware's had passed (requireUser in src/server/auth.ts) sends the member. A page itself can't answer
 * 503 in Next.js (a server component can only redirect, or show "not found"; any other error is a 500), so it
 * redirects here instead. No sign-in is needed for this page and it shows nothing of the member's.
 */
export const AUTH_UNAVAILABLE_PATH = "/try-again";

/**
 * The path and query of the page a request asked for, set on the request by the middleware (which overwrites any value
 * the browser sent) so a page can send the member back to it. Only ever used through safeNextPath.
 */
export const REQUEST_PATH_HEADER = "x-request-path";

/** Headers of the outage page: 503, a retry hint, and never stored by a browser or a cache. */
export const AUTH_UNAVAILABLE_HEADERS = { "Content-Type": "text/html; charset=utf-8", "Retry-After": "5", "Cache-Control": "no-store" } as const;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Where a page whose sign-in check couldn't reach Auth sends the member: the outage page, with the way back. */
export function authUnavailableLocation(requestedPath: string | null | undefined): string {
  return `${AUTH_UNAVAILABLE_PATH}?next=${encodeURIComponent(safeNextPath(requestedPath))}`;
}

/**
 * The page itself. "Try again" goes to `again` (made a same-site path first). It needs no script (the content
 * security policy allows inline styles only), and it carries the "Need help now?" link to the static crisis numbers,
 * which are public and need no sign-in.
 */
export function authUnavailableHtml(again: string): string {
  const href = escapeHtml(safeNextPath(again));
  return `<!doctype html>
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
<a class="again" href="${href}">Try again</a>
<a class="help" href="${CRISIS_HELP_PATH}">Need help now?<span class="sr"> Emergency and crisis numbers</span></a>
</main>
</body>
</html>
`;
}
