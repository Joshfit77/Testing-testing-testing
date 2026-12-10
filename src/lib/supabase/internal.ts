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
