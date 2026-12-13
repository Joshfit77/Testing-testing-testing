// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * AUTH-1: deleting the account re-checks the password with a second Supabase password sign-in. Once CAPTCHA protection
 * is on in Supabase (F-7 / SEC-03), that sign-in needs the bot check's token too, or Supabase answers 400 captcha_failed
 * for every member. The form's token must reach that sign-in, and a failed check must not read as a wrong password.
 */
const signIns: Record<string, unknown>[] = [];
const auth = { error: null as null | { code?: string; message: string; status?: number } };
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      signInWithPassword: async (args: Record<string, unknown>) => {
        signIns.push(args);
        return auth.error ? { data: { user: null, session: null }, error: auth.error } : { data: { user: { id: "u1" }, session: { access_token: "t" } }, error: null };
      },
      signOut: async () => ({ error: null }),
    },
  }),
}));
const deleteUserAccount = vi.fn(async () => ({ ok: true }));
vi.mock("@/server/services/account-deletion", () => ({ deleteUserAccount, deletionFailureMessage: () => "failed" }));
vi.mock("@/server/auth", () => ({ requireUser: async () => ({ id: "u1", email: "member@example.com" }) }));
vi.mock("@/server/env", () => ({ isServiceRoleConfigured: () => true, isRevenueCatConfigured: () => false }));
vi.mock("@/server/rate-limit", () => ({ rateLimit: vi.fn(async () => ({ ok: true, retryAfterSeconds: 0 })) }));
// The service client answers the password-change hold check (migration 120); by default there is no recent change.
const hold = { data: null as string | null, error: null as null | { message: string } };
vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: async () => ({ auth: { signOut: async () => ({ error: null }) } }),
  getServiceSupabase: () => ({ rpc: async () => ({ data: hold.data, error: hold.error }) }),
}));
vi.mock("@/server/services/billing", () => ({ cancelStripeSubscriptionsForUser: vi.fn(), deleteStripeCustomer: vi.fn(), isStripeConfigured: () => false }));
vi.mock("@/server/services/store-billing", () => ({ deleteRevenueCatCustomer: vi.fn() }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ delete: vi.fn() }) }));
const redirect = vi.fn();
vi.mock("next/navigation", () => ({ redirect }));

const { deleteAccountAction } = await import("@/server/actions/profile");
const { initialActionState } = await import("@/lib/action-state");
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const confirmed = { confirm: "DELETE", password: "Gate-Strong-2026" };

beforeEach(() => {
  signIns.length = 0;
  auth.error = null;
  hold.data = null;
  hold.error = null;
  deleteUserAccount.mockClear();
  redirect.mockClear();
});

describe("deleting the account with CAPTCHA protection on", () => {
  it("passes the bot check's token to the password re-check, then deletes", async () => {
    await deleteAccountAction(initialActionState, form({ ...confirmed, captchaToken: "turnstile-token-123" }));
    expect(signIns).toHaveLength(1);
    expect(signIns[0]).toMatchObject({ email: "member@example.com", password: "Gate-Strong-2026", options: { captchaToken: "turnstile-token-123" } });
    expect(deleteUserAccount).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith("/?deleted=1");
  });

  it("without a check on the form, no token is sent (CAPTCHA not configured)", async () => {
    await deleteAccountAction(initialActionState, form(confirmed));
    expect((signIns[0]!.options as { captchaToken?: string } | undefined)?.captchaToken).toBeUndefined();
    expect(deleteUserAccount).toHaveBeenCalledTimes(1);
  });

  it("a failed check asks to complete it, not 'That password isn't right', and deletes nothing", async () => {
    auth.error = { code: "captcha_failed", message: "captcha protection: request disallowed (timeout-or-duplicate)", status: 400 };
    const r = await deleteAccountAction(initialActionState, form({ ...confirmed, captchaToken: "spent" }));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/complete the security check/i);
    expect(r.message).not.toMatch(/password/i);
    expect(r.fieldErrors?.password).toBeUndefined();
    expect(deleteUserAccount).not.toHaveBeenCalled();
  });

  it("a wrong password is still refused as a wrong password", async () => {
    auth.error = { code: "invalid_credentials", message: "Invalid login credentials", status: 400 };
    const r = await deleteAccountAction(initialActionState, form({ ...confirmed, captchaToken: "turnstile-token-123" }));
    expect(r.message).toBe("That password isn't right.");
    expect(r.fieldErrors?.password).toBe("Incorrect password");
    expect(deleteUserAccount).not.toHaveBeenCalled();
  });

  it("a password changed outside the reset link in the last 24 hours holds deletion, and says how to lift it", async () => {
    hold.data = new Date(Date.now() + 5.5 * 3_600_000).toISOString();
    const r = await deleteAccountAction(initialActionState, form(confirmed));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/about 6 more hours/);
    expect(r.message).toMatch(/Change password/);
    expect(deleteUserAccount).not.toHaveBeenCalled();
  });

  it("a hold that can't be checked refuses deletion rather than allowing it", async () => {
    hold.error = { message: "database unavailable" };
    const r = await deleteAccountAction(initialActionState, form(confirmed));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/couldn't check your account/i);
    expect(deleteUserAccount).not.toHaveBeenCalled();
  });
});
