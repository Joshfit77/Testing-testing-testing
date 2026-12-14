import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestUser, deleteTestUser, recordSignupAcceptances, serviceClient, stackAvailable, TEST_USER_BIRTH_YEAR, type TestUser } from "./helpers";

/**
 * AI data sharing is turned on only after onboarding is finished, with an age on file (migration 136, and the app's own
 * consent action). Members hold a column grant to update profiles.ai_data_consent_at, so the database refuses their own
 * write that turns it on too early; turning it off is always allowed, and the server (service role) is unaffected.
 */
let current: SupabaseClient;
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const available = await stackAvailable();
const svc = serviceClient();
const now = () => new Date().toISOString();

describe.skipIf(!available)("AI data sharing needs a finished profile", async () => {
  const { setAiDataConsentAction } = await import("@/server/actions/profile");
  const { AI_ONBOARDING_REQUIRED, AI_AGE_REQUIRED } = await import("@/lib/ai/onboarding-gate");
  const users: TestUser[] = [];
  const member = async (label: string, onboarded: boolean) => {
    const u = await createTestUser(label, { onboarded });
    users.push(u);
    return u;
  };
  const consentOf = async (u: TestUser) => (await svc.from("profiles").select("ai_data_consent_at").eq("id", u.id).single()).data!.ai_data_consent_at as string | null;
  const own = (u: TestUser, values: Record<string, unknown>) => u.client.from("profiles").update(values).eq("id", u.id);

  let fresh: TestUser;
  let legacy: TestUser;
  let done: TestUser;
  beforeAll(async () => {
    [fresh, legacy, done] = await Promise.all([member("consent-fresh", false), member("consent-legacy", true), member("consent-done", true)]);
    // Finished onboarding before an age was asked: no birth year (only the server can clear one).
    expect((await svc.from("profiles").update({ birth_year: null }).eq("id", legacy.id)).error).toBeNull();
  });
  afterAll(async () => Promise.all(users.map((u) => deleteTestUser(u))));

  it("a member's own write can't turn it on before onboarding is finished", async () => {
    const r = await own(fresh, { ai_data_consent_at: now() });
    expect(r.error?.code).toBe("23514");
    expect(await consentOf(fresh)).toBeNull();
  });

  it("nor after onboarding without an age on file", async () => {
    const r = await own(legacy, { ai_data_consent_at: now() });
    expect(r.error?.code).toBe("23514");
    expect(await consentOf(legacy)).toBeNull();
  });

  it("a finished profile can turn it on and off, and on again", async () => {
    expect((await own(done, { ai_data_consent_at: now() })).error).toBeNull();
    expect(await consentOf(done)).not.toBeNull();
    expect((await own(done, { ai_data_consent_at: null })).error).toBeNull();
    expect(await consentOf(done)).toBeNull();
    expect((await own(done, { ai_data_consent_at: now() })).error).toBeNull();
    expect(await consentOf(done)).not.toBeNull();
  });

  it("turning it off is always allowed, finished or not, and other profile changes are unaffected", async () => {
    // Consent recorded earlier (by the server) for a member who hasn't finished onboarding.
    expect((await svc.from("profiles").update({ ai_data_consent_at: now() }).eq("id", fresh.id)).error).toBeNull();
    expect((await own(fresh, { display_name: "Still setting up" })).error).toBeNull();
    // Writing a consent that is already on is not turning it on.
    expect((await own(fresh, { ai_data_consent_at: now() })).error).toBeNull();
    expect((await own(fresh, { ai_data_consent_at: null })).error).toBeNull();
    expect(await consentOf(fresh)).toBeNull();
  });

  it("the server (service role) is unaffected, as for the demo seed and maintenance", async () => {
    expect((await svc.from("profiles").update({ ai_data_consent_at: now() }).eq("id", legacy.id)).error).toBeNull();
    expect(await consentOf(legacy)).not.toBeNull();
    expect((await svc.from("profiles").update({ ai_data_consent_at: null }).eq("id", legacy.id)).error).toBeNull();
  });

  it("one write that finishes onboarding (with the sign-up acceptances) and turns it on together is accepted", async () => {
    const u = await member("consent-together", false);
    await recordSignupAcceptances(u.id);
    expect((await own(u, { birth_year: TEST_USER_BIRTH_YEAR, onboarding_completed_at: now(), ai_data_consent_at: now() })).error).toBeNull();
    expect(await consentOf(u)).not.toBeNull();
  });

  it("the app's consent action says what to do first, and saves nothing", async () => {
    current = fresh.client;
    expect(await setAiDataConsentAction(true)).toMatchObject({ ok: false, message: AI_ONBOARDING_REQUIRED });
    expect(await consentOf(fresh)).toBeNull();
    current = legacy.client;
    expect(await setAiDataConsentAction(true)).toMatchObject({ ok: false, message: AI_AGE_REQUIRED });
    expect(await consentOf(legacy)).toBeNull();
    // Withdrawing still works for anyone.
    expect((await svc.from("profiles").update({ ai_data_consent_at: now() }).eq("id", fresh.id)).error).toBeNull();
    current = fresh.client;
    expect(await setAiDataConsentAction(false)).toMatchObject({ ok: true });
    expect(await consentOf(fresh)).toBeNull();
    // A finished profile: allowed, as before.
    expect((await svc.from("profiles").update({ ai_data_consent_at: null }).eq("id", done.id)).error).toBeNull();
    current = done.client;
    expect(await setAiDataConsentAction(true)).toMatchObject({ ok: true, message: "AI data sharing turned on." });
    expect(await consentOf(done)).not.toBeNull();
  });
});
