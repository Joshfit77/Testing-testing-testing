import { publicEnv } from "@/lib/env";

/**
 * A preview served behind one private address (GitHub Codespaces, scripts/preview/): the browser reaches the test
 * database through the app's own address (NEXT_PUBLIC_SUPABASE_URL ends in /_sb, which the preview's front door sends
 * on to the database), so nothing but the app's address is exposed. That address needs the owner's GitHub sign-in,
 * which the server itself doesn't have, so the server sends the same requests straight to the database at
 * SUPABASE_INTERNAL_URL. Every Supabase client keeps the one public address, so session cookies and signed file links
 * are the same on both sides. Unset everywhere else, where this does nothing.
 */
const internalUrl = loopbackOnly((process.env.SUPABASE_INTERNAL_URL ?? "").replace(/\/$/, ""));

/**
 * The address only counts when it is on this machine (http or https to localhost, 127.0.0.1 or ::1), like the other
 * test stand-ins: a mistaken or planted value can't send every server request, service key included, elsewhere (SEC-17).
 */
export function loopbackOnly(url: string): string {
  if (!url) return "";
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^\[|\]$/g, "");
    return (u.protocol === "http:" || u.protocol === "https:") && ["localhost", "127.0.0.1", "::1"].includes(host) ? url : "";
  } catch {
    return "";
  }
}

/** `fetch` for server-side Supabase clients: the public address swapped for the internal one when a preview sets it. */
export const serverSupabaseFetch: typeof fetch | undefined =
  internalUrl && publicEnv.supabaseUrl
    ? (input, init) => {
        const from = publicEnv.supabaseUrl.replace(/\/$/, "");
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (!url.startsWith(from)) return fetch(input, init);
        const to = `${internalUrl}${url.slice(from.length)}`;
        return typeof input === "string" || input instanceof URL ? fetch(to, init) : fetch(new Request(to, input), init);
      }
    : undefined;

/** The `global` option for a server-side Supabase client (merged with any headers it sets). */
export function serverSupabaseGlobal<T extends Record<string, unknown>>(extra?: T): (T & { fetch?: typeof fetch }) | { fetch?: typeof fetch } {
  return serverSupabaseFetch ? { ...(extra ?? {}), fetch: serverSupabaseFetch } : (extra ?? {});
}

/**
 * How long one server-side database read may take: a GET or HEAD to the Supabase REST API (a select, a count, or an
 * RPC called with `get: true`, which PostgREST runs read-only). A healthy read takes milliseconds. Without a bound, a
 * database that accepted the connection but never answered kept a page waiting for as long as the connection lasted.
 */
export const SERVER_READ_DEADLINE_MS = 8_000;

/**
 * What a read that passed SERVER_READ_DEADLINE_MS fails with. Named "AbortError" on purpose: the REST client
 * (postgrest-js) retries a failed GET up to three times, each with a fresh deadline, unless the failure is an abort,
 * so a hung database would otherwise hold a page for about four deadlines plus the pauses between them. The client
 * answers it like any other failed request: `{ data: null, error }`.
 */
export class ServerReadDeadlineError extends Error {
  constructor(ms: number) {
    super(`The database read took longer than ${ms} ms`);
    this.name = "AbortError";
  }
}

function urlOf(input: string | URL | Request): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

/** A GET or HEAD to the Supabase REST API (at the public address; the preview's internal one is swapped in later). */
function isDatabaseRead(input: string | URL | Request, init?: RequestInit): boolean {
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  if (method !== "GET" && method !== "HEAD") return false;
  const base = publicEnv.supabaseUrl.replace(/\/$/, "");
  return Boolean(base) && urlOf(input).startsWith(`${base}/rest/v1/`);
}

/** A signal that aborts when either one does (AbortSignal.any where the runtime has it). */
export function eitherSignal(a: AbortSignal, b: AbortSignal): AbortSignal {
  if (typeof AbortSignal.any === "function") return AbortSignal.any([a, b]);
  const both = new AbortController();
  const first = a.aborted ? a : b.aborted ? b : null;
  if (first) both.abort(first.reason);
  else for (const s of [a, b]) s.addEventListener("abort", () => both.abort(s.reason), { once: true });
  return both.signal;
}

/**
 * `base` with SERVER_READ_DEADLINE_MS on every database read. A caller's own signal still works: the read stops at
 * whichever comes first, and a read the caller stopped fails as before. Writes (POST, PATCH, PUT, DELETE, including any
 * RPC sent as a POST) are never cut short: stopping the wait doesn't stop the database, so a write that went through
 * would be reported as failed and tried again. Auth and Storage requests pass through unchanged (Auth has its own
 * bound, src/lib/supabase/auth-check.ts). Every read now carries a signal, so Next.js no longer de-duplicates these
 * requests within a render (it only does that for requests without one); none of the pages measured relied on that.
 * That also stopped those responses' bodies being copied and kept for the rest of the render. The rest of the memory
 * growth under sustained load came from finished renders keeping later ones alive, fixed in
 * src/lib/abort-reason-stacks.ts.
 *
 * The timer stops once the body has been read (or at once when there is none), so a finished read isn't held, or
 * aborted, until the deadline passes.
 */
export function withReadDeadline(base: typeof fetch, ms = SERVER_READ_DEADLINE_MS): typeof fetch {
  return async (input, init) => {
    if (!isDatabaseRead(input, init)) return base(input, init);
    // Like AbortSignal.timeout (it also covers reading the body, after the response has started), but on the ordinary
    // timer, so tests can step it; unref'd, so it never keeps the process alive.
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(new ServerReadDeadlineError(ms)), ms);
    (timer as { unref?: () => void }).unref?.();
    const own = init?.signal ?? (input instanceof Request ? input.signal : null);
    let res: Response;
    try {
      res = await base(input, { ...init, signal: own ? eitherSignal(own, deadline.signal) : deadline.signal });
    } catch (err) {
      clearTimeout(timer);
      if (deadline.signal.aborted && !own?.aborted) throw new ServerReadDeadlineError(ms);
      throw err;
    }
    return stopTimerWhenRead(res, timer);
  };
}

const BODY_READERS = ["text", "json", "arrayBuffer", "blob", "bytes"] as const;

/** `res`, whose deadline `timer` is cleared at once if it has no body, else when one of its body readers settles. */
function stopTimerWhenRead(res: Response, timer: ReturnType<typeof setTimeout>): Response {
  const stop = () => clearTimeout(timer);
  if (!res.body) {
    stop();
    return res;
  }
  for (const name of BODY_READERS) {
    const read = (res as unknown as Record<string, unknown>)[name];
    if (typeof read !== "function") continue;
    Object.defineProperty(res, name, {
      configurable: true,
      writable: true,
      value: (...args: unknown[]) => (read.apply(res, args) as Promise<unknown>).finally(stop),
    });
  }
  return res;
}

/**
 * `fetch` for every server-side Supabase client: the preview's internal address where one is set
 * (serverSupabaseFetch), and a deadline on database reads (withReadDeadline).
 */
export const serverDatabaseFetch: typeof fetch = withReadDeadline(serverSupabaseFetch ?? ((input, init) => fetch(input, init)));

/** The `global` option for a server-side Supabase client: serverDatabaseFetch, with any headers it sets. */
export function serverClientGlobal<T extends Record<string, unknown>>(extra?: T): T & { fetch: typeof fetch } {
  return { ...((extra ?? {}) as T), fetch: serverDatabaseFetch };
}
