// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The hourly weekly-report job (KI-08). Members who already have this week's report must not use up the per-run
 * allowance, free members' entitlement rows are never read, existence is checked once per page (not once per member),
 * and a run stops starting new members at its deadline so the route is never cut off part-way through one.
 */

type Call = { table: string; ops: [string, unknown[]][] };
const calls: Call[] = [];
let world: { pro: string[]; free: string[]; haveReport: Set<string>; pageCheckFails?: boolean } = { pro: [], free: [], haveReport: new Set() };

function builder(table: string) {
  const call: Call = { table, ops: [] };
  calls.push(call);
  const arg = (name: string) => call.ops.find(([n]) => n === name)?.[1];
  const result = () => {
    if (table === "user_entitlements") {
      const plans = (arg("in")?.[1] as string[]) ?? ["free", "plus", "pro"];
      const all = [...world.pro.map((id) => ({ user_id: id, plan: "pro", valid_until: null })), ...world.free.map((id) => ({ user_id: id, plan: "free", valid_until: null }))]
        .filter((r) => plans.includes(r.plan))
        .sort((a, b) => a.user_id.localeCompare(b.user_id));
      const [from, to] = arg("range") as [number, number];
      return { data: all.slice(from, to + 1), error: null };
    }
    if (table === "profiles") return { data: (arg("in")![1] as string[]).map((id) => ({ id, timezone: "UTC", sleep_goal_minutes: null })), error: null };
    if (table === "weekly_reports") {
      const ins = call.ops.filter(([n]) => n === "in");
      if (ins.length) {
        if (world.pageCheckFails) return { data: null, error: new Error("statement timeout") };
        const ids = ins.find(([, a]) => a[0] === "user_id")![1][1] as string[];
        const weeks = ins.find(([, a]) => a[0] === "week_start")![1][1] as string[];
        return { data: ids.flatMap((id) => weeks.filter(() => world.haveReport.has(id)).map((w) => ({ user_id: id, week_start: w }))), error: null };
      }
      // ensureWeeklyReport's own check: answer "already there" so no AI or data collection runs in this test.
      return { data: { id: "r" }, error: null };
    }
    throw new Error(`unexpected table ${table}`);
  };
  const b: Record<string, unknown> = {};
  for (const op of ["select", "eq", "in", "order", "range", "limit"]) {
    b[op] = (...a: unknown[]) => {
      call.ops.push([op, a]);
      return b;
    };
  }
  b.maybeSingle = async () => result();
  b.then = (resolve: (v: unknown) => void, reject: (e: unknown) => void) => Promise.resolve(result()).then(resolve, reject);
  return b;
}

vi.mock("@/lib/supabase/server", () => ({ getServiceSupabase: () => ({ from: (t: string) => builder(t) }), getServerSupabase: async () => ({}) }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

const { runWeeklyReportJob } = await import("@/server/services/weekly-reports");
const NOW = new Date("2026-11-09T12:00:00Z");
const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}-${String(i).padStart(5, "0")}`);

beforeEach(() => {
  calls.length = 0;
});

describe("weekly report job (KI-08)", () => {
  it("members who already have their report don't use up the run: with 700 Pro and the first 500 done, the other 200 are attempted", async () => {
    const pro = ids("p", 700);
    world = { pro, free: [], haveReport: new Set(pro.slice(0, 500)) };
    const r = await runWeeklyReportJob(NOW, 500);
    expect(r).toMatchObject({ checked: 700, attempted: 200, created: 200, failed: 0, stoppedEarly: false });
  });

  it("reads only plans that include the report, and checks existence once per page", async () => {
    world = { pro: ids("p", 200), free: ids("f", 900), haveReport: new Set() };
    await runWeeklyReportJob(NOW, 500);
    const ent = calls.filter((c) => c.table === "user_entitlements");
    expect(ent.every((c) => c.ops.some(([n, a]) => n === "in" && a[0] === "plan" && !(a[1] as string[]).includes("free")))).toBe(true);
    // 200 Pro rows fill one page exactly, so a second (empty) page is read; no free row ever comes back.
    expect(ent.length).toBe(2);
    const pageChecks = calls.filter((c) => c.table === "weekly_reports" && c.ops.some(([n]) => n === "in"));
    expect(pageChecks.length).toBe(1);
  });

  it("the allowance caps the members attempted, not the members scanned", async () => {
    world = { pro: ids("p", 50), free: [], haveReport: new Set() };
    const r = await runWeeklyReportJob(NOW, 10);
    expect(r.attempted).toBe(10);
    expect(r.stoppedEarly).toBe(true);
  });

  it("a run that serves every due member exactly at its allowance did not stop early", async () => {
    world = { pro: ids("p", 10), free: [], haveReport: new Set() };
    const r = await runWeeklyReportJob(NOW, 10);
    expect(r).toMatchObject({ attempted: 10, created: 10, stoppedEarly: false });
  });

  it("a failed existence check for a page doesn't stop the run: each member is checked on its own instead", async () => {
    world = { pro: ids("p", 5), free: [], haveReport: new Set(), pageCheckFails: true };
    const r = await runWeeklyReportJob(NOW, 500);
    expect(r).toMatchObject({ checked: 5, attempted: 5, created: 5, failed: 0, stoppedEarly: false });
  });

  it("the deadline leaves room for one member's whole provider time limit inside the route's 300 s", async () => {
    const { WEEKLY_JOB_DEADLINE_MS } = await import("@/server/services/weekly-reports");
    const { DEFAULT_PROVIDER_DEADLINE_MS } = await import("@/server/services/provider-deadline");
    expect(WEEKLY_JOB_DEADLINE_MS + DEFAULT_PROVIDER_DEADLINE_MS).toBeLessThan(300_000);
  });

  it("stops starting new members once the deadline has passed", async () => {
    world = { pro: ids("p", 30), free: [], haveReport: new Set() };
    const r = await runWeeklyReportJob(NOW, 500, 0);
    expect(r).toMatchObject({ attempted: 0, created: 0, stoppedEarly: true });
  });
});
