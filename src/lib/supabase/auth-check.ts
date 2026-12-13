import { publicEnv } from "@/lib/env";
import { serverSupabaseFetch, serverSupabaseGlobal } from "@/lib/supabase/internal";

const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/;

/** A Supabase access token is a JWT: three base64url parts separated by dots. */
export function jwtShaped(token: string): boolean {
  return JWT_SHAPE.test(token);
}

function urlOf(input: string | URL | Request): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

function authorizationOf(input: string | URL | Request, init?: RequestInit): string | null {
  const headers = init?.headers ?? (input instanceof Request ? input.headers : undefined);
  if (!headers) return null;
  if (headers instanceof Headers) return headers.get("authorization");
  const entries = Array.isArray(headers) ? headers : Object.entries(headers);
  const found = entries.find(([name]) => name.toLowerCase() === "authorization");
  return found ? String(found[1]) : null;
}

/**
 * What Supabase Auth answers for a token that isn't a JWT at all (403 bad_jwt). A token that can't even be sent in a
 * header (a line break or a character outside Latin-1, from a forged cookie or Authorization header) made fetch throw
 * before anything was sent, and auth-js reads any thrown fetch as "Auth unreachable"; it is answered here as Auth
 * would answer it, so it counts as signed out, never as an outage.
 */
function malformedTokenResponse(): Response {
  return new Response(JSON.stringify({ code: 403, error_code: "bad_jwt", msg: "invalid JWT: token is malformed" }), {
    status: 403,
    headers: { "Content-Type": "application/json", "x-sb-error-code": "bad_jwt" },
  });
}

/**
 * `fetch` for a Supabase client that acts for a member. Only requests to Supabase Auth are touched: a session check
 * whose token isn't a JWT is answered as Auth would answer it. Everything else, including database requests through
 * the same client, is passed on unchanged.
 */
export function authCheckFetch(): typeof fetch {
  const base = serverSupabaseFetch ?? ((input: string | URL | Request, init?: RequestInit) => fetch(input, init));
  const authBase = `${publicEnv.supabaseUrl.replace(/\/$/, "")}/auth/v1/`;
  return (input, init) => {
    const url = urlOf(input);
    if (!url.startsWith(authBase)) return base(input, init);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (method === "GET" && url.slice(authBase.length).split("?")[0] === "user") {
      const authorization = authorizationOf(input, init);
      if (authorization?.startsWith("Bearer ") && !jwtShaped(authorization.slice(7))) return Promise.resolve(malformedTokenResponse());
    }
    return base(input, init);
  };
}

/** The `global` option for a Supabase client that acts for a member (see authCheckFetch), with any `headers`. */
export function authCheckGlobal(options: { headers?: Record<string, string> } = {}) {
  return { ...serverSupabaseGlobal(options.headers ? { headers: options.headers } : undefined), fetch: authCheckFetch() };
}
