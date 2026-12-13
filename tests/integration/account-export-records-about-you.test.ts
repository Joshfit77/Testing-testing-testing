import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonClient, createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * A data-access export covers what the service holds about the member, not only what they entered: staff notes and
 * audit entries about their account, the staff test lists they are on, AI requests given back to them, and their
 * sign-in history. Members can't read those tables, so the export reads them through my_records_held(), which returns
 * only the calling member's own records and leaves out staff identities and the app's internal costs. Another member's
 * session gets nothing about them.
 */
const available = await stackAvailable();
const db = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

/** Runs one statement on the local test database (auth.audit_log_entries can't be written through the API). */
function psql(query: string): void {
  const r = spawnSync("psql", [db, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" });
  if (r.error || r.status !== 0) throw new Error(`psql failed (is psql installed and TEST_DB_URL right?): ${r.error?.message ?? r.stderr}`);
}

describe.skipIf(!available)("data export: records the service holds about the member", () => {
  const svc = serviceClient();
  let alice: TestUser;
  let bob: TestUser;
  let staff: TestUser;
  // Two sign-in history rows written for this test: one the member made, one a staff member made about them.
  const ownEventId = randomUUID();
  const staffEventId = randomUUID();

  beforeAll(async () => {
    alice = await createTestUser("export-held-alice");
    bob = await createTestUser("export-held-bob");
    staff = await createTestUser("export-held-staff");
    const audit = await svc.from("admin_audit_logs").insert([
      { actor_id: staff.id, action: "sandbox_tester.add", entity_type: "sandbox_tester", entity_id: alice.id, details: { note: "QQ-ALICE-AUDIT" } },
      { actor_id: staff.id, action: "sandbox_tester.add", entity_type: "sandbox_tester", entity_id: bob.id, details: { note: "QQ-BOB-AUDIT" } },
    ]);
    expect(audit.error).toBeNull();
    expect((await svc.from("sandbox_testers").insert([{ user_id: alice.id, note: "QQ-ALICE-SANDBOX", added_by: staff.id }, { user_id: bob.id, note: "QQ-BOB-SANDBOX", added_by: staff.id }])).error).toBeNull();
    expect((await svc.from("ai_live_testers").insert([{ user_id: alice.id, note: "QQ-ALICE-LIVE", added_by: staff.id }, { user_id: bob.id, note: "QQ-BOB-LIVE", added_by: staff.id }])).error).toBeNull();
    expect((await svc.from("ai_returned_requests").insert([{ user_id: alice.id, kind: "chat", charge_micros: 987654, failure_kind: "timeout" }, { user_id: bob.id, kind: "chat", charge_micros: 123456, failure_kind: "timeout" }])).error).toBeNull();
    const own = JSON.stringify({ action: "token_refreshed", actor_id: alice.id, log_type: "token" });
    const byStaff = JSON.stringify({ action: "user_modified", actor_id: staff.id, log_type: "user", traits: { user_id: alice.id } });
    psql(
      `insert into auth.audit_log_entries (instance_id, id, payload, created_at, ip_address) values ` +
        `('00000000-0000-0000-0000-000000000000', '${ownEventId}', '${own}'::json, now(), '198.51.100.7'), ` +
        `('00000000-0000-0000-0000-000000000000', '${staffEventId}', '${byStaff}'::json, now(), '203.0.113.9')`,
    );
  });

  afterAll(async () => {
    psql(`delete from auth.audit_log_entries where id in ('${ownEventId}', '${staffEventId}')`);
    if (alice) await svc.from("admin_audit_logs").delete().in("entity_id", [alice.id, bob.id]);
    await Promise.all([alice, bob, staff].filter(Boolean).map((u) => deleteTestUser(u)));
  });

  it("the member's export includes staff notes, test lists, given-back requests and sign-ins about them", async () => {
    const { exportUserData } = await import("@/server/services/account");
    const out = (await exportUserData(alice.client, alice.id, alice.email)) as Record<string, unknown>;
    const held = out.records_about_you as Record<string, unknown>;
    expect(held).toBeTruthy();
    const text = JSON.stringify(held);
    for (const mine of ["QQ-ALICE-AUDIT", "QQ-ALICE-SANDBOX", "QQ-ALICE-LIVE"]) expect(text).toContain(mine);
    expect(held.ai_requests_given_back).toEqual([expect.objectContaining({ kind: "chat", failure_kind: "timeout" })]);
    // Sign-ins (createTestUser signs in with a password) are listed, without the raw provider payload.
    const signIns = held.sign_in_events as { action: string }[];
    expect(signIns.length).toBeGreaterThan(0);
    expect(signIns.map((e) => e.action)).toContain("login");
    // Staff identities and the app's internal cost are left out.
    expect(text).not.toContain(staff.id);
    expect(text).not.toContain("987654");
    expect(text).not.toMatch(/actor_id|added_by|charge_micros/);
    // Nothing about another member.
    expect(text).not.toMatch(/QQ-BOB/);
    expect(text).not.toContain(bob.id);
  });

  it("sign-in history shows the member's own IP addresses, never the address a staff member acted from", async () => {
    const { exportUserData } = await import("@/server/services/account");
    const out = (await exportUserData(alice.client, alice.id, alice.email)) as Record<string, unknown>;
    const signIns = (out.records_about_you as { sign_in_events: { action: string; ip_address: string | null }[] }).sign_in_events;
    expect(signIns).toContainEqual(expect.objectContaining({ action: "token_refreshed", ip_address: "198.51.100.7" }));
    // The staff member's change to the account is listed, without where the staff member was.
    expect(signIns).toContainEqual(expect.objectContaining({ action: "user_modified", ip_address: null }));
    expect(JSON.stringify(signIns)).not.toContain("203.0.113.9");
  });

  it("another member's session never gets someone else's records, whatever id it asks for", async () => {
    const { exportUserData } = await import("@/server/services/account");
    const stolen = (await exportUserData(bob.client, alice.id, alice.email)) as Record<string, unknown>;
    expect(JSON.stringify(stolen.records_about_you ?? {})).not.toMatch(/QQ-ALICE/);
    const direct = await bob.client.rpc("my_records_held", { p_user: alice.id });
    expect(JSON.stringify(direct.data ?? {})).not.toMatch(/QQ-ALICE/);
    const anon = await anonClient().rpc("my_records_held", { p_user: alice.id });
    expect(anon.error).not.toBeNull();
  });
});
