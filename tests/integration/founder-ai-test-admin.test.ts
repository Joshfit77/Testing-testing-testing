import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, createTestUser, deleteTestUser, makeAdmin, serviceClient, stackAvailable, type TestUser } from "./helpers";
import { approvalStatement, dayFromNow, founderTestState, sql } from "./founder-ai-test-helpers";

/**
 * The admin Live AI page's founder testing controls (migration 134): approve a total and a daily cap, and "Stop now".
 * Both act with the administrator's own sign-in, so the database's own rule decides (an administrator with two-step
 * sign-in); a member, or an administrator without the second step, changes nothing. Every change is audited.
 */
let current: SupabaseClient;
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
}));

const available = await stackAvailable();

describe.skipIf(!available)("founder live testing: the administrator's approve and stop controls", async () => {
  const svc = serviceClient();
  const { approveFounderAiTestAction, stopFounderAiTestAction } = await import("@/server/actions/admin-founder-ai-test");
  const { initialActionState } = await import("@/lib/action-state");
  let admin: TestUser;
  let member: TestUser;
  let state: ReturnType<typeof founderTestState>;

  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };
  const approvalForm = (total: string, daily: string, statement = approvalStatement(Number(total), Number(daily))) => form({ totalUsd: total, dailyUsd: daily, expiresOn: dayFromNow(30), statement });
  const inForce = () => sql(`select total_cap_micros, daily_cap_micros from public.founder_ai_test_approvals where revoked_at is null and superseded_at is null`);
  const approvals = () => Number(sql(`select count(*) from public.founder_ai_test_approvals`)[0]![0]);

  beforeAll(async () => {
    state = founderTestState();
    [admin, member] = await Promise.all([createTestUser("founder-admin-ui"), createTestUser("founder-admin-member")]);
    await makeAdmin(admin);
  });
  afterAll(async () => {
    state?.restore([admin?.id, member?.id].filter(Boolean) as string[]);
    await Promise.all([deleteTestUser(admin), deleteTestUser(member)]);
  });

  it("an administrator with two-step sign-in approves $2.00 in all and $1.00 a day; the approval is in force and audited", async () => {
    current = admin.client;
    const r = await approveFounderAiTestAction(initialActionState, approvalForm("2", "1"));
    expect(r).toMatchObject({ ok: true });
    expect(inForce()).toEqual([["2000000", "1000000"]]);
    const { data } = await svc.from("admin_audit_logs").select("action").eq("actor_id", admin.id).eq("action", "founder_ai_test.approve");
    expect(data?.length).toBe(1);
  });

  it("refuses a statement that doesn't quote both amounts, and caps above the limits, with nothing changed", async () => {
    current = admin.client;
    const count = approvals();
    const vague = await approveFounderAiTestAction(initialActionState, approvalForm("2", "1", "I approve founder live AI testing for this month"));
    expect(vague).toMatchObject({ ok: false });
    expect(vague.message).toMatch(/quote both amounts/);
    const tooMuch = await approveFounderAiTestAction(initialActionState, approvalForm("30", "1"));
    expect(tooMuch).toMatchObject({ ok: false });
    expect(tooMuch.message).toMatch(/\$25\.00/);
    const dailyOverTotal = await approveFounderAiTestAction(initialActionState, approvalForm("2", "3"));
    expect(dailyOverTotal).toMatchObject({ ok: false });
    expect(approvals()).toBe(count);
    expect(inForce()).toEqual([["2000000", "1000000"]]);
  });

  it("a member, or the administrator signed in without the second step, is turned away and changes nothing", async () => {
    const count = approvals();
    current = member.client;
    await expect(approveFounderAiTestAction(initialActionState, approvalForm("5", "3"))).rejects.toThrow(/NEXT_REDIRECT/);
    await expect(stopFounderAiTestAction(initialActionState, form({ reason: "Member trying to stop it" }))).rejects.toThrow(/NEXT_REDIRECT/);
    const aal1 = anonClient();
    const signed = await aal1.auth.signInWithPassword({ email: admin.email, password: "Integration-Test-1" });
    expect(signed.error).toBeNull();
    current = aal1;
    await expect(approveFounderAiTestAction(initialActionState, approvalForm("5", "3"))).rejects.toThrow(/NEXT_REDIRECT:\/admin\/mfa/);
    expect(approvals()).toBe(count);
    expect(inForce()).toEqual([["2000000", "1000000"]]);
  });

  it("Stop now ends the approval at once and is audited; a reason is required", async () => {
    current = admin.client;
    const noReason = await stopFounderAiTestAction(initialActionState, form({ reason: "" }));
    expect(noReason).toMatchObject({ ok: false });
    expect(inForce()).toHaveLength(1);
    const r = await stopFounderAiTestAction(initialActionState, form({ reason: "Testing finished for today" }));
    expect(r).toMatchObject({ ok: true });
    expect(inForce()).toEqual([]);
    const { data } = await svc.from("admin_audit_logs").select("action").eq("actor_id", admin.id).eq("action", "founder_ai_test.revoke");
    expect(data?.length).toBe(1);
  });
});
