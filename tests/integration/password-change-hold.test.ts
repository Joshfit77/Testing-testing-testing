import { afterAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, serviceClient, stackAvailable } from "./helpers";

/**
 * A new password that was not set through the reset email's link can't be used to delete the account for 24 hours.
 *
 * The app only lets a member choose a new password from a session that a reset email's link opened (updatePasswordAction),
 * but a password can also be changed through the auth server itself. The database records every password change
 * (migration 120); the app marks the ones it made from a reset link, and account deletion refuses for 24 hours after
 * any other change. Runs the real server actions against the local auth server
 * and database; only cookies, revalidation and the redirect are stubbed.
 */
let current: SupabaseClient;
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {}, delete: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
class Redirected extends Error {
  constructor(public to: string) {
    super(`redirect:${to}`);
  }
}
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: (to: string) => {
    throw new Redirected(to);
  },
}));

const available = await stackAvailable();

async function settle<T>(run: () => Promise<T>): Promise<{ redirectedTo: string } | { result: T }> {
  try {
    return { result: await run() };
  } catch (err) {
    if (err instanceof Redirected) return { redirectedTo: err.to };
    throw err;
  }
}

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

describe.skipIf(!available)("a password changed outside the reset link can't delete the account for 24 hours", () => {
  const svc = serviceClient();
  const created: string[] = [];
  const FIRST = "First-Password-1";

  async function newMember(label: string): Promise<{ id: string; email: string; client: SupabaseClient }> {
    const email = `p9impl-${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
    const { data, error } = await svc.auth.admin.createUser({ email, password: FIRST, email_confirm: true });
    if (error || !data.user) throw error ?? new Error("createUser failed");
    created.push(data.user.id);
    const client = anonClient();
    const signIn = await client.auth.signInWithPassword({ email, password: FIRST });
    if (signIn.error) throw signIn.error;
    return { id: data.user.id, email, client };
  }

  /** Open the member's reset email link the way /auth/confirm does: a session signed in by the emailed link. */
  async function resetLinkSession(email: string): Promise<SupabaseClient> {
    const { data, error } = await svc.auth.admin.generateLink({ type: "recovery", email });
    if (error) throw error;
    const browser = anonClient();
    const verified = await browser.auth.verifyOtp({ type: "recovery", token_hash: data.properties.hashed_token });
    if (verified.error) throw verified.error;
    return browser;
  }

  const exists = async (id: string) => Boolean((await svc.auth.admin.getUserById(id)).data.user);

  afterAll(async () => {
    for (const id of created) await svc.auth.admin.deleteUser(id);
  });

  it("refuses deletion with a password set directly through the auth server, and says how to proceed", async () => {
    const m = await newMember("direct");
    // Changed through the auth server itself, not from the app's reset link.
    const changed = await m.client.auth.updateUser({ password: "Taken-Over-Password-2" });
    expect(changed.error).toBeNull();

    current = m.client;
    const { deleteAccountAction } = await import("@/server/actions/profile");
    const outcome = await settle(() => deleteAccountAction({ ok: false }, form({ confirm: "DELETE", password: "Taken-Over-Password-2" })));
    expect(outcome).toHaveProperty("result");
    const result = (outcome as { result: { ok: boolean; message?: string } }).result;
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/reset email/i);
    expect(result.message).toMatch(/hours/);
    expect(await exists(m.id)).toBe(true);
  });

  it("allows deletion straight away when the new password was set from the reset email's link in the app", async () => {
    const m = await newMember("reset");
    current = await resetLinkSession(m.email);
    const { updatePasswordAction } = await import("@/server/actions/auth");
    const updated = await settle(() => updatePasswordAction({ ok: false }, form({ password: "Reset-Link-Password-3", confirm: "Reset-Link-Password-3" })));
    expect(updated).toEqual({ redirectedTo: "/home?password=updated" });

    const { deleteAccountAction } = await import("@/server/actions/profile");
    const outcome = await settle(() => deleteAccountAction({ ok: false }, form({ confirm: "DELETE", password: "Reset-Link-Password-3" })));
    expect(outcome).toEqual({ redirectedTo: "/?deleted=1" });
    expect(await exists(m.id)).toBe(false);
  });

  it("a reset from the emailed link after a direct change lifts the hold (the member has proved they hold the inbox)", async () => {
    const m = await newMember("lifted");
    expect((await m.client.auth.updateUser({ password: "Taken-Over-Password-4" })).error).toBeNull();
    current = await resetLinkSession(m.email);
    const { updatePasswordAction } = await import("@/server/actions/auth");
    expect(await settle(() => updatePasswordAction({ ok: false }, form({ password: "Reset-Link-Password-5", confirm: "Reset-Link-Password-5" })))).toEqual({
      redirectedTo: "/home?password=updated",
    });
    const { deleteAccountAction } = await import("@/server/actions/profile");
    expect(await settle(() => deleteAccountAction({ ok: false }, form({ confirm: "DELETE", password: "Reset-Link-Password-5" })))).toEqual({ redirectedTo: "/?deleted=1" });
    expect(await exists(m.id)).toBe(false);
  });

  it("an account whose password never changed is deleted as before", async () => {
    const m = await newMember("unchanged");
    current = m.client;
    const { deleteAccountAction } = await import("@/server/actions/profile");
    expect(await settle(() => deleteAccountAction({ ok: false }, form({ confirm: "DELETE", password: FIRST })))).toEqual({ redirectedTo: "/?deleted=1" });
    expect(await exists(m.id)).toBe(false);
  });

  it("members can neither read nor write the password-change records, nor call the functions that use them", async () => {
    const m = await newMember("records");
    expect((await m.client.auth.updateUser({ password: "Changed-Password-6" })).error).toBeNull();
    // The database recorded the change, as not made through the reset link.
    const { data: rows, error } = await svc.from("password_change_events").select("user_id, via_reset_link").eq("user_id", m.id);
    expect(error).toBeNull();
    expect(rows).toEqual([{ user_id: m.id, via_reset_link: false }]);

    const read = await m.client.from("password_change_events").select("id").eq("user_id", m.id);
    expect(read.error !== null || (read.data ?? []).length === 0).toBe(true);
    const insert = await m.client.from("password_change_events").insert({ user_id: m.id, via_reset_link: true });
    expect(insert.error).not.toBeNull();
    const mark = await m.client.rpc("confirm_password_change_by_reset_link", { p_user_id: m.id });
    expect(mark.error).not.toBeNull();
    const hold = await m.client.rpc("password_change_hold_until", { p_user_id: m.id });
    expect(hold.error).not.toBeNull();
    // Still recorded as a change outside the reset link.
    expect((await svc.from("password_change_events").select("via_reset_link").eq("user_id", m.id)).data).toEqual([{ via_reset_link: false }]);
    // The service role sees the hold end about 24 hours from now.
    const until = await svc.rpc("password_change_hold_until", { p_user_id: m.id });
    expect(until.error).toBeNull();
    const hours = (Date.parse(until.data as string) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);
  });
});
