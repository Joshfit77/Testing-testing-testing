import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * CROSSCUT-2 / CROSSCUT-3: one-tap member actions (ActionButton, the sleep Disconnect dialog, Undo water) report a
 * database failure instead of returning nothing, which ActionButton treats as success (so a failed delete looked like
 * it worked). Adding a preset practice at the 12-practice limit says so instead of silently doing nothing. The session
 * and database are mocked; success still reports ok.
 */
const USER = "11111111-2222-4333-8444-555555555555";
const ID = "aaaaaaaa-0000-4000-8000-000000000001";

type Call = [string, unknown[]];
interface Op {
  table: string;
  calls: Call[];
}

const { db } = vi.hoisted(() => {
  const ops: Op[] = [];
  const state: { respond: (op: Op) => unknown } = { respond: () => ({ data: null, error: null }) };
  function from(table: string) {
    const op: Op = { table, calls: [] };
    ops.push(op);
    const builder: unknown = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "then") return (ok: (v: unknown) => unknown, err: (e: unknown) => unknown) => Promise.resolve(state.respond(op)).then(ok, err);
          return (...args: unknown[]) => {
            op.calls.push([String(prop), args]);
            return builder;
          };
        },
      },
    );
    return builder;
  }
  function rpc(name: string) {
    const op: Op = { table: `rpc:${name}`, calls: [["rpc", [name]]] };
    ops.push(op);
    return Promise.resolve(state.respond(op));
  }
  return { db: { ops, state, from, rpc } };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/server/auth", () => {
  class EntitlementError extends Error {}
  return {
    requireUser: vi.fn(async () => ({ id: "11111111-2222-4333-8444-555555555555" })),
    getProfile: vi.fn(async () => ({ timezone: "UTC", journal_ai_consent_at: null, ai_data_consent_at: null })),
    getUserPlan: vi.fn(async () => "free"),
    assertFeature: vi.fn(async () => undefined),
    EntitlementError,
  };
});
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ from: db.from, rpc: db.rpc }) }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/server/services/nutrition-targets", () => ({ estimateAndSaveTargets: vi.fn() }));

const sleepImport = await import("@/server/actions/sleep-import");
const sleep = await import("@/server/actions/sleep");
const sleepCheckins = await import("@/server/actions/sleep-checkins");
const recipes = await import("@/server/actions/recipes");
const nutrition = await import("@/server/actions/nutrition");
const journeys = await import("@/server/actions/journeys");
const faith = await import("@/server/actions/faith");
const bible = await import("@/server/actions/bible");
const grocery = await import("@/server/actions/grocery");
const mealPlan = await import("@/server/actions/meal-plan");
const studies = await import("@/server/actions/studies");
const { findStudy } = await import("@/data/studies");

const kind = (op: Op) => op.calls.find(([n]) => ["select", "insert", "delete", "update", "upsert", "rpc"].includes(n))?.[0];
const DB_ERROR = { data: null, error: { code: "XX000", message: "connection lost" } };
const OK = { data: null, error: null };

/** Every write fails; reads succeed (and find nothing). */
const failWrites = (op: Op) => (kind(op) === "select" ? OK : DB_ERROR);
/** A failure only on writes to one table. */
const failOn = (table: string) => (op: Op) => (op.table === table && kind(op) !== "select" ? DB_ERROR : OK);

