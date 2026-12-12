// Write load test: synthetic members log sets (workout draft saves), finish workouts and log meals at the same time,
// through the app's own save code (src/server/services/workouts.ts, diary-write.ts) signed in as each member, so the
// database sees the same queries, row-level security and triggers as in the app. What it leaves out: the Next.js
// server-action layer in front of that code (request parsing, cookies, rendering), which load-test.mjs measures for
// reads. Optional page reads run alongside when --app is given.
//
// Usage (local stack; creates synthetic members, seeds each with completed workouts, always deletes them again):
//   eval "$(npx supabase status -o env | sed 's/^/export /')"
//   LOAD_SUPABASE_URL="$API_URL" SUPABASE_ANON_KEY="$ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" \
//     npm run perf:write-load -- --members=20 --concurrency=10 --seconds=60 --history=200 [--app=http://localhost:3000] [--json=out.json]
// A hosted project only with ALLOW_REMOTE_LOAD_TEST=1, and only a staging project with no real members (never
// production). Keys come from the environment, never the command line.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { finishWorkout, saveDraftSnapshot, listHistory } from "@/server/services/workouts";
import { findOrCreateMeal } from "@/server/services/diary-write";

const opt = (name: string, fallback: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const MEMBERS = Number(opt("members", "20"));
const CONC = Number(opt("concurrency", "10"));
const SECS = Number(opt("seconds", "30"));
const HISTORY = Number(opt("history", "200"));
const APP = opt("app", "");
const JSON_OUT = opt("json", "");

const sbUrl = process.env.LOAD_SUPABASE_URL ?? "";
const anon = process.env.SUPABASE_ANON_KEY ?? "";
const service = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
function usage(msg: string): never {
  console.error(`${msg}\nSet LOAD_SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY; see the header of scripts/perf/write-load-test.ts.`);
  process.exit(2);
}
if (!sbUrl || !anon || !service) usage("Missing settings.");
for (const [k, v] of Object.entries({ members: MEMBERS, concurrency: CONC, seconds: SECS, history: HISTORY })) {
  if (!Number.isInteger(v) || v < (k === "history" ? 0 : 1) || v > 5000) usage(`--${k} must be a whole number in range.`);
}
const host = new URL(sbUrl).hostname;
const local = ["127.0.0.1", "localhost"].includes(host);
if (!local && process.env.ALLOW_REMOTE_LOAD_TEST !== "1") usage(`Refusing to load-test ${host}: set ALLOW_REMOTE_LOAD_TEST=1 for a staging project (never production).`);
if (!local && new URL(sbUrl).protocol !== "https:") usage("A hosted project must be reached over https.");

const PASSWORD = `Wl-${randomBytes(18).toString("base64url")}-9a`;
const RUN = randomBytes(4).toString("hex");
const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(sbUrl, service, noSession);

interface Member {
  id: string;
  db: SupabaseClient;
  cookie: string;
  live: { clientId: string; startedAt: string; rev: number | null; sets: number };
  /** Workouts this run finished for the member (checked against the database afterwards). */
  finished: number;
  finishedSets: number;
}
const members: Member[] = [];
const createdIds: string[] = [];
let exerciseIds: string[] = [];

const newLive = () => ({ clientId: randomUUID(), startedAt: new Date().toISOString(), rev: null, sets: 0 });

async function makeMember(i: number) {
  const email = `wload-${RUN}-${i}@example.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error || !data.user) throw new Error(`create member: ${error?.message}`);
  createdIds.push(data.user.id);
  const { error: pErr } = await admin.from("profiles").update({ onboarding_completed_at: new Date().toISOString(), display_name: `Write load ${i}` }).eq("id", data.user.id);
  if (pErr) throw new Error(`onboard member: ${pErr.message}`);
  const signIn = createClient(sbUrl, anon, noSession);
  const { data: s, error: sErr } = await signIn.auth.signInWithPassword({ email, password: PASSWORD });
  if (sErr || !s.session) throw new Error(`sign in: ${sErr?.message}`);
  const db = createClient(sbUrl, anon, { ...noSession, global: { headers: { Authorization: `Bearer ${s.session.access_token}` } } });
  const cookie = `sb-${host.split(".")[0]}-auth-token=base64-${Buffer.from(JSON.stringify(s.session)).toString("base64url")}`;
  members.push({ id: data.user.id, db, cookie, live: newLive(), finished: 0, finishedSets: 0 });
}

/** Completed workouts in bulk (service key), so finishing and history reads run against a realistic account size. */
async function seedHistory(m: Member) {
  if (!HISTORY) return;
  const day = 86_400_000;
  const sessions = Array.from({ length: HISTORY }, (_, k) => {
    const start = Date.now() - (k + 1) * day;
    return { user_id: m.id, client_id: randomUUID(), name: `Seeded ${k + 1}`, status: "completed", started_at: new Date(start).toISOString(), ended_at: new Date(start + 3_600_000).toISOString(), total_volume_kg: 3600 };
  });
  for (let c = 0; c < sessions.length; c += 200) {
    const { data: rows, error } = await admin.from("workout_sessions").insert(sessions.slice(c, c + 200)).select("id");
    if (error || !rows) throw new Error(`seed sessions: ${error?.message}`);
    const exRows = rows.flatMap((r) => exerciseIds.slice(0, 4).map((exercise_id, position) => ({ session_id: r.id, user_id: m.id, exercise_id, position })));
    const { data: ex, error: exErr } = await admin.from("workout_exercises").insert(exRows).select("id");
    if (exErr || !ex) throw new Error(`seed exercises: ${exErr?.message}`);
    const sets = ex.flatMap((e) => [1, 2, 3].map((set_number) => ({ workout_exercise_id: e.id, user_id: m.id, set_number, reps: 10, weight_kg: 30, completed: true })));
    for (let s = 0; s < sets.length; s += 1000) {
      const { error: sErr } = await admin.from("workout_sets").insert(sets.slice(s, s + 1000));
      if (sErr) throw new Error(`seed sets: ${sErr.message}`);
    }
  }
}

function exercisesFor(sets: number) {
  const perExercise = Math.max(1, Math.ceil(sets / 4));
  return exerciseIds.slice(0, 4).map((exerciseId, e) => ({
    exerciseId,
    substitutedFromId: null,
    notes: "",
    skipped: false,
    skipReason: null,
    sets: Array.from({ length: Math.max(0, Math.min(perExercise, sets - e * perExercise)) }, (_, k) => ({
      reps: 8 + (k % 3), weightKg: 40 + k * 2.5, durationSeconds: null, rpe: 8, isWarmup: false, completed: true,
    })),
  }));
}

type Op = "log set (draft save)" | "finish workout" | "log meal" | "history read" | `GET ${string}`;
// Weights per 20 operations: about what a member does in a session (many set saves, one finish, a few meals).
const MIX: Op[] = [
  ...Array<Op>(10).fill("log set (draft save)"), ...Array<Op>(2).fill("finish workout"),
  ...Array<Op>(5).fill("log meal"), ...Array<Op>(3).fill("history read"),
];
const PAGES = ["/home", "/train", "/nutrition"];
if (APP) MIX.push(...PAGES.map((p) => `GET ${p}` as Op));

const stats = new Map<Op, { lat: number[]; errors: number; samples: Set<string> }>();
const rec = (op: Op) => stats.get(op) ?? (stats.set(op, { lat: [], errors: 0, samples: new Set() }), stats.get(op)!);

async function run(m: Member, op: Op) {
  const today = new Date().toISOString().slice(0, 10);
  switch (op) {
    case "log set (draft save)": {
      const sets = m.live.sets + 1;
      const r = await saveDraftSnapshot(m.db, m.id, {
        clientId: m.live.clientId, name: "Load workout", startedAt: m.live.startedAt, userProgramId: null, programDayId: null,
        draft: { version: 2, exercises: exercisesFor(sets) }, baseRev: m.live.rev,
      });
      if (r.status !== "saved") throw new Error(`draft ${r.status}`);
      m.live.rev = r.rev; m.live.sets = sets;
      return;
    }
    case "finish workout": {
      const exercises = exercisesFor(Math.max(m.live.sets, 12));
      await finishWorkout(m.db, m.id, {
        clientId: m.live.clientId, name: "Load workout", userProgramId: null, programDayId: null,
        startedAt: m.live.startedAt, endedAt: new Date().toISOString(), pausedSeconds: 0, notes: "",
        exercises, baseRev: m.live.rev ?? undefined,
      });
      m.finishedSets += exercises.reduce((n, e) => n + e.sets.length, 0);
      m.live = newLive();
      m.finished++;
      return;
    }
    case "log meal": {
      const mealId = await findOrCreateMeal(m.db, m.id, today, "lunch", "logged");
      const { error } = await m.db.from("meal_items").insert({
        meal_id: mealId, user_id: m.id, client_id: randomUUID(), food_id: null, name: "Chicken and rice", servings: 1,
        is_estimate: false, calories: 520, protein_g: 40, carbs_g: 60, fat_g: 12, source: "custom",
      }).select("id").single();
      if (error) throw new Error(error.message);
      return;
    }
    case "history read":
      await listHistory(m.db, m.id, 30);
      return;
    default: {
      const r = await fetch(APP + op.slice(4), { headers: { cookie: m.cookie }, redirect: "manual" });
      await r.arrayBuffer();
      if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    }
  }
}

const pct = (a: number[], p: number) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor((p / 100) * a.length))]! : 0);

let interrupted = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (interrupted) process.exit(130);
    interrupted = true;
    console.error(`${signal}: stopping; the synthetic members are removed before exit (press again to quit now)…`);
  });
}

async function main() {
  const { data: ex, error } = await admin.from("exercises").select("id").order("id").limit(4);
  if (error || !ex || ex.length < 4) throw new Error(`need 4 catalogue exercises: ${error?.message ?? "too few"}`);
  exerciseIds = ex.map((e) => e.id as string);
  const t0 = performance.now();
  for (let i = 0; i < MEMBERS && !interrupted; i++) {
    await makeMember(i);
    await seedHistory(members[members.length - 1]!);
  }
  console.log(`members ${members.length}, ${HISTORY} completed workouts each, set up in ${((performance.now() - t0) / 1000).toFixed(1)} s; concurrency ${CONC}; ${SECS} s`);
  // Warm-up: one of each so first-connection costs don't count.
  for (const op of new Set(MIX)) await run(members[0]!, op).catch(() => undefined);
  members[0]!.live = newLive();

  const end = Date.now() + SECS * 1000;
  let total = 0;
  await Promise.all(Array.from({ length: CONC }, async (_, w) => {
    // Each worker keeps to its own members, so one member's draft revisions never race another worker's.
    const mine = members.filter((_, i) => i % CONC === w);
    if (!mine.length) return;
    let k = w;
    while (Date.now() < end && !interrupted) {
      const m = mine[k % mine.length]!;
      const op = MIX[(k * 7) % MIX.length]!;
      const s = rec(op);
      const t = performance.now();
      try {
        await run(m, op);
      } catch (e) {
        s.errors++;
        if (s.samples.size < 3) s.samples.add(String((e as Error).message ?? e).slice(0, 160));
        if (op !== "history read" && !op.startsWith("GET ")) m.live = newLive();
      }
      s.lat.push(performance.now() - t);
      total++;
      k++;
    }
  }));

  // Every finish the run counted is in the database exactly once, with exactly the sets it sent (none twice, none lost).
  let mismatches = 0;
  for (const m of members) {
    const { count } = await admin.from("workout_sessions").select("id", { count: "exact", head: true }).eq("user_id", m.id).eq("status", "completed");
    const { count: sets } = await admin.from("workout_sets").select("id", { count: "exact", head: true }).eq("user_id", m.id);
    const wantSets = HISTORY * 12 + m.finishedSets;
    if (count !== HISTORY + m.finished || sets !== wantSets) {
      mismatches++;
      console.error(`member ${members.indexOf(m)}: ${count} completed workouts and ${sets} sets, expected ${HISTORY + m.finished} and ${wantSets}`);
    }
  }
  console.log(`check: completed workouts and sets match for ${members.length - mismatches} of ${members.length} members`);
  const rows = [...stats].map(([op, s]) => ({ op, n: s.lat.length, p50: Math.round(pct(s.lat, 50)), p95: Math.round(pct(s.lat, 95)), p99: Math.round(pct(s.lat, 99)), errors: s.errors, samples: [...s.samples] }));
  console.log(`total operations ${total} in ${SECS} s = ${(total / SECS).toFixed(1)} ops/s`);
  console.log("operation | n | p50 ms | p95 ms | p99 ms | errors");
  for (const r of rows) console.log(`${r.op} | ${r.n} | ${r.p50} | ${r.p95} | ${r.p99} | ${r.errors}${r.samples.length ? `  (${r.samples.join("; ")})` : ""}`);
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ run: RUN, members: members.length, history: HISTORY, concurrency: CONC, seconds: SECS, total, target: local ? "local" : "remote", rows }, null, 2));
  return rows.some((r) => r.errors > 0) || mismatches ? 1 : 0;
}

async function runAll() {
  let code = 1;
  try {
    code = await main();
  } catch (e) {
    console.error(`write load test failed: ${(e as Error).message}`);
  } finally {
    // Deleting the account removes every row it wrote (foreign keys cascade from the member).
    let removed = 0;
    for (const id of createdIds) {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (!error) removed++;
      else console.error(`could not remove synthetic member ${id}: ${error.message}`);
    }
    console.log(`removed ${removed} of ${createdIds.length} synthetic members (run ${RUN})`);
    process.exit(interrupted ? 130 : code);
  }
}
void runAll();
