import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, anonKey, serviceClient, stackAvailable, url } from "./helpers";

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

  /**
   * Open an emailed link through the app's real /auth/confirm route, as the member's browser does, and return a client
   * that carries the session cookies the route set (the way the app's server reads them).
   */
  async function openLink(type: "recovery" | "email", tokenHash: string): Promise<SupabaseClient> {
    const { GET } = await import("@/app/auth/confirm/route");
    const res = await GET(new NextRequest(`http://localhost:3000/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=${type}`));
    expect(res.headers.get("location")).not.toMatch(/error=/);
    const jar = res.cookies.getAll().map((c) => ({ name: c.name, value: c.value }));
    expect(jar.length).toBeGreaterThan(0);
    return createServerClient(url(), anonKey(), { cookies: { getAll: () => jar, setAll: () => {} } }) as unknown as SupabaseClient;
  }

  /** Open the member's reset email link the way the member does: through /auth/confirm. */
  async function resetLinkSession(email: string): Promise<SupabaseClient> {
    const { data, error } = await svc.auth.admin.generateLink({ type: "recovery", email });
    if (error) throw error;
    return openLink("recovery", data.properties.hashed_token);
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

  it("a session opened by a sign-up confirmation or sign-in link can't set a password: only the reset link can", async () => {
    // Sign-up confirmation: the auth server marks this session the same way as a reset link's, so the app must tell
    // them apart itself (only the reset link, opened through /auth/confirm, counts).
    const email = `p9impl-confirm-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
    const signup = await svc.auth.admin.generateLink({ type: "signup", email, password: FIRST });
    if (signup.error || !signup.data.user) throw signup.error ?? new Error("generateLink failed");
    created.push(signup.data.user.id);
    current = await openLink("email", signup.data.properties.hashed_token);
    const { updatePasswordAction } = await import("@/server/actions/auth");
    const viaConfirm = await settle(() => updatePasswordAction({ ok: false }, form({ password: "Confirm-Link-Password-7", confirm: "Confirm-Link-Password-7" })));
    expect(viaConfirm).toHaveProperty("result");
    expect((viaConfirm as { result: { ok: boolean; message?: string } }).result).toMatchObject({ ok: false, message: expect.stringMatching(/reset email/i) });
    // A magic-link (email sign-in) session is refused the same way.
    const magic = await svc.auth.admin.generateLink({ type: "magiclink", email });
    if (magic.error) throw magic.error;
    current = await openLink("email", magic.data.properties.hashed_token);
    const viaMagic = await settle(() => updatePasswordAction({ ok: false }, form({ password: "Magic-Link-Password-8", confirm: "Magic-Link-Password-8" })));
    expect((viaMagic as { result: { ok: boolean } }).result).toMatchObject({ ok: false });
    // Members can't record a session as a reset link's, nor read or check the records.
    const ownSession = (await current.auth.getClaims()).data?.claims as { session_id?: string } | undefined;
    expect(ownSession?.session_id).toBeTruthy();
    expect((await current.rpc("record_reset_link_session", { p_user_id: signup.data.user.id, p_session_id: ownSession!.session_id })).error).not.toBeNull();
    expect((await current.rpc("reset_link_session_open", { p_user_id: signup.data.user.id, p_session_id: ownSession!.session_id })).error).not.toBeNull();
    expect((await current.from("password_reset_link_sessions").insert({ user_id: signup.data.user.id, session_id: ownSession!.session_id })).error).not.toBeNull();
    const peek = await current.from("password_reset_link_sessions").select("session_id");
    expect(peek.error !== null || (peek.data ?? []).length === 0).toBe(true);
    expect((await svc.from("password_reset_link_sessions").select("session_id").eq("user_id", signup.data.user.id)).data).toEqual([]);
    // The password never changed, and nothing was recorded as a reset-link change.
    expect((await anonClient().auth.signInWithPassword({ email, password: FIRST })).error).toBeNull();
    expect((await svc.from("password_change_events").select("id").eq("user_id", signup.data.user.id)).data).toEqual([]);
  });

  it("a fresh sign-in link redeemed as a reset link works as one (deliberate: both prove the member holds the inbox)", async () => {
    // The auth server accepts a sign-in (magic) link's token redeemed as type=recovery. Whoever holds a fresh sign-in
    // link could equally ask for a reset email, so the app treats it as a reset (server/reset-link-session.ts).
    const m = await newMember("magic-as-reset");
    const magic = await svc.auth.admin.generateLink({ type: "magiclink", email: m.email });
    if (magic.error) throw magic.error;
    current = await openLink("recovery", magic.data.properties.hashed_token);
    const { updatePasswordAction } = await import("@/server/actions/auth");
    expect(await settle(() => updatePasswordAction({ ok: false }, form({ password: "Magic-As-Reset-Password-9", confirm: "Magic-As-Reset-Password-9" })))).toEqual({
      redirectedTo: "/home?password=updated",
    });
    expect((await anonClient().auth.signInWithPassword({ email: m.email, password: "Magic-As-Reset-Password-9" })).error).toBeNull();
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
