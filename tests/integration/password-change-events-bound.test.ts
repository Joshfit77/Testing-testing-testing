import { spawnSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Password changes are recorded without letting one account grow the record without end (migration 132).
 *
 * The trigger on auth.users records each password change in password_change_events (migration 120), and the account
 * deletion hold reads the newest row: when it was made, and whether the app marked it as set from a reset email's link.
 * A member can change their password through the auth server as often as they like, so each account now keeps at most
 * 20 rows a day (UTC days); a later change that day updates the account's newest row instead (its time, the reset-link
 * mark cleared, and later_changes counting it). The hold and the app's marking work as before.
 *
 * Each case changes the password directly in the database (as the auth server does) inside one transaction that is
 * rolled back, so no row is kept.
 */
let available = false;
const users: TestUser[] = [];
const svc = serviceClient();

beforeAll(async () => {
  available = await stackAvailable();
});
afterAll(async () => {
  await Promise.all(users.map((u) => deleteTestUser(u)));
});

async function member(label: string): Promise<TestUser> {
  const u = await createTestUser(label);
  users.push(u);
  return u;
}

/** Runs `body` in one transaction that is rolled back; returns the rows it selects, as "a|b|c" lines. */
function rolledBack(body: string): string[] {
  const db = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  const r = spawnSync("psql", [db, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", `begin; ${body}; rollback;`], { encoding: "utf8" });
  if (r.error || r.status !== 0) throw new Error(`psql failed: ${r.error?.message ?? r.stderr}`);
  return r.stdout.trim().split("\n").filter(Boolean);
}

/** SQL that changes the member's password `n` times, each to a new value, as the auth server would. */
const change = (u: TestUser, n: number, tag: string) => `
  do $$ begin
    for i in 1..${n} loop
      update auth.users set encrypted_password = '${tag}-' || i || '-' || clock_timestamp()::text where id = '${u.id}';
    end loop;
  end $$`;
const rowsOf = (u: TestUser) => `(select count(*) from public.password_change_events where user_id = '${u.id}')`;
const holdOf = (u: TestUser) => `(public.password_change_hold_until('${u.id}') is not null)`;
const newest = (u: TestUser) => `
  (select e.via_reset_link::text || ',' || e.later_changes::text || ',' || (e.changed_at = now())::text
   from public.password_change_events e where e.user_id = '${u.id}' order by e.changed_at desc, e.id desc limit 1)`;

describe("password change records stay bounded", () => {
  it("200 password changes in one day keep at most 20 rows, and the newest row carries the latest change", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("pwchange-many");
    const out = rolledBack(`${change(u, 200, "many")}; select 'rows=' || ${rowsOf(u)} || ' hold=' || ${holdOf(u)} || ' newest=' || ${newest(u)}`);
    // 20 rows, the newest holding the other 180 changes, made in this transaction (now()), not from a reset link.
    expect(out).toEqual(["rows=20 hold=true newest=false,180,true"]);
  });

  it("a change past the day's 20 after a reset-link change still holds account deletion, and the app can still mark it", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("pwchange-hold");
    const out = rolledBack(`
      ${change(u, 20, "first")};
      select public.confirm_password_change_by_reset_link('${u.id}');
      select 'after reset link: rows=' || ${rowsOf(u)} || ' hold=' || ${holdOf(u)} || ' newest=' || ${newest(u)};
      ${change(u, 1, "outside")};
      select 'after a change outside it: rows=' || ${rowsOf(u)} || ' hold=' || ${holdOf(u)} || ' newest=' || ${newest(u)};
      select public.confirm_password_change_by_reset_link('${u.id}');
      select 'marked again: rows=' || ${rowsOf(u)} || ' hold=' || ${holdOf(u)} || ' newest=' || ${newest(u)}`);
    expect(out).toEqual([
      "t",
      "after reset link: rows=20 hold=false newest=true,0,true",
      // The 21st change of the day is folded into the newest row: the reset-link mark is cleared, so the hold is back.
      "after a change outside it: rows=20 hold=true newest=false,1,true",
      "t",
      "marked again: rows=20 hold=false newest=true,1,true",
    ]);
  });

  it("changes on an earlier day do not count towards today's 20", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("pwchange-yesterday");
    const out = rolledBack(`
      insert into public.password_change_events (user_id, changed_at)
        select '${u.id}', date_trunc('day', now() at time zone 'utc') at time zone 'utc' - interval '1 minute' from generate_series(1, 25);
      ${change(u, 1, "today")};
      select 'rows=' || ${rowsOf(u)} || ' today=' || (select count(*) from public.password_change_events
        where user_id = '${u.id}' and changed_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc') || ' newest=' || ${newest(u)}`);
    // The 25 rows from yesterday are kept as they are, and today's first change gets a row of its own.
    expect(out).toEqual(["rows=26 today=1 newest=false,0,true"]);
  });

  it("a password changed through the auth server is still recorded, one row for the change", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("pwchange-auth");
    const changed = await u.client.auth.updateUser({ password: "Integration-Test-2-Changed" });
    expect(changed.error).toBeNull();
    const { data, error } = await svc.from("password_change_events").select("via_reset_link, later_changes").eq("user_id", u.id);
    expect(error).toBeNull();
    expect(data).toEqual([{ via_reset_link: false, later_changes: 0 }]);
  });
});
