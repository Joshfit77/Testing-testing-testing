/**
 * Compact, token-efficient athlete context for the AI coach.
 *
 * `AthleteSnapshot` is plain data loaded server-side with the user's own session (RLS); the
 * formatting here is pure so it can be unit-tested with fixtures. Nothing about other users is ever
 * part of a snapshot.
 */
import { addDays } from "@/lib/domain/dates";
import { doubtedSetIds, type DoubtedSession, type LiftChecks } from "@/lib/domain/lift-checks";
import { bodyweightToUse, checkWeighIns } from "@/lib/domain/record-checks";
import { dailyStreak, weeklyStreak } from "@/lib/domain/streak";
import { estimateOneRepMax } from "@/lib/domain/strength";
import { displayWeight, weightUnit } from "@/lib/domain/units";
import { EQUIPMENT, PROGRAM_TYPES, type UnitSystem } from "@/lib/domain/types";
import { stepDaysFromHealthPlatform, WELLNESS_CONTEXT_OFF_LINE } from "@/lib/domain/health-ai-sharing";
import { inertText, untrustedBlock } from "@/lib/ai/untrusted";
import { JOURNAL_KIND_LABELS, type SharedJournalEntry } from "@/lib/domain/journal";
import type { CoachMemory } from "./memory";
import { FULL_DAY_MEALS } from "./nutrition-analysis";

export interface SnapshotSet {
  /** The set's database id, when it came from the log: how a verdict on the set (`liftChecks`) is matched to it. */
  id?: string;
  reps: number | null;
  weightKg: number | null;
  seconds: number | null;
  rpe: number | null;
}

export interface SnapshotWorkoutExercise {
  slug: string;
  name: string;
  skipped: boolean;
  skipReason: string | null;
  /** Database ids of this logged block and of its exercise, when it came from the log. */
  blockId?: string;
  exerciseId?: string;
  /** Completed, non-warm-up sets only. */
  sets: SnapshotSet[];
}

export interface SnapshotWorkout {
  date: string;
  name: string;
  volumeKg: number;
  exercises: SnapshotWorkoutExercise[];
}

export interface SnapshotProgramExercise {
  slug: string;
  name: string;
  sets: number;
  reps: string | null;
  seconds: number | null;
  rpe: number | null;
  intensity: string | null;
}

export interface SnapshotProgramDay {
  dayNumber: number;
  name: string;
  focus: string;
  exercises: SnapshotProgramExercise[];
}

export interface SnapshotProgram {
  name: string;
  /** curated | starter | ai | custom — only the user's own (non-curated) programs can be edited. */
  source: string;
  editable: boolean;
  week: number;
  durationWeeks: number;
  daysPerWeek: number;
  nextDay: number;
  weekFocus: string | null;
  isDeload: boolean;
  days: SnapshotProgramDay[];
}

export interface AthleteSnapshot {
  today: string;
  units: UnitSystem;
  age: number | null;
  sex: string | null;
  heightCm: number | null;
  goal: string | null;
  experience: string | null;
  daysPerWeek: number | null;
  sessionMinutes: number | null;
  equipment: string[];
  preferredTypes: string[];
  dietType: string | null;
  /** Only present when the user consented to wellness data. */
  limitations: string | null;
  goalWeightKg: number | null;
  weeklyChangeKg: number | null;
  activity: string | null;
  /**
   * The app's budget. With sex not on file, maintenance is the midpoint of the male and female estimates (`basis`),
   * and `maintenanceRange` is the range the real figure lies in.
   */
  budget: {
    maintenance: number;
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    floored: boolean;
    basis?: "sex_specific" | "midpoint";
    maintenanceRange?: [number, number] | null;
  } | null;
  targets: { calories: number; protein_g: number; carbs_g: number; fat_g: number; water_ml: number; isEstimate: boolean } | null;
  todayIntake: { calories: number; protein: number; carbs: number; fat: number; items: number };
  /** Last 7 days of logged food (days with entries only), with how many of the four meal slots have entries. */
  nutritionWeek: { date: string; calories: number; protein: number; mealsLogged: number }[];
  program: SnapshotProgram | null;
  /** Newest first. */
  workouts: SnapshotWorkout[];
  /**
   * Which sets of the lifts in `workouts` and `prs` are probably typing mistakes, worked out from each lift's own
   * history when the snapshot was loaded (src/server/coach/lift-checks.ts). The formatting here never judges the ten
   * workouts by themselves: without this, nothing is left out.
   */
  liftChecks?: LiftChecks | null;
  /** All completed session dates over the last ~120 days (for adherence and streaks). */
  sessionDates: string[];
  prs: { name: string; slug: string; e1rmKg: number; achievedOn: string }[];
  /** Oldest first. */
  weights: { date: string; kg: number }[];
  steps: { date: string; steps: number }[];
  stepGoal: number | null;
  /**
   * Days in the last 7 with steps Apple Health or Health Connect supplied, left out of `steps` because the member hasn't
   * allowed sharing them with the AI. They were logged, so they are never reported as unlogged (Phase 5, QC-3).
   */
  stepDaysNotShared?: number;
  supplements: string[];
  readiness: { score: number; date: string } | null;
  /** False when optional wellness data (check-ins, sleep, limitation notes) is not shared with the AI provider. */
  wellnessShared?: boolean;
  challenge: { name: string; day: number; completedDays: number; totalDays: number } | null;
  /**
   * Prayer-journal entries the user explicitly chose to share with the coach ("Share with AI Coach",
   * off by default). Journals are otherwise never part of the context.
   */
  sharedJournal?: SharedJournalEntry[];
  /** Long-term coaching memory (Pro): only loaded while the athlete has memory switched on. */
  memory?: { enabled: boolean; wellnessConsent: boolean; items: CoachMemory[] };
}

