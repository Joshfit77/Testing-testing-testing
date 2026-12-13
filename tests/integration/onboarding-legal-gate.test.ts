import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, recordSignupAcceptances, serviceClient, stackAvailable } from "./helpers";

let current: SupabaseClient;
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => new Headers() }));

const available = await stackAvailable();

/**
 * A member finishes onboarding only with a record of accepting the Terms, the Privacy Policy and the health & AI
 * notice, and with a birth year (the age the onboarding form checks is 18 or over). The database enforces it for the
 * member's own writes (migration 121), so it holds even for a request made outside the app. Writes by the server's
 * service role (scripts, the demo) are unchanged.
 */
describe.skipIf(!available)("completing onboarding needs the sign-up acceptances and an age", () => {
  const svc = serviceClient();
  const created: string[] = [];
  const adultYear = new Date().getUTCFullYear() - 30;

  async function newMember(label: string): Promise<{ id: string; client: SupabaseClient }> {
    const email = `p9impl-${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
    const password = "Onboarding-Gate-1";
    const { data, error } = await svc.auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !data.user) throw error ?? new Error("createUser failed");
    created.push(data.user.id);
    const client = anonClient();
    const signIn = await client.auth.signInWithPassword({ email, password });
    if (signIn.error) throw signIn.error;
    return { id: data.user.id, client };
  }
  const completedAt = async (id: string) => (await svc.from("profiles").select("onboarding_completed_at").eq("id", id).single()).data?.onboarding_completed_at ?? null;

  beforeAll(async () => {
    const { registerLegalVersions } = await import("@/server/legal");
    await registerLegalVersions();
  });
  afterAll(async () => {
    for (const id of created) await svc.auth.admin.deleteUser(id);
  });

  it("refuses a member's own write that marks onboarding complete with no acceptance record", async () => {
    const m = await newMember("no-accept");
    const r = await m.client.from("profiles").update({ birth_year: adultYear, onboarding_completed_at: new Date().toISOString() }).eq("id", m.id);
    expect(r.error).not.toBeNull();
    expect(await completedAt(m.id)).toBeNull();
  });

  it("refuses it when only some of the documents were accepted", async () => {
    const m = await newMember("partial");
    await recordSignupAcceptances(m.id, ["terms", "privacy"]);
    const r = await m.client.from("profiles").update({ birth_year: adultYear, onboarding_completed_at: new Date().toISOString() }).eq("id", m.id);
    expect(r.error).not.toBeNull();
    expect(await completedAt(m.id)).toBeNull();
  });

  it("refuses it without a birth year, even with every acceptance", async () => {
    const m = await newMember("no-age");
    await recordSignupAcceptances(m.id);
    const r = await m.client.from("profiles").update({ onboarding_completed_at: new Date().toISOString() }).eq("id", m.id);
    expect(r.error).not.toBeNull();
    expect(await completedAt(m.id)).toBeNull();
  });

  it("allows it with every acceptance and an adult birth year, in one write or two", async () => {
    const one = await newMember("ok-one");
    await recordSignupAcceptances(one.id);
    const r1 = await one.client.from("profiles").update({ birth_year: adultYear, onboarding_completed_at: new Date().toISOString() }).eq("id", one.id);
    expect(r1.error).toBeNull();
    expect(await completedAt(one.id)).not.toBeNull();

    const two = await newMember("ok-two");
    await recordSignupAcceptances(two.id);
    expect((await two.client.from("profiles").update({ birth_year: adultYear }).eq("id", two.id)).error).toBeNull();
    expect((await two.client.from("profiles").update({ onboarding_completed_at: new Date().toISOString() }).eq("id", two.id)).error).toBeNull();
    expect(await completedAt(two.id)).not.toBeNull();
  });

  it("leaves members who already finished onboarding, and the service role, as they were", async () => {
    const m = await newMember("existing");
    // Set by the service role (the demo seed and scripts do this), with no acceptance record.
    expect((await svc.from("profiles").update({ onboarding_completed_at: new Date().toISOString() }).eq("id", m.id)).error).toBeNull();
    // The member's later writes to the row keep working, including the timestamp itself.
    expect((await m.client.from("profiles").update({ display_name: "Still here" }).eq("id", m.id)).error).toBeNull();
    expect((await m.client.from("profiles").update({ onboarding_completed_at: new Date().toISOString() }).eq("id", m.id)).error).toBeNull();
  });

  it("the onboarding page's check sees the same thing as the database (members without the acceptances accept first)", async () => {
    const { hasSignupAcceptances } = await import("@/server/legal");
    const without = await newMember("page-without");
    current = without.client;
    expect(await hasSignupAcceptances(without.id)).toBe(false);
    const partial = await newMember("page-partial");
    await recordSignupAcceptances(partial.id, ["terms", "privacy"]);
    current = partial.client;
    expect(await hasSignupAcceptances(partial.id)).toBe(false);
    const all = await newMember("page-all");
    await recordSignupAcceptances(all.id);
    current = all.client;
    expect(await hasSignupAcceptances(all.id)).toBe(true);
  });
});
