import "server-only";
import { getServiceSupabase } from "@/lib/supabase/server";
import { logError } from "@/server/log";

/** Names of the scheduled jobs that record their runs in public.job_runs (migration 118). */
export type JobName = "expire-old-sessions" | "weekly-report" | "ai-retention" | "billing-reconcile";

/** Only small numbers and short words go in a run's detail: counts, never member data. */
function sanitize(detail: Record<string, unknown>): Record<string, number | boolean | string> {
  const out: Record<string, number | boolean | string> = {};
  for (const [k, v] of Object.entries(detail).slice(0, 20)) {
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "boolean") out[k] = v;
    else if (typeof v === "string" && /^[a-z0-9_.-]{0,40}$/i.test(v)) out[k] = v;
  }
  return out;
}

/**
 * Records one run of a scheduled job, for the readiness check's "jobs" check and alert J4. Best effort: a failure to
 * record is logged and never fails the job itself.
 */
export async function recordJobRun(job: JobName, ok: boolean, detail: Record<string, unknown> = {}): Promise<void> {
  try {
    const { error } = await getServiceSupabase().rpc("record_job_run", { p_job: job, p_ok: ok, p_detail: sanitize(detail) });
    if (error) logError("jobs.record", { name: "JobRecordError", code: error.code, message: error.message }, { job });
  } catch (err) {
    logError("jobs.record", err, { job });
  }
}
