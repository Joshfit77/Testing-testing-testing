/**
 * A database read that a loader can't do without failed (a network error, a 5xx, or no answer within the read
 * deadline, src/lib/supabase/internal.ts). Thrown instead of carrying on with nothing, which would show "no workouts",
 * "0 eaten" or "no program yet" as if it were true. A page turns it into the "try again" page (outageOnReadError in
 * src/server/auth.ts). Only the scope is kept, never the query or the member's data.
 */
export class DatabaseReadError extends Error {
  constructor(public readonly scope: string, cause?: unknown) {
    super(`A database read failed (${scope})`, cause === undefined ? undefined : { cause });
    this.name = "DatabaseReadError";
  }
}

/** A read result as supabase-js returns it: `status` is the HTTP status, 0 when no answer came (network error, deadline). */
export interface ReadResult {
  error: unknown;
  status?: number;
}

/**
 * Whether a read failed because the database couldn't be reached or answered with a server error: no answer (status 0:
 * a network error or the read deadline) or a 5xx. A 4xx (a query the database refused) is not an outage and keeps the
 * behaviour it had before (an empty result), so a coding mistake isn't reported to members as "try again".
 */
export function isReadOutage(result: ReadResult): boolean {
  if (!result.error) return false;
  const status = result.status;
  return typeof status !== "number" || status === 0 || status >= 500;
}

/** Throws DatabaseReadError when any of the results is a read that failed for an outage (isReadOutage). */
export function assertRead(scope: string, ...results: ReadResult[]): void {
  const failed = results.find(isReadOutage);
  if (failed) throw new DatabaseReadError(scope, failed.error);
}