const round = (n: number, d = 0) => {
  const f = 10 ** d;
  return Math.round(n * f) / f;
};

export function fmtWeight(kg: number, units: UnitSystem, decimals = 1): string {
  return `${displayWeight(kg, units, decimals)} ${weightUnit(units)}`;
}

/** Best working set by estimated 1RM (falls back to heaviest, then most reps / longest). */
export function topSet(sets: SnapshotSet[]): (SnapshotSet & { e1rmKg: number | null }) | null {
  let best: (SnapshotSet & { e1rmKg: number | null }) | null = null;
  for (const s of sets) {
    const e1rm = s.weightKg && s.reps ? estimateOneRepMax(s.weightKg, s.reps) : null;
    const score = e1rm ?? (s.weightKg ?? 0) * 1000 + (s.reps ?? 0) + (s.seconds ?? 0) / 1000;
    const bestScore = best ? (best.e1rmKg ?? (best.weightKg ?? 0) * 1000 + (best.reps ?? 0) + (best.seconds ?? 0) / 1000) : -1;
    if (score > bestScore) best = { ...s, e1rmKg: e1rm };
  }
  return best;
}

export function describeSet(s: SnapshotSet, units: UnitSystem): string {
  if (s.seconds && !s.reps) return `${s.seconds}s${s.weightKg ? ` @ ${fmtWeight(s.weightKg, units)}` : ""}`;
  const load = s.weightKg ? fmtWeight(s.weightKg, units) : "BW";
  return `${load}×${s.reps ?? 0}${s.rpe ? ` @${s.rpe}` : ""}`;
}

export interface LiftTrend {
  slug: string;
  name: string;
  sessions: number;
  firstDate: string;
  lastDate: string;
  firstE1rmKg: number;
  lastE1rmKg: number;
  bestE1rmKg: number;
  changePct: number;
  /** Sessions since the best e1RM was set (0 = the latest session was the best). */
  sessionsSinceBest: number;
}

/** The sets that count: all of them, less any whose id is among the sets a verdict left out. */
export function soundSets<S extends { id?: string | null }>(sets: S[], doubted: ReadonlySet<string> | null | undefined): S[] {
  return doubted?.size ? sets.filter((x) => !(x.id && doubted.has(x.id))) : sets;
}

/**
 * e1RM trend per exercise across the given workouts (needs 2+ sessions with an e1RM).
 *
 * `doubted` holds the database ids of sets that are probably typing mistakes (`doubtedSetIds` of the verdicts worked
 * out from each lift's own history). They are left out of the trend; whoever shows it names them, so they are never
 * silently dropped. The workouts given here are not judged by themselves.
 */
export function liftTrends(workouts: SnapshotWorkout[], doubted?: ReadonlySet<string> | null): LiftTrend[] {
  const series = new Map<string, { name: string; points: { date: string; e1rm: number }[] }>();
  for (const w of [...workouts].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const e of w.exercises) {
      if (e.skipped) continue;
      const top = topSet(soundSets(e.sets, doubted));
      if (!top?.e1rmKg) continue;
      const s = series.get(e.slug) ?? { name: e.name, points: [] };
      s.points.push({ date: w.date, e1rm: top.e1rmKg });
      series.set(e.slug, s);
    }
  }
  const out: LiftTrend[] = [];
  for (const [slug, { name, points }] of series) {
    if (points.length < 2) continue;
    const first = points[0]!;
    const last = points[points.length - 1]!;
    let bestIdx = 0;
    points.forEach((p, i) => {
      if (p.e1rm > points[bestIdx]!.e1rm) bestIdx = i;
    });
    out.push({
      slug,
      name,
      sessions: points.length,
      firstDate: first.date,
      lastDate: last.date,
      firstE1rmKg: first.e1rm,
      lastE1rmKg: last.e1rm,
      bestE1rmKg: points[bestIdx]!.e1rm,
      changePct: round(((last.e1rm - first.e1rm) / first.e1rm) * 100, 1),
      sessionsSinceBest: points.length - 1 - bestIdx,
    });
  }
  return out.sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name));
}

