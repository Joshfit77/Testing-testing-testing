/**
 * The same remote-host rule as ngf_remote_guard (scripts/ops/backup-lib.sh), for the TypeScript operations scripts that
 * read or rewrite member data with the service-role key: this computer is allowed; any other host only with the flag
 * --i-understand-this-is-remote AND NGF_CONFIRM_REMOTE_HOST set to exactly that host name. No wildcards, no partial
 * matches.
 */

export const REMOTE_FLAG = "--i-understand-this-is-remote";

/** This computer only: localhost, an IPv4 literal 127.x.y.z or ::1. DNS names that merely start with "127." are remote. */
export function isLoopbackHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  return h === "localhost" || h === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}

/** The host of a Supabase URL, or null when the URL can't be read. */
export function hostOf(url: string): string | null {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    return host || null;
  } catch {
    return null;
  }
}

/**
 * Why the script must not run against `url`, or null when it may. A remote host needs both the flag in `argv` and
 * NGF_CONFIRM_REMOTE_HOST naming exactly that host (one or several names separated by spaces).
 */
export function remoteRefusal(what: string, url: string, argv: readonly string[], env: Record<string, string | undefined>): string | null {
  const host = hostOf(url);
  if (!host) return `refusing: the ${what} address is not a valid URL.`;
  if (isLoopbackHost(host)) return null;
  const kind = /\.supabase\.(co|com|net)$/i.test(host) ? "a hosted Supabase project (treated as production)" : "a hosted database or service";
  const confirmed = (env.NGF_CONFIRM_REMOTE_HOST ?? "").split(/\s+/).includes(host);
  if (!argv.includes(REMOTE_FLAG) || !confirmed) {
    return `refusing: the ${what} (${host}) is ${kind}, not this computer. If that is really intended, pass ${REMOTE_FLAG} AND set NGF_CONFIRM_REMOTE_HOST to exactly '${host}'.`;
  }
  return null;
}

/** Whether a typed answer confirms an action on `host`: the exact host name, nothing else (surrounding spaces ignored). */
export function typedHostConfirms(answer: string | null | undefined, host: string): boolean {
  return typeof answer === "string" && answer.trim() === host;
}
