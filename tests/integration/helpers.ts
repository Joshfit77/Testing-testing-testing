import { spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;
export const anonKey = () => process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
export const serviceKey = () => process.env.SUPABASE_SERVICE_ROLE_KEY!;

export function serviceClient(): SupabaseClient {
  return createClient(url(), serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });
}

export function anonClient(): SupabaseClient {
  return createClient(url(), anonKey(), { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * Whether the local Supabase stack is reachable. Suites skip themselves when it isn't, which is convenient on a laptop
 * without Docker but would let a broken CI job pass silently: with REQUIRE_TEST_STACK=1 (set in CI and by
 * `npm run verify`) an unreachable stack fails the run instead.
 */
export async function stackAvailable(): Promise<boolean> {
  let ok = false;
  try {
    const res = await fetch(`${url()}/auth/v1/health`, { headers: { apikey: anonKey() }, signal: AbortSignal.timeout(3000) });
    ok = res.ok;
  } catch {
    ok = false;
  }
  if (!ok && requireStack()) {
    throw new Error(`REQUIRE_TEST_STACK is set but the Supabase stack at ${url()} isn't reachable. Run \`npx supabase start\`.`);
  }
  return ok;
}

export function requireStack(): boolean {
  return process.env.REQUIRE_TEST_STACK === "1" || process.env.REQUIRE_TEST_STACK === "true";
}

export interface TestUser {
  id: string;
  email: string;
  client: SupabaseClient;
}

/** The birth year a test user made by createTestUser is given: an adult (30). */
export const TEST_USER_BIRTH_YEAR = new Date().getUTCFullYear() - 30;

/**
 * Create a confirmed user via the admin API and return a client signed in as them (RLS applies).
 *
 * The user has finished onboarding (onboarding_completed_at and an adult birth year, set by the server as the app's own
 * onboarding sets them), like every member who uses the app past its first screens. Pass `onboarded: false` for a
 * member who signed up but hasn't finished onboarding: neither is set, as right after sign-up.
 */
export async function createTestUser(label: string, opts: { id?: string; onboarded?: boolean } = {}): Promise<TestUser> {
  const admin = serviceClient();
  const email = `it-${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  const password = "Integration-Test-1";
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: label }, ...(opts.id ? { id: opts.id } : {}) });
  if (error || !data.user) throw error ?? new Error("createUser failed");
  if (opts.onboarded !== false) {
    const { error: onboardError } = await admin.from("profiles").update({ onboarding_completed_at: new Date().toISOString(), birth_year: TEST_USER_BIRTH_YEAR }).eq("id", data.user.id);
    if (onboardError) throw onboardError;
  }
  const client = anonClient();
  const { error: signInErr } = await client.auth.signInWithPassword({ email, password });
  if (signInErr) throw signInErr;
  return { id: data.user.id, email, client };
}

/**
 * Record what a member accepts when they sign up through the app (the Terms, the Privacy Policy and the health & AI
 * notice, at the versions this code publishes), as the sign-up trigger does. A test user made with createTestUser has
 * none, and the database lets a member finish onboarding only with all three (migration 121).
 */
export async function recordSignupAcceptances(userId: string, documents: ("terms" | "privacy" | "risk_acknowledgment")[] = ["terms", "privacy", "risk_acknowledgment"]): Promise<void> {
  const { signupAcceptances } = await import("@/lib/legal/versions");
  const svc = serviceClient();
  const rows = signupAcceptances().filter((a) => documents.includes(a.document as (typeof documents)[number]));
  const listed = await svc
    .from("legal_document_versions")
    .upsert(rows.map((a) => ({ document: a.document, version: a.version, document_sha256: a.sha256 })), { onConflict: "document,version,document_sha256", ignoreDuplicates: true });
  if (listed.error) throw listed.error;
  const { error } = await svc.from("legal_acceptances").insert(rows.map((a) => ({ user_id: userId, document: a.document, version: a.version, document_sha256: a.sha256, source: "signup" })));
  if (error) throw error;
}

export async function deleteTestUser(user: TestUser | undefined) {
  if (user) await serviceClient().auth.admin.deleteUser(user.id);
}

export async function exerciseIds(slugs: string[]): Promise<Record<string, string>> {
  const { data } = await serviceClient().from("exercises").select("id, slug").in("slug", slugs);
  return Object.fromEntries((data ?? []).map((e) => [e.slug as string, e.id as string]));
}

/** Give a test user a plan (as an admin grant), for tests of paid features: the database checks the plan too. */
export async function grantPlan(user: TestUser, plan: "plus" | "pro"): Promise<void> {
  const { error } = await serviceClient().from("user_entitlements").upsert({ user_id: user.id, plan, source: "admin" }, { onConflict: "user_id" });
  if (error) throw error;
}

/**
 * Switch a feature flag for a suite, and return a function that puts back what was there (removing the row if there
 * was none). Flags are global, so a suite that needs one in a known state sets it and restores it; integration files
 * run one at a time, so two suites never hold the same flag at once.
 */
export async function setFeatureFlag(key: string, enabled: boolean): Promise<() => Promise<void>> {
  const svc = serviceClient();
  const { data: before, error: readError } = await svc.from("feature_flags").select("enabled").eq("key", key).maybeSingle();
  if (readError) throw readError;
  const { error } = await svc.from("feature_flags").upsert({ key, enabled, ...(before ? {} : { description: `${key} (integration test)` }) }, { onConflict: "key" });
  if (error) throw error;
  return async () => {
    const restore = before ? await svc.from("feature_flags").update({ enabled: before.enabled }).eq("key", key) : await svc.from("feature_flags").delete().eq("key", key);
    if (restore.error) throw restore.error;
  };
}

/**
 * Snapshot today's and this month's global AI budget rows and alerts (migrations 066 and 081) and return a function that
 * puts them back. Suites that move global spend use it so they don't leave holds or spend behind for later suites.
 */
export async function snapshotAiBudgets(now = new Date()): Promise<() => Promise<void>> {
  const svc = serviceClient();
  const month = `${now.toISOString().slice(0, 7)}-01`;
  const day = now.toISOString().slice(0, 10);
  const [m, ma, d, da] = await Promise.all([
    svc.from("ai_budget_months").select("*").eq("month", month).maybeSingle(),
    svc.from("ai_budget_alerts").select("*").eq("month", month),
    svc.from("ai_budget_days").select("*").eq("day", day).maybeSingle(),
    svc.from("ai_budget_day_alerts").select("*").eq("day", day),
  ]);
  return async () => {
    await svc.from("ai_budget_alerts").delete().eq("month", month);
    if (ma.data?.length) await svc.from("ai_budget_alerts").insert(ma.data);
    if (m.data) await svc.from("ai_budget_months").upsert(m.data);
    else await svc.from("ai_budget_months").delete().eq("month", month);
    await svc.from("ai_budget_day_alerts").delete().eq("day", day);
    if (da.data?.length) await svc.from("ai_budget_day_alerts").insert(da.data);
    if (d.data) await svc.from("ai_budget_days").upsert(d.data);
    else await svc.from("ai_budget_days").delete().eq("day", day);
  };
}

/**
 * Set today's and this month's app-wide AI spend to 0 (rows that exist only; budgets untouched), for suites whose checks
 * need room in the app-wide budget (program drafts, the larger model) whatever earlier runs left there. Call it after
 * snapshotAiBudgets, which puts the counters back. The integration global setup does the same for the whole run, but
 * only when psql reaches the test database (TEST_DB_URL); this goes through the API like the rest of the suite.
 */
export async function clearAiSpend(now = new Date()): Promise<void> {
  const svc = serviceClient();
  const month = `${now.toISOString().slice(0, 7)}-01`;
  const day = now.toISOString().slice(0, 10);
  const [d, m] = await Promise.all([
    svc.from("ai_budget_days").update({ spent_micros: 0, reserved_micros: 0 }).eq("day", day),
    svc.from("ai_budget_months").update({ spent_micros: 0, reserved_micros: 0 }).eq("month", month),
  ]);
  if (d.error) throw d.error;
  if (m.error) throw m.error;
}

/** RFC 6238 time-based one-time code (SHA-1, 30 s, 6 digits), as an authenticator app computes it, for tests. */
export function totpCode(secretBase32: string, at: number = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of secretBase32.replace(/=+$/, "").toUpperCase()) {
    const v = alphabet.indexOf(ch);
    if (v < 0) continue;
    bits += v.toString(2).padStart(5, "0");
  }
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const n = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return n.toString().padStart(6, "0");
}

/**
 * Make a test user an administrator as the app requires (migration 085): role admin, plus an authenticator enrolled and
 * verified, so their client's session is at aal2. A password-only session of an admin has no admin rights.
 */
export async function makeAdmin(user: TestUser): Promise<{ factorId: string; secret: string }> {
  const { error: roleErr } = await serviceClient().from("profiles").update({ role: "admin" }).eq("id", user.id);
  if (roleErr) throw roleErr;
  const { data, error } = await user.client.auth.mfa.enroll({ factorType: "totp", friendlyName: `test-${crypto.randomUUID().slice(0, 8)}` });
  if (error || !data) throw error ?? new Error("enroll failed");
  const { error: vErr } = await user.client.auth.mfa.challengeAndVerify({ factorId: data.id, code: totpCode(data.totp.secret) });
  if (vErr) throw vErr;
  return { factorId: data.id, secret: data.totp.secret };
}

/**
 * Reserve a photo upload the way the app does before sending a file (migration 20261127000097): the progress-photos and
 * body-scans buckets only accept a file the member reserved. Returns 'ok', 'limit', or null when the call was refused.
 */
export async function reserveUpload(client: SupabaseClient, bucket: string, path: string, bytes?: number): Promise<string | null> {
  const { data, error } = await client.rpc("reserve_storage_upload", bytes == null ? { p_bucket: bucket, p_name: path } : { p_bucket: bucket, p_name: path, p_bytes: bytes });
  return error ? null : (data as string);
}

/**
 * Store a birth year on a member's profile as an account from before the database's age check could hold it: written with
 * psql (TEST_DB_URL, default: the local Supabase CLI database) with triggers off for that one statement. The app and the
 * API refuse a new birth year under 18, so this is the only way to stand in for such an account. Test databases only.
 */
export function storeBirthYearUnchecked(userId: string, birthYear: number): void {
  if (!/^[0-9a-f-]{36}$/.test(userId) || !Number.isInteger(birthYear)) throw new Error("bad test input");
  const db = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  const query = `begin; set local session_replication_role = replica; update public.profiles set birth_year = ${birthYear} where id = '${userId}'; commit;`;
  const r = spawnSync("psql", [db, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" });
  if (r.error || r.status !== 0) throw new Error(`psql failed (is psql installed and TEST_DB_URL right?): ${r.error?.message ?? r.stderr}`);
}