interface BestE1rm {
  name: string;
  slug: string;
  e1rmKg: number;
  achievedOn: string;
  /** How many doubted sessions of the lift this best is given without (0 when no stored record was set aside). */
  leftOut: number;
}

/** Room for the two decimals a stored record keeps, when it is compared with an estimate worked out afresh. */
const RECORD_EPS_KG = 0.005;

/**
 * The "Best e1RMs" entries: the stored records, except that a record made by a doubted set is never given as a best.
 * A lift with doubted sessions gets one entry, its best estimated 1-rep max with those sets left out (from the lift's
 * own history, the figure analyze_lift_progress reports), or no entry when nothing else has an estimate (`dropped`).
 * Every set above the best of a lift's sound sessions is a doubted one, so a stored record above that figure was made
 * by one.
 */
function bestE1rms(s: Pick<AthleteSnapshot, "prs" | "liftChecks">): { entries: BestE1rm[]; dropped: Set<string> } {
  const out: BestE1rm[] = [];
  const replaced = new Set<string>();
  const dropped = new Set<string>();
  for (const r of s.prs) {
    const usualBestKg = s.liftChecks?.doubted.find((d) => d.slug === r.slug)?.usualBestKg;
    if (usualBestKg == null) {
      out.push({ ...r, leftOut: 0 });
      continue;
    }
    if (replaced.has(r.slug)) continue;
    replaced.add(r.slug);
    const mine = s.prs.filter((x) => x.slug === r.slug);
    const stored = mine.filter((x) => x.e1rmKg <= usualBestKg + RECORD_EPS_KG).sort((a, b) => b.e1rmKg - a.e1rmKg)[0];
    const known = s.liftChecks?.lifts[r.slug];
    const fromHistory = known?.read && known.bestE1rmKg != null && known.bestDate ? { e1rmKg: known.bestE1rmKg, achievedOn: known.bestDate } : null;
    const best = fromHistory && (!stored || fromHistory.e1rmKg >= stored.e1rmKg - RECORD_EPS_KG) ? fromHistory : stored;
    // Only when a stored record was in fact set aside does the entry say so, with how many doubted sessions the lift has.
    const setAside = mine.some((x) => x.e1rmKg > usualBestKg + RECORD_EPS_KG);
    const leftOut = setAside ? (s.liftChecks?.doubted.filter((d) => d.slug === r.slug).length ?? 0) : 0;
    if (best) out.push({ name: r.name, slug: r.slug, e1rmKg: best.e1rmKg, achievedOn: best.achievedOn, leftOut });
    else if (setAside) dropped.add(r.slug);
  }
  // The stored records arrive highest first; a lift whose entry was worked out afresh is put back in that order.
  return { entries: replaced.size ? out.sort((a, b) => b.e1rmKg - a.e1rmKg) : out, dropped };
}

/**
 * The doubted sessions to name to the coach: those among the workouts shown, and every doubted session of a lift
 * whose best e1RM is given without them (the record they hold is not listed, so the coach must know why).
 */
