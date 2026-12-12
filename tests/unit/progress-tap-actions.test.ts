import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * PROGRESS-9: the goal Done/Archive buttons and the calendar's "Reset" button returned nothing whatever happened, and
 * the button treats nothing as success, so a failed change looked done. They now report a failure, as the other
 * one-tap progress actions do. A stand-in for the database answers each call with the result the test sets.
 */
const ME = "3f1c6a52-1b2c-4d3e-8f90-123456789abc";
const GOAL = "0b5c4f0e-7a51-4c55-9a43-3f0f6a1f2b10";
const DAY = "6d1e2f3a-4b5c-4d6e-8f70-0123456789ab";

const db = { result: { data: [] as unknown[] | null, error: null as { message: string } | null }, calls: [] as string[] };

function table(name: string) {
  const q: Record<string, unknown> = {};
  for (const m of ["update", "delete", "select", "eq", "in"]) {
    q[m] = (..._args: unknown[]) => {
      db.calls.push(`${name}.${m}`);
      return q;
    };
  }
  q.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(db.result).then(resolve, reject);
  return q;
}

vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ from: table }) }));
vi.mock("@/server/auth", () => ({
  requireUser: async () => ({ id: ME }),
  getProfile: async () => ({ unit_system: "metric", timezone: "UTC" }),
  getUserPlan: async () => "free",
}));
vi.mock("@/server/services/schedule", () => ({ loadProgramSchedule: async () => null, skipMissedSessions: async () => ({ ok: false, reason: "n/a" }) }));
vi.mock("@/server/log", () => ({ logError: () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

beforeEach(() => {
  db.result = { data: [], error: null };
  db.calls = [];
});

describe("goal status buttons report failures (setGoalStatusAction)", () => {
  it("reports success when the goal was updated", async () => {
    const { setGoalStatusAction } = await import("@/server/actions/progress");
    db.result = { data: [{ id: GOAL }], error: null };
    expect(await setGoalStatusAction(form({ id: GOAL, status: "completed" }))).toMatchObject({ ok: true });
  });

  it("reports an error when the database refuses the change", async () => {
    const { setGoalStatusAction } = await import("@/server/actions/progress");
    db.result = { data: null, error: { message: "permission denied" } };
    expect(await setGoalStatusAction(form({ id: GOAL, status: "completed" }))).toMatchObject({ ok: false, message: expect.stringMatching(/couldn't/i) });
  });

  it("reports an error when the goal is gone (removed in another tab)", async () => {
    const { setGoalStatusAction } = await import("@/server/actions/progress");
    db.result = { data: [], error: null };
    expect(await setGoalStatusAction(form({ id: GOAL, status: "archived" }))).toMatchObject({ ok: false });
  });

  it("reports an error for a malformed request instead of nothing", async () => {
    const { setGoalStatusAction } = await import("@/server/actions/progress");
    expect(await setGoalStatusAction(form({ id: "nope", status: "completed" }))).toMatchObject({ ok: false });
    expect(db.calls).toEqual([]);
  });
});

describe("calendar Reset reports failures (resetPlannedSessionAction)", () => {
  it("reports success when the session is back on its usual day", async () => {
    const { resetPlannedSessionAction } = await import("@/server/actions/calendar");
    expect(await resetPlannedSessionAction(form({ dayId: DAY }))).toMatchObject({ ok: true });
    expect(db.calls).toContain("planned_session_overrides.delete");
  });

  it("reports an error when the database refuses the change", async () => {
    const { resetPlannedSessionAction } = await import("@/server/actions/calendar");
    db.result = { data: null, error: { message: "connection reset" } };
    expect(await resetPlannedSessionAction(form({ dayId: DAY }))).toMatchObject({ ok: false, message: expect.stringMatching(/couldn't/i) });
  });

  it("reports an error for a malformed request instead of nothing", async () => {
    const { resetPlannedSessionAction } = await import("@/server/actions/calendar");
    expect(await resetPlannedSessionAction(form({ dayId: "nope" }))).toMatchObject({ ok: false });
  });
});
