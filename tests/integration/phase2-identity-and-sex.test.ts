import { spawnSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Phase 2, migration 103 (founder decisions of 2 December 2026), against the real local database:
 *
 * - The "faith-inspired coaching" switch is retired: every account holds true and a member can no longer write it.
 * - Biological sex is Male or Female for every new answer. An account that answered "prefer not to say" before keeps
 *   exactly that through every later change; nothing assigns a value for it.
 *
 * Legacy rows are made with psql (TEST_DB_URL, default: the local Supabase CLI database), with the new trigger switched
 * off for that one statement, because that is the only way such a row can exist now.
 */
const DB_URL = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
function sql(query: string): string {
  const r = spawnSync("psql", [DB_URL, "-X", "-q", "-At", "-F", "\t", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" });
  if (r.error || r.status !== 0) throw new Error(`psql failed (is psql installed and TEST_DB_URL right?): ${r.error?.message ?? r.stderr}`);
  return r.stdout.trim();
}
const makeLegacy = (userId: string) =>
  sql(`begin; alter table public.profiles disable trigger profiles_sex_no_new_unspecified; update public.profiles set sex = 'unspecified' where id = '${userId}'; alter table public.profiles enable trigger profiles_sex_no_new_unspecified; commit;`);

let available = false;
let member: TestUser | undefined;
let legacy: TestUser | undefined;

beforeAll(async () => {
  available = await stackAvailable();
  if (!available) return;
  member = await createTestUser("p2-member");
  legacy = await createTestUser("p2-legacy");
  makeLegacy(legacy.id);
});
afterAll(async () => {
  await deleteTestUser(member);
  await deleteTestUser(legacy);
});

describe("the retired faith switch", () => {
  it("is true for a new account and cannot be changed by the member", async (ctx) => {
    if (!available) return ctx.skip();
    const before = await member!.client.from("profiles").select("faith_enabled").eq("id", member!.id).single();
    expect(before.data?.faith_enabled).toBe(true);
    const res = await member!.client.from("profiles").update({ faith_enabled: false }).eq("id", member!.id).select("faith_enabled");
    expect(res.error).not.toBeNull();
    expect(res.error?.code).toBe("42501"); // permission denied for the column
    const after = await serviceClient().from("profiles").select("faith_enabled").eq("id", member!.id).single();
    expect(after.data?.faith_enabled).toBe(true);
  });

  it("left the member's other profile fields writable (the column grant was narrowed, not removed)", async (ctx) => {
    if (!available) return ctx.skip();
    const res = await member!.client.from("profiles").update({ display_name: "Still editable" }).eq("id", member!.id).select("display_name").single();
    expect(res.error).toBeNull();
    expect(res.data?.display_name).toBe("Still editable");
  });

  it("holds no account at false", async (ctx) => {
    if (!available) return ctx.skip();
    expect(sql("select count(*) from public.profiles where faith_enabled is distinct from true")).toBe("0");
  });

  it("removed the unused flag that described Faith as optional", async (ctx) => {
    if (!available) return ctx.skip();
    expect(sql("select count(*) from public.feature_flags where key = 'faith_section'")).toBe("0");
  });
});

describe("biological sex in the database", () => {
  it("accepts Male and Female", async (ctx) => {
    if (!available) return ctx.skip();
    for (const sex of ["male", "female"] as const) {
      const res = await member!.client.from("profiles").update({ sex }).eq("id", member!.id).select("sex").single();
      expect(res.error).toBeNull();
      expect(res.data?.sex).toBe(sex);
    }
  });

  it("refuses a new 'prefer not to say', from the member and from the service role alike", async (ctx) => {
    if (!available) return ctx.skip();
    const asMember = await member!.client.from("profiles").update({ sex: "unspecified" }).eq("id", member!.id).select("sex");
    expect(asMember.error?.code).toBe("23514");
    expect(asMember.error?.message).toMatch(/Male or Female/);
    const asService = await serviceClient().from("profiles").update({ sex: "unspecified" }).eq("id", member!.id).select("sex");
    expect(asService.error?.code).toBe("23514");
    const row = await serviceClient().from("profiles").select("sex").eq("id", member!.id).single();
    expect(row.data?.sex).toBe("female");
  });

  it("still refuses anything that is not a recognised value", async (ctx) => {
    if (!available) return ctx.skip();
    const res = await member!.client.from("profiles").update({ sex: "other" }).eq("id", member!.id).select("sex");
    expect(res.error?.code).toBe("23514");
  });

  it("preserves an older account's answer through every other change to its profile, and never assigns one", async (ctx) => {
    if (!available) return ctx.skip();
    const start = await legacy!.client.from("profiles").select("sex").eq("id", legacy!.id).single();
    expect(start.data?.sex).toBe("unspecified");
    // Other fields change freely; so does a write that repeats what the account already holds.
    const other = await legacy!.client.from("profiles").update({ display_name: "Legacy member", height_cm: 175 }).eq("id", legacy!.id).select("sex, display_name").single();
    expect(other.error).toBeNull();
    expect(other.data).toMatchObject({ sex: "unspecified", display_name: "Legacy member" });
    const same = await legacy!.client.from("profiles").update({ sex: "unspecified", unit_system: "metric" }).eq("id", legacy!.id).select("sex").single();
    expect(same.error).toBeNull();
    expect(same.data?.sex).toBe("unspecified");
  });

  it("lets an older account choose Male or Female when it is ready, after which the old answer cannot come back", async (ctx) => {
    if (!available) return ctx.skip();
    const chosen = await legacy!.client.from("profiles").update({ sex: "male" }).eq("id", legacy!.id).select("sex").single();
    expect(chosen.error).toBeNull();
    expect(chosen.data?.sex).toBe("male");
    const back = await legacy!.client.from("profiles").update({ sex: "unspecified" }).eq("id", legacy!.id).select("sex");
    expect(back.error?.code).toBe("23514");
  });

  it("keeps biological sex private to the account: another member cannot read it", async (ctx) => {
    if (!available) return ctx.skip();
    const peek = await member!.client.from("profiles").select("sex").eq("id", legacy!.id);
    expect(peek.data ?? []).toEqual([]);
  });
});