function mistakesToName(s: Pick<AthleteSnapshot, "workouts" | "prs" | "liftChecks">, bests: { entries: BestE1rm[]; dropped: Set<string> }): { name: string; entry: DoubtedSession }[] {
  const all = s.liftChecks?.doubted ?? [];
  if (!all.length) return [];
  const names = new Map<string, string>();
  const shown = new Set<string>();
  for (const wo of s.workouts) {
    for (const e of wo.exercises) {
      if (!names.has(e.slug)) names.set(e.slug, e.name);
      for (const x of e.sets) if (x.id) shown.add(x.id);
    }
  }
  for (const r of s.prs) if (!names.has(r.slug)) names.set(r.slug, r.name);
  const recordHeld = new Set([...bests.entries.filter((b) => b.leftOut).map((b) => b.slug), ...bests.dropped]);
  return all
    .filter((d) => d.setIds.some((id) => shown.has(id)) || recordHeld.has(d.slug))
    .map((entry) => ({ name: names.get(entry.slug) ?? entry.slug, entry }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.entry.date.localeCompare(b.entry.date));
}

/** Weekly bodyweight change from the oldest to the newest entry in the last ~4 weeks (kg/week). */
export function bodyweightTrend(all: { date: string; kg: number }[], today: string): { latestKg: number; latestDate: string; changeKg: number; perWeekKg: number; days: number } | null {
  // A weigh-in that can't sit beside the ones around it (a mistyped figure, a unit mix-up) is not part of the trend.
  const weights = checkWeighIns(all).kept;
  if (!weights.length) return null;
  const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  const latest = sorted[sorted.length - 1]!;
  const windowStart = addDays(today, -28);
  const recent = sorted.filter((w) => w.date >= windowStart);
  const first = recent.length >= 2 ? recent[0]! : sorted.length >= 2 ? sorted[0]! : null;
  if (!first || first.date === latest.date) return { latestKg: latest.kg, latestDate: latest.date, changeKg: 0, perWeekKg: 0, days: 0 };
  const days = Math.max(1, Math.round((Date.parse(latest.date) - Date.parse(first.date)) / 86_400_000));
  const changeKg = latest.kg - first.kg;
  return { latestKg: latest.kg, latestDate: latest.date, changeKg: round(changeKg, 2), perWeekKg: round((changeKg / days) * 7, 2), days };
}

/** Sessions in the last 28 days vs. the planned days per week. */
export function adherence(sessionDates: string[], today: string, daysPerWeek: number | null) {
  const since = addDays(today, -27);
  const last28 = new Set(sessionDates.filter((d) => d >= since && d <= today)).size;
  const planned = daysPerWeek ? daysPerWeek * 4 : null;
  return {
    last28,
    planned,
    pct: planned ? Math.min(100, Math.round((last28 / planned) * 100)) : null,
    dayStreak: dailyStreak(sessionDates, today),
    weekStreak: weeklyStreak(sessionDates, today, 1),
    lastSession: [...sessionDates].sort().at(-1) ?? null,
  };
}

function describeProgramExercise(e: SnapshotProgramExercise): string {
  // Reps and intensity are free text in a member's own program: neutralized like names.
  const dose = e.reps ? `${e.sets}×${inertText(e.reps, 20)}` : e.seconds ? `${e.sets}×${e.seconds}s` : `${e.sets} sets`;
  const effort = e.rpe ? ` @RPE ${e.rpe}` : e.intensity ? ` (${inertText(e.intensity, 60)})` : "";
  return `${inertText(e.name, 80)} [${e.slug}] ${dose}${effort}`;
}

const label = (v: string | null | undefined) => (v ? v.replace(/_/g, " ") : "not set");

/** Longest onboarding answer value the coach sees, in characters (the app's own values are far shorter). */
const ANSWER_MAX = 40;
/** Most values an onboarding list answer (equipment, liked program types) contributes besides the app's own values. */
const ANSWER_LIST_MAX = 20;
/** Most supplements listed (the app's catalog has fewer, and a stack holds each at most once). */
const SUPPLEMENTS_MAX = 30;

/**
 * One onboarding answer (goal, experience, daily activity, diet). The app saves one of its own values, but the value is
 * neutralized and cut like member text all the same, so anything else in the database reads as data. The app's own
 * values read exactly as before.
 */
const answer = (v: string | null | undefined) => inertText(label(v), ANSWER_MAX) || "not set";

/**
 * A list answer from onboarding (equipment, liked program types), each value neutralized and cut like member text.
 * Values from the app's own list (`known`) are all kept, in the member's order: the app's "Full gym" preset alone has
 * more than `ANSWER_LIST_MAX` of them. Any other value (one written straight to the database, or from an older
 * version) fills the remaining places up to `ANSWER_LIST_MAX`. Repeats and empty values are left out.
 */
function answerList(values: readonly unknown[] | null | undefined, known: readonly string[]): string[] {
  const knownSet = new Set(known);
  const list = (values ?? []).filter((v): v is string => typeof v === "string" && v.trim() !== "");
  let room = Math.max(0, ANSWER_LIST_MAX - new Set(list.filter((v) => knownSet.has(v))).size);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of list) {
    const isKnown = knownSet.has(v);
    if (!isKnown && room === 0) continue;
    const text = inertText(label(v), ANSWER_MAX);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
    if (!isKnown) room -= 1;
  }
  return out;
}

/**
 * Build the compact context block. `maxWorkouts` keeps the token budget predictable (~1–2k tokens for
 * an active user).
 */
