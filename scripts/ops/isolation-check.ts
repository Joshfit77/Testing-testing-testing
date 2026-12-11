/**
 * Two-account isolation check (E-03c): signs in as two ordinary members through the public API (the anon key and each
 * member's own password, exactly what a tampered app could do) and checks that member B, and a signed-out visitor,
 * cannot see or change member A's rows in any member-owned table, or list A's private files.
 *
 *   ISO_SUPABASE_URL=https://xyz.supabase.co ISO_ANON_KEY=… \
 *   ISO_A_EMAIL=… ISO_A_PASSWORD=… ISO_B_EMAIL=… ISO_B_PASSWORD=… \
 *   npm run -s ops:isolation -- [--json=out.json] [--include-delete]
 *
 * It needs no service-role key, so it can run against staging from any computer. Use two TEST accounts only: A should
 * have used the app (logged a workout, a meal, a journal entry, a photo) so there is something to protect; a table where
 * A has no rows is reported as "not proven" rather than passed.
 *
 * What it does to the data: reads; an update that sets A's owner column to the value it already has (a no-op even if
 * the rules were broken); and, only with --include-delete, a delete aimed at A's rows (if isolation were broken, that
 * would really delete A's test rows: that is why it is opt-in). It never inserts, and never prints emails, ids or tokens.
 *
 * Not covered here (the integration test tests/integration/cross-user-isolation.test.ts covers them locally, with the
 * service role): inserting rows that claim to be A's, attaching child rows to A's parents, admin visibility and
 * security-definer functions called with A's id.
 *
 * Exit code: 0 all checks passed (some may be "not proven"), 1 a leak was found, 2 a usage or sign-in problem.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { USER_STORAGE_BUCKETS, USER_TABLES } from "@/server/services/account";

type Verdict = "ok" | "LEAK" | "not proven" | "skipped";
interface Row {
  check: string;
  target: string;
  verdict: Verdict;
  detail: string;
}

const args = process.argv.slice(2);
const includeDelete = args.includes("--include-delete");
const jsonOut = args.find((a) => a.startsWith("--json="))?.slice(7);

function need(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) {
    console.error(`isolation-check: ${name} is not set (see the header of scripts/ops/isolation-check.ts).`);
    process.exit(2);
  }
  return v;
}

const url = new URL(need("ISO_SUPABASE_URL"));
const anonKey = need("ISO_ANON_KEY");
const local = ["localhost", "127.0.0.1"].includes(url.hostname);
if (url.protocol !== "https:" && !local) {
  console.error("isolation-check: refusing a non-https address (http is allowed only for localhost).");
  process.exit(2);
}
if (anonKey.length > 20 && /service_role/.test(Buffer.from(anonKey.split(".")[1] ?? "", "base64url").toString("utf8"))) {
  console.error("isolation-check: ISO_ANON_KEY is a service-role key. Use the public anon key: the check must run as members do.");
  process.exit(2);
}

const client = (): SupabaseClient => createClient(url.toString(), anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function signIn(label: string, email: string, password: string): Promise<{ db: SupabaseClient; id: string }> {
  const db = client();
  const { data, error } = await db.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    console.error(`isolation-check: member ${label} could not sign in (${error?.message ?? "no user"}).`);
    process.exit(2);
  }
  return { db, id: data.user.id };
}

const rows: Row[] = [];
const add = (check: string, target: string, verdict: Verdict, detail = "") => rows.push({ check, target, verdict, detail });
/** PostgREST answers "permission denied" (42501) when the role may not touch the table at all: that is isolation too. */
const denied = (code: string | undefined) => code === "42501";

