import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, recordSignupAcceptances, serviceClient, stackAvailable, storeBirthYearUnchecked, type TestUser } from "./helpers";

/**
 * The app is for adults: the database refuses a new birth year that makes a member under 18, from the member's own API
 * calls and from the server alike (12 December 2026). A birth year stored before the check stays exactly as it was
 * through every other change to the row, and the member can still correct it to an adult one. A member can't clear a
 * stored birth year (13 December 2026): an unknown age reads as an adult to the coach's rules for under-18s.
 */
let available = false;
const users: TestUser[] = [];
const year = new Date().getUTCFullYear();
const svc = serviceClient();

beforeAll(async () => {
  available = await stackAvailable();
});
afterAll(async () => {
  await Promise.all(users.map((u) => deleteTestUser(u)));
});

async function member(label: string): Promise<TestUser> {
  const u = await createTestUser(label, { onboarded: false });
  users.push(u);
  return u;
}
const birthYearOf = async (id: string) => (await svc.from("profiles").select("birth_year").eq("id", id).single()).data!.birth_year as number | null;

describe("a birth year under 18 is refused", () => {
  it("from the member's own update, and from the server, while 18 and older is accepted", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("age-minor");
    const own = await u.client.from("profiles").update({ birth_year: year - 15 }).eq("id", u.id);
    expect(own.error?.code).toBe("23514");
    expect(await birthYearOf(u.id)).not.toBe(year - 15);
    const server = await svc.from("profiles").update({ birth_year: year - 17 }).eq("id", u.id);
    expect(server.error?.code).toBe("23514");
    // Exactly 18 by birth year, as the app counts it (this year minus the birth year), and older: accepted.
    expect((await u.client.from("profiles").update({ birth_year: year - 18 }).eq("id", u.id)).error).toBeNull();
    expect(await birthYearOf(u.id)).toBe(year - 18);
    expect((await u.client.from("profiles").update({ birth_year: year - 40 }).eq("id", u.id)).error).toBeNull();
  });

  it("a member can't clear a stored birth year, onboarded or not; a profile that never had one keeps working", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("age-clear");
    await recordSignupAcceptances(u.id);
    expect((await u.client.from("profiles").update({ birth_year: year - 30, onboarding_completed_at: new Date().toISOString() }).eq("id", u.id)).error).toBeNull();
    // After onboarding: an unknown age would read as an adult to the coach's rules for under-18s, so it can't be cleared.
    const cleared = await u.client.from("profiles").update({ birth_year: null }).eq("id", u.id);
    expect(cleared.error?.code).toBe("23514");
    expect(await birthYearOf(u.id)).toBe(year - 30);
    // Not by leaving onboarding first either (members can write onboarding_completed_at).
    expect((await u.client.from("profiles").update({ onboarding_completed_at: null }).eq("id", u.id)).error).toBeNull();
    expect((await u.client.from("profiles").update({ birth_year: null }).eq("id", u.id)).error?.code).toBe("23514");
    expect(await birthYearOf(u.id)).toBe(year - 30);
    // Changing it to another adult year is still the member's to do.
    expect((await u.client.from("profiles").update({ birth_year: year - 31 }).eq("id", u.id)).error).toBeNull();

    // An existing profile with no birth year (from before the age was required) keeps working: other changes, and
    // adding a birth year, are accepted.
    const legacy = await member("age-unknown");
    await svc.from("profiles").update({ birth_year: null }).eq("id", legacy.id);
    expect(await birthYearOf(legacy.id)).toBeNull();
    expect((await legacy.client.from("profiles").update({ display_name: "No age yet", birth_year: null }).eq("id", legacy.id)).error).toBeNull();
    expect((await legacy.client.from("profiles").update({ birth_year: year - 45 }).eq("id", legacy.id)).error).toBeNull();
    // The server (service role) can still clear it.
    expect((await svc.from("profiles").update({ birth_year: null }).eq("id", legacy.id)).error).toBeNull();
  });

  it("leaves a birth year stored before the check as it was, through other changes; it can be corrected", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("age-legacy");
    storeBirthYearUnchecked(u.id, year - 16);
    expect((await u.client.from("profiles").update({ display_name: "Still here", unit_system: "imperial" }).eq("id", u.id)).error).toBeNull();
    // Writing the same value back (a form that saves every field) is not a new birth year.
    expect((await u.client.from("profiles").update({ birth_year: year - 16, display_name: "Again" }).eq("id", u.id)).error).toBeNull();
    expect(await birthYearOf(u.id)).toBe(year - 16);
    expect((await u.client.from("profiles").update({ birth_year: year - 15 }).eq("id", u.id)).error?.code).toBe("23514");
    expect((await u.client.from("profiles").update({ birth_year: year - 25 }).eq("id", u.id)).error).toBeNull();
    expect(await birthYearOf(u.id)).toBe(year - 25);
  });
});