export function formatAthleteContext(s: AthleteSnapshot, opts: { maxWorkouts?: number } = {}): string {
  const u = s.units;
  const w = (kg: number) => fmtWeight(kg, u);
  const lines: string[] = [];
  lines.push(`Today: ${s.today}. Units: ${u === "imperial" ? "lb/in" : "kg/cm"}.`);

  // Profile & goal. A missing answer is said to be missing, never left out or filled with a default, so the coach can
  // tell "not on file" from "not mentioned" and ask instead of assuming.
  const known: string[] = [];
  const missing: string[] = [];
  if (s.age) known.push(`age ${s.age}`);
  else missing.push("age");
  if (s.sex === "male" || s.sex === "female") known.push(s.sex);
  else missing.push("sex");
  if (s.heightCm) known.push(u === "imperial" ? `${Math.floor(s.heightCm / 2.54 / 12)}'${Math.round((s.heightCm / 2.54) % 12)}"` : `${s.heightCm} cm`);
  else missing.push("height");
  // The same weigh-in the trend and the calculator work from: never one the bodyweight lines below call doubtful.
  const usable = bodyweightToUse(s.weights);
  const newestRaw = s.weights.reduce<string | null>((d, x) => (d == null || x.date > d ? x.date : d), null);
  if (usable) known.push(`bodyweight ${w(usable.kg)}${usable.date !== newestRaw ? ` (weighed ${usable.date}; a later weigh-in is in doubt, see below)` : ""}`);
  else if (s.weights.length) known.push("bodyweight unclear (two weigh-ins disagree, see below)");
  const profileParts = [known.join(", "), missing.length ? `not on file: ${missing.join(", ")}` : "", s.weights.length ? "" : "no bodyweight logged in the last 90 days"];
  lines.push(`Profile: ${profileParts.filter(Boolean).join("; ")}.`);
  const goalBits = [answer(s.goal), `experience ${answer(s.experience)}`];
  if (s.goalWeightKg) goalBits.push(`goal weight ${w(s.goalWeightKg)}`);
  if (s.weeklyChangeKg != null) goalBits.push(`chosen pace ${s.weeklyChangeKg > 0 ? "+" : ""}${fmtWeight(s.weeklyChangeKg, u, 2)}/week`);
  if (s.activity) goalBits.push(`daily activity ${answer(s.activity)}`);
  lines.push(`Goal: ${goalBits.join(", ")}.`);
  if (s.daysPerWeek || s.sessionMinutes) lines.push(`Schedule: ${s.daysPerWeek ?? "?"} days/week, ~${s.sessionMinutes ?? "?"} min.`);
  const equipment = answerList(s.equipment, EQUIPMENT);
  const liked = answerList(s.preferredTypes, PROGRAM_TYPES);
  lines.push(
    `Equipment: ${equipment.length ? equipment.join(", ") : "not answered (ask; until they say, suggest only bodyweight exercises)"}.${liked.length ? ` Likes: ${liked.join(", ")}.` : ""}`,
  );
  // Member-written text: one line, inside <member_text>, so it reads as their note and never as an instruction. With
  // wellness data shared and no note, that is said too, so the coach can tell "none noted" from "not shared": limitation
  // notes are wellness data, saved and sent only with that consent, and when it is off the wellness line below says they
  // aren't included (Phase 5, QC-3).
  if (s.limitations) lines.push(`Self-reported limitations (consented; don't diagnose; the athlete's own words): <member_text>${inertText(s.limitations, 600)}</member_text>`);
  else if (s.wellnessShared === true) lines.push("Self-reported limitations: none noted.");

  // Nutrition
  lines.push(`Diet type: ${s.dietType ? answer(s.dietType) : "not set (the app's budget assumes a balanced diet)"}.`);
  if (s.budget) {
    const range = s.budget.maintenanceRange;
    const basis = s.budget.basis === "midpoint" ? ` (sex not on file: the midpoint of the male and female estimates${range ? `, which puts it between ${range[0]} and ${range[1]} kcal` : ""})` : "";
    lines.push(
      `Calorie budget (app estimate): maintenance ${s.budget.maintenance} kcal${basis}, goal ${s.budget.calories} kcal${s.budget.floored ? " (raised to the safe floor)" : ""}, P${s.budget.protein_g}/C${s.budget.carbs_g}/F${s.budget.fat_g} g.`,
    );
  }
  if (s.targets) {
    lines.push(`Saved targets${s.targets.isEstimate ? " (estimate)" : " (set by user)"}: ${s.targets.calories} kcal, P${s.targets.protein_g}/C${s.targets.carbs_g}/F${s.targets.fat_g} g, water ${s.targets.water_ml} ml.`);
  }
  const t = s.todayIntake;
  lines.push(
    t.items
      ? `Today's food so far: ${t.calories} kcal, P${t.protein}/C${t.carbs}/F${t.fat} g (${t.items} items)${s.targets ? `, ${s.targets.calories - t.calories} kcal and ${Math.max(0, s.targets.protein_g - t.protein)} g protein left` : ""}.`
      : "Today's food: nothing logged yet.",
  );
  if (s.nutritionWeek.length) {
    // Today is still in progress and shown above; earlier days are averaged only with others like them, so a partly
    // logged day never reads as a day's intake (the analyze_nutrition rule).
    const earlier = s.nutritionWeek.filter((d) => d.date !== s.today);
    const full = earlier.filter((d) => d.mealsLogged >= FULL_DAY_MEALS);
    const partial = earlier.filter((d) => d.mealsLogged < FULL_DAY_MEALS);
    const avg = (ds: typeof earlier, k: "calories" | "protein") => Math.round(ds.reduce((a, d) => a + d[k], 0) / ds.length);
    const parts = [
      full.length ? `${full.length} fully logged, avg ${avg(full, "calories")} kcal, ${avg(full, "protein")} g protein` : "",
      partial.length ? `${partial.length} partly logged, at least ${avg(partial, "calories")} kcal on average (a lower bound: meals may be missing)` : "",
    ].filter(Boolean);
    const today = s.nutritionWeek.length > earlier.length ? " (including today, still in progress)" : "";
    lines.push(
      `Last 7 days food: ${s.nutritionWeek.length}/7 days logged${today}.${parts.length ? ` Earlier days: ${parts.join("; ")}.` : ""} Fully logged = entries in ${FULL_DAY_MEALS}+ of breakfast, lunch, dinner and snacks; days without entries are unknown, not zero.`,
    );
  }

  // Bodyweight
  const weighIns = checkWeighIns(s.weights);
  const bw = weighIns.conflict ? null : bodyweightTrend(s.weights, s.today);
  if (weighIns.conflict) {
    const c = weighIns.conflict;
    lines.push(
      `Bodyweight: the last two weigh-ins can't both be right (${w(c.earlier.kg)} on ${c.earlier.date}, ${w(c.later.kg)} on ${c.later.date}): one is probably mistyped. Ask which is correct before using either; give no per-kilogram figure or weight trend until then.`,
    );
  }
  if (weighIns.newestDoubted) {
    const nd = weighIns.newestDoubted;
    const rate = nd.days >= 7 ? `${nd.perWeekPct >= 0 ? "+" : ""}${nd.perWeekPct}% of bodyweight a week` : `over only ${nd.days} day${nd.days === 1 ? "" : "s"}`;
    lines.push(
      `Newest weigh-in in doubt: ${w(nd.weighIn.kg)} on ${nd.weighIn.date} against ${w(nd.lastKept.kg)} on ${nd.lastKept.date} (${nd.changeKg >= 0 ? "+" : ""}${w(nd.changeKg)}, ${nd.changePct >= 0 ? "+" : ""}${nd.changePct}%, ${rate}). If it is right, that change is too fast to be safe: ask the member which it is.`,
    );
  }
  if (weighIns.outliers.length) {
    lines.push(
      `Possible weigh-in mistakes, left out of the trend (ask the member to check them; they may be real): ${weighIns.outliers.map((o) => `${w(o.kg)} on ${o.date} against about ${w(o.usualKg)} around it`).join("; ")}.`,
    );
  }
  if (bw && bw.days > 0) {
    lines.push(`Bodyweight trend: ${w(bw.latestKg)} ${weighIns.newestDoubted ? `on ${bw.latestDate}` : "now"}, ${bw.changeKg >= 0 ? "+" : ""}${w(bw.changeKg)} over ${bw.days} days (${bw.perWeekKg >= 0 ? "+" : ""}${fmtWeight(bw.perWeekKg, u, 2)}/week).`);
  } else if (bw) {
    lines.push(`Bodyweight: ${w(bw.latestKg)} (one entry${weighIns.newestDoubted ? `, ${bw.latestDate}` : ""}).`);
  }

  // Program
  const p = s.program;
  if (p) {
    lines.push(
      `Active program: ${inertText(p.name, 80)} (${inertText(p.source, 20)}${p.editable ? ", user's own — swaps can be applied" : ", library program — can't be edited; swaps happen in the workout logger"}), week ${p.week}/${p.durationWeeks}${p.isDeload ? " (deload week)" : ""}${p.weekFocus ? `, focus: ${inertText(p.weekFocus, 80)}` : ""}. Next workout: day ${p.nextDay}.`,
    );
    for (const d of p.days) {
      const marker = d.dayNumber === p.nextDay ? " ← next" : "";
      lines.push(`- Day ${d.dayNumber} ${inertText(d.name, 80)}${d.focus ? ` (${inertText(d.focus, 80)})` : ""}${marker}: ${d.exercises.map(describeProgramExercise).join("; ") || "no exercises"}`);
    }
  } else {
    lines.push("Active program: none.");
  }

  // Adherence
  const a = adherence(s.sessionDates, s.today, s.daysPerWeek);
  lines.push(
    `Consistency: ${a.last28} sessions in the last 28 days${a.planned ? ` of ~${a.planned} planned (${a.pct}%)` : ""}; ${a.weekStreak}-week streak, ${a.dayStreak}-day streak; last session ${a.lastSession ?? "never"}.`,
  );

  // Workouts
  const max = opts.maxWorkouts ?? 10;
  const workouts = s.workouts.slice(0, max);
  // Sets that are probably typing mistakes, as judged from each lift's own history when the snapshot was loaded.
  const doubted = doubtedSetIds(s.liftChecks);
  const bests = bestE1rms(s);
  const mistakes = mistakesToName(s, bests);
  const mistakesLine = mistakes.length
    ? `Possible logging mistakes, left out of the top sets and trends here: ${mistakes
        .map((m) => {
          const d = m.entry;
          const more = d.moreSets ? ` and ${d.moreSets} more set${d.moreSets === 1 ? "" : "s"} that day` : "";
          return `${inertText(m.name, 80)} ${d.date} ${describeSet({ reps: d.reps, weightKg: d.weightKg, seconds: null, rpe: d.rpe }, u)}${more} [${w(d.levelKg)}, against a best of ${w(d.usualBestKg)} in their other sessions]`;
        })
        .join("; ")}. Each is far above the member's other sessions with that lift. Say which entry it is and ask them to check or correct it in that workout; don't treat it as a record or coach from it, and don't say it is certainly wrong.`
    : "";
  if (workouts.length) {
    lines.push(`Recent workouts (newest first, top set per exercise, e1RM in brackets):`);
    for (const wo of workouts) {
      const parts = wo.exercises.map((e) => {
        if (e.skipped) return `${inertText(e.name, 80)} skipped${e.skipReason ? ` (reason given: "${inertText(e.skipReason, 160)}")` : ""}`;
        // A set that is probably mistyped is not shown as the top set; it is listed under the workouts instead.
        const sound = soundSets(e.sets, doubted);
        const top = topSet(sound);
        if (!top) return `${inertText(e.name, 80)} ${sound.length < e.sets.length ? `${e.sets.length}s (see possible logging mistakes)` : "no sets"}`;
        return `${inertText(e.name, 80)} ${e.sets.length}s top ${describeSet(top, u)}${top.e1rmKg ? ` [${w(top.e1rmKg)}]` : ""}`;
      });
      lines.push(`- ${wo.date} ${inertText(wo.name, 80)}: ${parts.join("; ")}`);
    }
    if (mistakesLine) lines.push(mistakesLine);
    const trends = liftTrends(s.workouts, doubted).slice(0, 6);
    if (trends.length) {
      lines.push(
        `e1RM trends: ${trends
          .map((tr) => `${inertText(tr.name, 80)} ${w(tr.firstE1rmKg)}→${w(tr.lastE1rmKg)} (${tr.changePct >= 0 ? "+" : ""}${tr.changePct}% over ${tr.sessions} sessions${tr.sessionsSinceBest >= 2 ? `, no new best in ${tr.sessionsSinceBest} sessions` : ""})`)
          .join("; ")}.`,
      );
    }
  } else {
    lines.push("Workouts: none logged yet.");
    if (mistakesLine) lines.push(mistakesLine);
  }
  if (bests.entries.length) {
    lines.push(`Best e1RMs: ${bests.entries.map((r) => `${inertText(r.name, 80)} ${w(r.e1rmKg)} (${r.achievedOn}${r.leftOut ? `, not counting the possible logging mistake${r.leftOut === 1 ? "" : "s"} named above` : ""})`).join("; ")}.`);
  }

  // Other signals
  // Days left out because they aren't shared with the AI were logged: the coach is told they exist, and the average
  // says what it covers, so it never treats them as days without steps (Phase 5, QC-3).
  const stepsNotShared = s.stepDaysNotShared ?? 0;
  if (s.steps.length) {
    const avg = Math.round(s.steps.reduce((acc, d) => acc + d.steps, 0) / s.steps.length);
    const goal = s.stepGoal ? ` (goal ${s.stepGoal.toLocaleString("en-US")})` : "";
    lines.push(
      stepsNotShared
        ? `Steps: avg ${avg.toLocaleString("en-US")}/day over ${s.steps.length} day${s.steps.length === 1 ? "" : "s"} entered in the app${goal}; in the last 7 days ${stepDaysFromHealthPlatform(stepsNotShared)} and ${stepsNotShared === 1 ? "isn't" : "aren't"} in the average.`
        : `Steps: avg ${avg.toLocaleString("en-US")}/day over ${s.steps.length} logged days${goal}.`,
    );
  } else if (stepsNotShared) {
    lines.push(
      `Steps: in the last 7 days ${stepDaysFromHealthPlatform(stepsNotShared)}, and no other day was entered. Say you can't see their steps, not that none were logged, and don't estimate them; they can turn sharing on under You > Privacy & data.`,
    );
  }
  if (s.readiness) lines.push(`Latest readiness check-in: ${s.readiness.score}/100 on ${s.readiness.date}.`);
  if (s.wellnessShared === false) lines.push(WELLNESS_CONTEXT_OFF_LINE);
  lines.push(`Supplement stack: ${s.supplements.length ? s.supplements.slice(0, SUPPLEMENTS_MAX).map((x) => inertText(x, 64)).join(", ") : "none"}.`);
  // The challenge name is the app's own text today; it is neutralized like member text so it can never carry an instruction.
  if (s.challenge) lines.push(`Challenge: ${inertText(s.challenge.name, 80)}, day ${s.challenge.day}/${s.challenge.totalDays}, ${s.challenge.completedDays} days completed.`);
  const shared = (s.sharedJournal ?? []).filter((j) => j.excerpt);
  if (shared.length) {
    lines.push("Journal entries the athlete chose to share with you (private; refer to them gently and only when relevant):");
    const entries = shared.map((j) => {
      const head = [JOURNAL_KIND_LABELS[j.kind], inertText(j.title, 120), inertText(j.scriptureRef, 60), j.answeredOn ? `answered ${j.answeredOn}` : null].filter(Boolean).join(", ");
      return `- ${j.date} (${head}): ${inertText(j.excerpt, 600)}`;
    });
    lines.push(untrustedBlock("journal_excerpts", entries.join("\n")));
  }
  return lines.join("\n");
}

