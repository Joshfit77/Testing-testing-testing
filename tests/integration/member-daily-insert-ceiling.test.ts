import { spawnSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Members write their logs (water, meals, workouts, journal...) straight to their own tables, and one request can carry
 * thousands of rows. Each member may add at most 5,000 rows a day (UTC) to each logging table: far above anything the
 * app or a person does, so ordinary use never meets it, and the database stays bounded per account. The server (service
 * role) is not limited. The counts live in a table members can neither read nor write.
 */
const CEILING = 5000;
let available = false;
const users: TestUser[] = [];
const svc = serviceClient();
const today = new Date().toISOString().slice(0, 10);

beforeAll(async () => {
  available = await stackAvailable();
});
afterAll(async () => {
  await Promise.all(users.map((u) => deleteTestUser(u)));
});

async function member(label: string): Promise<TestUser> {
  const u = await createTestUser(label);
  users.push(u);
  return u;
}
const water = (userId: string, n: number) => Array.from({ length: n }, () => ({ user_id: userId, amount_ml: 250, recorded_on: today }));
const waterCount = async (userId: string) => (await svc.from("water_entries").select("id", { count: "exact", head: true }).eq("user_id", userId)).count ?? 0;

function psql(sql: string): string {
  const db = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  const r = spawnSync("psql", [db, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
  if (r.error || r.status !== 0) throw new Error(`psql failed: ${r.error?.message ?? r.stderr}`);
  return r.stdout.trim();
}

describe("a member's daily row ceiling on logging tables", () => {
  it("refuses a single request past the ceiling, keeps nothing from it, and allows up to the ceiling", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("ceiling-bulk");
    const tooMany = await u.client.from("water_entries").insert(water(u.id, CEILING + 1));
    expect(tooMany.error?.message).toMatch(/daily_insert_limit/);
    expect(await waterCount(u.id)).toBe(0);
    // Exactly the ceiling, split over requests, is accepted; one more row that day is not.
    expect((await u.client.from("water_entries").insert(water(u.id, 3000))).error).toBeNull();
    expect((await u.client.from("water_entries").insert(water(u.id, CEILING - 3000))).error).toBeNull();
    expect(await waterCount(u.id)).toBe(CEILING);
    const oneMore = await u.client.from("water_entries").insert(water(u.id, 1));
    expect(oneMore.error?.message).toMatch(/daily_insert_limit/);
    expect(await waterCount(u.id)).toBe(CEILING);
    // Other tables have their own count.
    const { data: meal, error: mealErr } = await u.client.from("meals").insert({ user_id: u.id, eaten_on: today, meal_type: "lunch" }).select("id").single();
    expect(mealErr).toBeNull();
    expect(meal?.id).toBeTruthy();
  });

  it("starts again the next day; other members and the server are not affected", async (ctx) => {
    if (!available) ctx.skip();
    const [a, b] = await Promise.all([member("ceiling-a"), member("ceiling-b")]);
    expect((await a.client.from("water_entries").insert(water(a.id, CEILING))).error).toBeNull();
    expect((await a.client.from("water_entries").insert(water(a.id, 1))).error?.message).toMatch(/daily_insert_limit/);
    // Another member logs as usual.
    expect((await b.client.from("water_entries").insert(water(b.id, 2))).error).toBeNull();
    // The server's own writes are not counted.
    expect((await svc.from("water_entries").insert(water(a.id, 3))).error).toBeNull();
    // Yesterday's count (as if the day had turned) no longer holds the member back.
    psql(`update public.member_daily_insert_counts set day = day - 1 where user_id = '${a.id}' and table_name = 'water_entries'`);
    expect((await a.client.from("water_entries").insert(water(a.id, 1))).error).toBeNull();
    expect(await waterCount(a.id)).toBe(CEILING + 3 + 1);
  });

  it("members can neither read nor change the counts", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("ceiling-counts");
    expect((await u.client.from("water_entries").insert(water(u.id, 1))).error).toBeNull();
    const read = await u.client.from("member_daily_insert_counts").select("*");
    expect(read.error !== null || (read.data ?? []).length === 0).toBe(true);
    const reset = await u.client.from("member_daily_insert_counts").update({ inserted: 0 }).eq("user_id", u.id).select("user_id");
    expect(reset.error !== null || (reset.data ?? []).length === 0).toBe(true);
    const forge = await u.client.from("member_daily_insert_counts").insert({ user_id: u.id, table_name: "water_entries", day: today, inserted: -100000 });
    expect(forge.error).not.toBeNull();
    expect((await svc.from("member_daily_insert_counts").select("inserted").eq("user_id", u.id).eq("table_name", "water_entries").single()).data?.inserted).toBe(1);
  });

  it("covers the member logging tables, and leaves out the sleep tables a health import fills", (ctx) => {
    if (!available) ctx.skip();
    const covered = psql(
      "select string_agg(c.relname, ',' order by c.relname) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and t.tgname = 'member_daily_insert_ceiling'",
    ).split(",");
    for (const table of ["water_entries", "weight_entries", "measurement_entries", "meals", "meal_items", "workout_sessions", "workout_exercises", "workout_sets", "activities", "faith_journal_entries", "supplement_logs"]) {
      expect(covered, table).toContain(table);
    }
    // Filled by a sleep import and bounded by their own total-count limits: not counted here. Step days are counted
    // since migration 129 (a step sync writes at most 31 rows); member-insert-ceiling-coverage.test.ts checks every table.
    for (const table of ["sleep_sessions", "sleep_stages"]) expect(covered, table).not.toContain(table);
    expect(covered).toContain("daily_steps");
  });
});