async function main() {
  const a = await signIn("A", need("ISO_A_EMAIL"), need("ISO_A_PASSWORD"));
  const b = await signIn("B", need("ISO_B_EMAIL"), need("ISO_B_PASSWORD"));
  if (a.id === b.id) {
    console.error("isolation-check: A and B are the same account. Use two different test accounts.");
    process.exit(2);
  }
  const anon = client();

  for (const { table, column, orColumn } of USER_TABLES) {
    // What A can see of A's own rows: the baseline that makes the other checks meaningful.
    const own = await a.db.from(table).select(column, { count: "exact", head: true }).eq(column, a.id);
    const ownCount = own.error ? null : (own.count ?? 0);
    const proven = (ownCount ?? 0) > 0;
    const baseline = own.error ? `A's own read failed (${own.error.code ?? own.error.message})` : `A has ${ownCount} row(s)`;

    for (const [who, db] of [["member B", b.db], ["visitor", anon]] as const) {
      const cols = orColumn ? [column, orColumn] : [column];
      for (const col of cols) {
        const r = await db.from(table).select(col).eq(col, a.id).limit(5);
        const n = r.data?.length ?? 0;
        if (n > 0) add(`${who} reads A's rows (${col})`, table, "LEAK", `${n} row(s) returned; ${baseline}`);
        else if (r.error && !denied(r.error.code)) add(`${who} reads A's rows (${col})`, table, "not proven", `error ${r.error.code ?? ""} ${r.error.message}`);
        else add(`${who} reads A's rows (${col})`, table, proven ? "ok" : "not proven", proven ? baseline : `${baseline}: nothing to protect`);
      }
    }

    // A no-op update aimed at A's rows: setting the owner column to the value it already has.
    const u = await b.db.from(table).update({ [column]: a.id }).eq(column, a.id).select(column);
    const un = u.data?.length ?? 0;
    if (un > 0) add("member B updates A's rows", table, "LEAK", `${un} row(s) updated (no-op value); ${baseline}`);
    else add("member B updates A's rows", table, proven ? "ok" : "not proven", u.error ? `refused (${u.error.code ?? u.error.message})` : "0 rows");

    if (includeDelete) {
      const d = await b.db.from(table).delete().eq(column, a.id).select(column);
      const dn = d.data?.length ?? 0;
      if (dn > 0) add("member B deletes A's rows", table, "LEAK", `${dn} row(s) DELETED from A's test account; ${baseline}`);
      else add("member B deletes A's rows", table, proven ? "ok" : "not proven", d.error ? `refused (${d.error.code ?? d.error.message})` : "0 rows");
    } else add("member B deletes A's rows", table, "skipped", "run with --include-delete");
  }

  for (const bucket of USER_STORAGE_BUCKETS) {
    const own = await a.db.storage.from(bucket).list(a.id, { limit: 100 });
    const ownCount = own.data?.filter((o) => o.name !== ".emptyFolderPlaceholder").length ?? 0;
    for (const [who, db] of [["member B", b.db], ["visitor", anon]] as const) {
      const r = await db.storage.from(bucket).list(a.id, { limit: 100 });
      const n = r.data?.filter((o) => o.name !== ".emptyFolderPlaceholder").length ?? 0;
      if (n > 0) add(`${who} lists A's files`, `storage:${bucket}`, "LEAK", `${n} object(s) listed`);
      else add(`${who} lists A's files`, `storage:${bucket}`, ownCount > 0 ? "ok" : "not proven", `A has ${ownCount} object(s)`);
      // Downloading one of A's objects by its name (names are not secret enough to rely on).
      const first = own.data?.find((o) => o.id && o.name !== ".emptyFolderPlaceholder");
      if (first) {
        const dl = await db.storage.from(bucket).download(`${a.id}/${first.name}`);
        add(`${who} downloads A's file`, `storage:${bucket}`, dl.data ? "LEAK" : "ok", dl.data ? `${dl.data.size} bytes downloaded` : "refused");
      }
    }
  }

  await Promise.all([a.db.auth.signOut(), b.db.auth.signOut()]);

  const leaks = rows.filter((r) => r.verdict === "LEAK");
  const count = (v: Verdict) => rows.filter((r) => r.verdict === v).length;
  for (const r of leaks) console.log(`LEAK       ${r.target.padEnd(34)} ${r.check}: ${r.detail}`);
  // "not proven" because of an error (not simply nothing to protect) is worth reading line by line.
  for (const r of rows.filter((r) => r.verdict === "not proven" && /error|failed/.test(r.detail))) {
    console.log(`not proven ${r.target.padEnd(34)} ${r.check}: ${r.detail}`);
  }
  const unproven = [...new Set(rows.filter((r) => r.verdict === "not proven").map((r) => r.target))];
  const proven = [...new Set(rows.filter((r) => r.verdict === "ok").map((r) => r.target))].filter((t) => !unproven.includes(t));
  console.log(`\nProven (A has data there, and nothing leaked): ${proven.join(", ") || "none"}`);
  if (unproven.length) console.log(`Not proven (A has no data there yet): ${unproven.join(", ")}`);
  console.log(
    `\nisolation-check against ${local ? "a local stack" : url.hostname}: ${count("ok")} ok, ${count("LEAK")} LEAK, ${count("not proven")} not proven, ${count("skipped")} skipped (${USER_TABLES.length} tables, ${USER_STORAGE_BUCKETS.length} buckets).`,
  );
  if (count("not proven")) console.log('"not proven": A has nothing there to protect, or the read failed for another reason. Use the app as A in that area and run again.');
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ target: local ? "local" : url.hostname, includeDelete, rows }, null, 2));
  process.exit(leaks.length ? 1 : 0);
}

main().catch((e) => {
  console.error("isolation-check: failed:", e instanceof Error ? e.message : e);
  process.exit(2);
});