/** Starter questions for a member with no training history: safe first steps, nothing that assumes experience. */
export const BEGINNER_QUESTIONS = ["How do I start my first week?", "How much protein should I aim for?", "How do I warm up for today's workout?"] as const;

/** Whole weeks the athlete has been training: from their first logged session, or the weeks of the program behind them. */
export function weeksTrained(s: Pick<AthleteSnapshot, "sessionDates" | "workouts" | "program" | "today">): number {
  const dates = [...s.sessionDates, ...s.workouts.map((w) => w.date)].filter(Boolean).sort();
  const first = dates[0];
  const fromHistory = first ? Math.floor((Date.parse(`${s.today}T12:00:00Z`) - Date.parse(`${first}T12:00:00Z`)) / (7 * 86400000)) : 0;
  const fromProgram = s.program ? Math.max(0, s.program.week - 1) : 0;
  return Math.max(0, fromHistory, fromProgram);
}

/** A deload only makes sense after a month or more of training. */
const DELOAD_AFTER_WEEKS = 4;

/**
 * Starter questions tailored to the athlete's data (shown on an empty chat, and as examples when the coach can't be
 * used). A member with no history gets beginner-safe questions; "Plan my deload" waits for 4+ weeks of training.
 */
export function suggestedQuestions(s: Pick<AthleteSnapshot, "workouts" | "program" | "targets" | "goal" | "weights" | "today" | "sessionDates" | "liftChecks">): string[] {
  const next = s.program?.days.find((d) => d.dayNumber === s.program!.nextDay) ?? null;
  if (!s.workouts.length && !s.sessionDates.length) {
    const out: string[] = [BEGINNER_QUESTIONS[0], BEGINNER_QUESTIONS[1]];
    if (s.program) {
      out.push(next ? `How do I warm up for today's ${next.name} workout?` : BEGINNER_QUESTIONS[2]);
      out.push(next ? `What should I eat before today's ${next.name} workout?` : "What should I eat before my workout today?");
    } else {
      out.push("Which program fits my goal and schedule?");
      out.push("How do I warm up before a workout?");
    }
    return out;
  }
  const out: string[] = [];
  const trends = liftTrends(s.workouts, doubtedSetIds(s.liftChecks));
  const stalled = trends.find((t) => t.sessionsSinceBest >= 2 || t.changePct <= 0);
  if (stalled) out.push(`Why did my ${stalled.name.toLowerCase()} stall?`);
  else if (trends[0]) out.push(`How should I progress my ${trends[0].name.toLowerCase()} next week?`);
  if (s.program) {
    out.push(next ? `What should I eat before today's ${next.name} workout?` : "What should I eat before my workout today?");
    if (s.program.isDeload) out.push("How should I run this deload week?");
    else if (weeksTrained(s) >= DELOAD_AFTER_WEEKS) out.push("Plan my deload");
  } else {
    out.push("What should I eat before my workout today?");
    out.push("Which program fits my goal and schedule?");
  }
  if (s.targets) out.push("Am I eating enough protein for my goal?");
  if (s.goal === "lose_fat" && s.weights.length >= 2) out.push("Am I losing weight at a good pace?");
  else if (s.goal === "build_muscle") out.push("How much should I eat to gain muscle without much fat?");
  out.push("Suggest a swap for an exercise that bothers my shoulder");
  return [...new Set(out)].slice(0, 6);
}
