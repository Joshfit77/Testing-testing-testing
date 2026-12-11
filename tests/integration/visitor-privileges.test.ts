import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonClient, createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Migration 117 (DD-S16, DD-S17, SEC-14): what a signed-out visitor holding the public key can do, checked against the
 * running database. Row-level security already refused these; the migration removes the privileges underneath it, so a
 * future policy mistake can't open them up again on its own.
 */
const available = await stackAvailable();

describe.skipIf(!available)("visitor privileges (migration 117)", () => {
  let member: TestUser | undefined;
  beforeAll(async () => {
    member = await createTestUser("visitor-privileges");
  });
  afterAll(async () => {
    await deleteTestUser(member);
  });

  it("visitors cannot read the feature flags; members and the server can", async () => {
    const visitor = await anonClient().from("feature_flags").select("key");
    expect(visitor.error?.code).toBe("42501");

    const asMember = await member!.client.from("feature_flags").select("key");
    expect(asMember.error).toBeNull();
    const asServer = await serviceClient().from("feature_flags").select("key");
    expect(asServer.error).toBeNull();
    expect((asServer.data ?? []).length).toBe((asMember.data ?? []).length);
  });

  it("visitors hold no insert, update or delete privilege on member tables", async () => {
    const anon = anonClient();
    const zero = "00000000-0000-0000-0000-000000000000";
    // [table, a column it has]: the update sets that column to a value no row holds, so nothing could change anyway.
    const tables: [string, string, string][] = [
      ["profiles", "id", zero],
      ["workout_sessions", "id", zero],
      ["workout_sets", "id", zero],
      ["faith_journal_entries", "id", zero],
      ["user_entitlements", "user_id", zero],
      ["feature_flags", "key", "visitor-privileges-test"],
    ];
    for (const [table, column, value] of tables) {
      const ins = await anon.from(table).insert({});
      expect(ins.error?.code, `${table} insert`).toBe("42501");
      const upd = await anon.from(table).update({ [column]: value }).eq(column, value);
      expect(upd.error?.code, `${table} update`).toBe("42501");
      const del = await anon.from(table).delete().eq(column, value);
      expect(del.error?.code, `${table} delete`).toBe("42501");
    }
  });

  it("the public catalogue still reads for visitors (its policies call the helpers that kept visitor execute)", async () => {
    const anon = anonClient();
    const programs = await anon.from("training_programs").select("id").eq("is_published", true).limit(1);
    expect(programs.error).toBeNull();
    expect((programs.data ?? []).length).toBe(1);
    const weeks = await anon.from("program_weeks").select("id").eq("program_id", programs.data![0]!.id).limit(1);
    expect(weeks.error).toBeNull();
    const exercises = await anon.from("exercises").select("id").limit(1);
    expect(exercises.error).toBeNull();
    expect((exercises.data ?? []).length).toBe(1);
  });

  it("members still pass the checks that use the narrowed helpers", async () => {
    const plan = await member!.client.rpc("has_plan", { p_min_plan: "pro" });
    expect(plan.error).toBeNull();
    expect(plan.data).toBe(false);
    const visitorPlan = await anonClient().rpc("has_plan", { p_min_plan: "pro" });
    expect(visitorPlan.error?.code).toBe("42501");
  });
});