function form(fields: Record<string, string> = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

/** What ActionButton reads: a failure is `ok: false` with a message (`error` or `message`). */
function expectFailure(res: unknown) {
  expect(res).toMatchObject({ ok: false });
  const r = res as { error?: string; message?: string };
  expect(r.error ?? r.message).toEqual(expect.any(String));
}

beforeEach(() => {
  db.ops.length = 0;
  db.state.respond = () => OK;
  vi.clearAllMocks();
});

describe("sleep: disconnect the health source", () => {
  it("reports a failed disconnect, and doesn't go on to delete nights", async () => {
    db.state.respond = failOn("profiles");
    const res = await sleepImport.disconnectSleepSourceAction(form({ remove: "on" }));
    expect(res).toMatchObject({ ok: false, message: "Couldn't disconnect. Please try again." });
    expect(res).not.toHaveProperty("disconnected");
    expect(db.ops.some((o) => o.table === "sleep_sessions")).toBe(false);
  });

  it("says so when the source disconnected but the imported nights couldn't be removed", async () => {
    db.state.respond = failOn("sleep_sessions");
    const res = await sleepImport.disconnectSleepSourceAction(form({ remove: "on" }));
    expect(res).toMatchObject({ ok: false, message: "Disconnected, but the imported nights couldn't be removed. Please try again.", disconnected: true });
  });

  it("succeeds when both steps succeed", async () => {
    expect(await sleepImport.disconnectSleepSourceAction(form({ remove: "on" }))).toMatchObject({ ok: true });
    expect(await sleepImport.disconnectSleepSourceAction(form())).toMatchObject({ ok: true });
  });

  it("reports a failed 'Delete imported entries'", async () => {
    db.state.respond = failOn("sleep_sessions");
    expectFailure(await sleepImport.deleteImportedSleepAction());
    db.state.respond = () => OK;
    expect(await sleepImport.deleteImportedSleepAction()).toMatchObject({ ok: true });
  });
});

describe("sleep: delete data", () => {
  it("delete all reports any table that failed", async () => {
    db.state.respond = failOn("sleep_checkins");
    expect(await sleep.deleteAllSleepDataAction()).toMatchObject({ ok: false, message: "Couldn't delete all of your sleep data. Please try again." });
    db.state.respond = () => OK;
    expect(await sleep.deleteAllSleepDataAction()).toMatchObject({ ok: true });
  });

  it("one session and one day's check-in", async () => {
    db.state.respond = failWrites;
    expectFailure(await sleep.deleteSleepSessionAction(form({ id: ID })));
    expectFailure(await sleepCheckins.deleteSleepCheckinAction(form({ day: "2026-12-01" })));
    db.state.respond = () => OK;
    expect(await sleep.deleteSleepSessionAction(form({ id: ID }))).toMatchObject({ ok: true });
    expect(await sleepCheckins.deleteSleepCheckinAction(form({ day: "2026-12-01" }))).toMatchObject({ ok: true });
  });
});

describe("nutrition", () => {
  it("deleting a recipe reports a failure", async () => {
    db.state.respond = failOn("recipes");
    expect(await recipes.deleteRecipeAction(form({ id: ID }))).toMatchObject({ ok: false, message: "Couldn't delete this recipe. Please try again." });
    db.state.respond = () => OK;
    expect(await recipes.deleteRecipeAction(form({ id: ID }))).toMatchObject({ ok: true });
  });

  it("deleting a custom food reports a failure and keeps its favourite", async () => {
    db.state.respond = failOn("foods");
    expect(await nutrition.deleteCustomFoodAction(form({ id: ID }))).toMatchObject({ ok: false, message: "Couldn't delete this food. Please try again." });
    expect(db.ops.some((o) => o.table === "food_favorites")).toBe(false);
    db.state.respond = () => OK;
    expect(await nutrition.deleteCustomFoodAction(form({ id: ID }))).toMatchObject({ ok: true });
    // Scoped to the member's own food.
    const del = db.ops.find((o) => o.table === "foods" && kind(o) === "delete")!;
    expect(del.calls).toContainEqual(["eq", ["owner_id", USER]]);
  });

  it("deleting a saved meal and undoing water report a failure", async () => {
    db.state.respond = failOn("meals");
    expectFailure(await nutrition.deleteTemplateAction(form({ id: ID })));
    db.state.respond = (op) => (op.table === "water_entries" && kind(op) === "select" ? { data: { id: ID }, error: null } : op.table === "water_entries" ? DB_ERROR : OK);
    expect(await nutrition.undoWaterAction(form({ date: "2026-12-01" }))).toMatchObject({ ok: false, message: "Couldn't undo the last water entry. Please try again." });
    db.state.respond = (op) => (op.table === "water_entries" && kind(op) === "select" ? { data: { id: ID }, error: null } : OK);
    expect(await nutrition.undoWaterAction(form({ date: "2026-12-01" }))).toMatchObject({ ok: true });
  });

  it("grocery remove/clear and deleting a meal plan report a failure", async () => {
    db.state.respond = failWrites;
    expectFailure(await grocery.removeGroceryItemAction(form({ id: ID })));
    expectFailure(await grocery.clearGroceryAction(form({ scope: "all" })));
    expectFailure(await mealPlan.deletePlanAction(form({ id: ID })));
    db.state.respond = () => OK;
    expect(await grocery.removeGroceryItemAction(form({ id: ID }))).toMatchObject({ ok: true });
    expect(await grocery.clearGroceryAction(form({ scope: "checked" }))).toMatchObject({ ok: true });
    expect(await mealPlan.deletePlanAction(form({ id: ID }))).toMatchObject({ ok: true });
  });
});

describe("faith", () => {
  it("ending a journey reports a failure", async () => {
    db.state.respond = failWrites;
    expect(await journeys.endJourneyAction()).toMatchObject({ ok: false, message: "Couldn't end the journey. Please try again." });
    db.state.respond = () => OK;
    expect(await journeys.endJourneyAction()).toMatchObject({ ok: true });
  });

  it("removing a practice reports a failure", async () => {
    db.state.respond = failWrites;
    expect(await faith.removePracticeAction(form({ goalId: ID }))).toMatchObject({ ok: false, error: "Couldn't remove that practice. Please try again." });
    db.state.respond = () => OK;
    expect(await faith.removePracticeAction(form({ goalId: ID }))).toMatchObject({ ok: true });
  });

  it("adding a preset practice at the limit says so, and a failed insert is reported", async () => {
    db.state.respond = (op) => (op.table === "discipline_goals" && op.calls.some(([n, a]) => n === "select" && (a[1] as { head?: boolean } | undefined)?.head) ? { count: 12, data: null, error: null } : OK);
    expect(await faith.addPresetPracticeAction(form({ practice: "prayer" }))).toMatchObject({ ok: false, message: "You can choose up to 12 practices." });
    expect(db.ops.some((o) => kind(o) === "insert")).toBe(false);

    db.state.respond = (op) => (kind(op) === "insert" ? DB_ERROR : op.calls.some(([n, a]) => n === "select" && (a[1] as { head?: boolean } | undefined)?.head) ? { count: 3, data: null, error: null } : OK);
    expect(await faith.addPresetPracticeAction(form({ practice: "prayer" }))).toMatchObject({ ok: false, message: "Couldn't add the practice." });

    db.state.respond = (op) => (op.calls.some(([n, a]) => n === "select" && (a[1] as { head?: boolean } | undefined)?.head) ? { count: 3, data: null, error: null } : OK);
    expect(await faith.addPresetPracticeAction(form({ practice: "prayer" }))).toMatchObject({ ok: true });
    expect(db.ops.find((o) => kind(o) === "insert")!.calls).toContainEqual(["insert", [expect.objectContaining({ user_id: USER, practice: "prayer" })]]);
  });

  it("journal taps and today's goals report a failure", async () => {
    db.state.respond = failWrites;
    expectFailure(await faith.clearPrayerAnsweredAction(form({ id: ID })));
    expectFailure(await faith.setJournalArchivedAction(form({ id: ID, archived: "true" })));
    expectFailure(await faith.setJournalShareAction(form({ id: ID, share: "false" })));
    expectFailure(await faith.toggleDailyGoalAction(form({ kind: "fitness" })));
    db.state.respond = () => OK;
    expect(await faith.clearPrayerAnsweredAction(form({ id: ID }))).toMatchObject({ ok: true });
    expect(await faith.setJournalArchivedAction(form({ id: ID, archived: "true" }))).toMatchObject({ ok: true });
    expect(await faith.toggleDailyGoalAction(form({ kind: "fitness" }))).toMatchObject({ ok: true });
  });

  it("sharing an entry without the journal permission says why", async () => {
    expect(await faith.setJournalShareAction(form({ id: ID, share: "true" }))).toMatchObject({ ok: false, error: expect.stringContaining("Turn on") });
    expect(db.ops.some((o) => kind(o) === "update")).toBe(false);
  });

  it("removing a bookmark, highlight or memory passage, and ticking a study lesson, report a failure", async () => {
    const study = "gospel";
    const lesson = findStudy(study)!.lessons[0]!.slug;
    db.state.respond = failWrites;
    expectFailure(await bible.removeBookmarkAction(form({ id: ID })));
    expectFailure(await bible.removeHighlightAction(form({ bookId: "JHN", chapter: "3", verse: "16" })));
    expectFailure(await bible.deleteMemoryAction(form({ id: ID })));
    db.state.respond = () => OK;
    expect(await bible.removeBookmarkAction(form({ id: ID }))).toEqual({ ok: true });
    expect(await bible.removeHighlightAction(form({ bookId: "JHN", chapter: "3", verse: "16" }))).toEqual({ ok: true });
    expect(await bible.deleteMemoryAction(form({ id: ID }))).toEqual({ ok: true });
    db.state.respond = failWrites;
    expectFailure(await studies.toggleStudyLessonAction(form({ study, lesson, done: "true" })));
    db.state.respond = () => OK;
    expect(await studies.toggleStudyLessonAction(form({ study, lesson, done: "true" }))).toEqual({ ok: true });
  });
});
