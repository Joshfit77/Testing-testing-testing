/**
 * Deterministic lift-progress analysis for the AI coach (analyze_lift_progress).
 *
 * Every number and every finding comes from the member's own logged sets through fixed rules here; the model only
 * explains them. Nothing is extrapolated: a metric that lacks data is null, and thin data returns only
 * `insufficient_data`. Pure (no I/O) so it can be unit-tested with fixtures.
 */
import { addDays, daysBetween } from "@/lib/domain/dates";
import { nightsFromHealthPlatform } from "@/lib/domain/health-ai-sharing";
import { doubtedSessions, judgeLift, loggingErrorEntry } from "@/lib/domain/lift-checks";
import { estimateOneRepMax } from "@/lib/domain/strength";
import type { UnitSystem } from "@/lib/domain/types";
import { displayWeight, round, weightUnit } from "@/lib/domain/units";

/** A completed, non-warm-up set. */
export interface AnalysisSet {
  /** The set's database id, when it came from the log. */
  id?: string;
  reps: number | null;
  weightKg: number | null;
  rpe: number | null;
  seconds?: number | null;
}

/** One session in which the lift was performed (not skipped). */
export interface AnalysisSession {
  date: string;
  sets: AnalysisSet[];
}

export interface SleepNightInput {
  date: string;
  asleepMinutes: number;
  /** Recorded by a wearable / health platform (nothing entered by hand). */
  recorded: boolean;
  /** "Asleep" is time in bed (no fell-asleep or awake detail). */
  estimated: boolean;
}

export interface CheckinInput {
  date: string;
  readiness: number;
  energy: number;
  soreness: number;
  stress: number;
  sleepQuality: number;
}

export interface ProgramAttendanceInput {
  name: string;
  daysPerWeek: number;
  startedOn: string | null;
  /** Dates of completed sessions logged against this program. */
  completedDates: string[];
}

export interface Finding {
  id: string;
  evidence: string;
}

// --------------------------------------------------------------------------- shared helpers

/** A working set counts as hard unless its logged RPE is below 6 (sets without RPE count). */
export const HARD_SET_MIN_RPE = 6;
export const isHardSet = (s: AnalysisSet) => ((s.reps ?? 0) > 0 || (s.seconds ?? 0) > 0) && (s.rpe == null || s.rpe >= HARD_SET_MIN_RPE);

export const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const r1 = (n: number | null): number | null => (n == null ? null : Math.round(n * 10) / 10);
/**
 * Percentage change to one decimal. The same arithmetic as the coach's context (liftTrends) and the training review,
 * so two figures give one percentage wherever it is shown. Pass the figures themselves (kilograms as estimated), not
 * the rounded ones shown beside it: from 44 and 46.75 kg the change is 6.3%, from "44" and "46.8" it reads 6.4%.
 */
export const pctChange = (from: number, to: number): number | null => (from > 0 ? round(((to - from) / from) * 100, 1) : null);

/** First day of a window of `weeks` rolling 7-day weeks that ends today (inclusive). */
export const windowStart = (today: string, weeks: number) => addDays(today, -(weeks * 7 - 1));
export const inRange = (date: string, from: string, to: string) => date >= from && date <= to;

/** Best Epley e1RM of the session (loaded sets of 1–12 reps), in kg. */
export function sessionE1rm(sets: AnalysisSet[]): number | null {
  let best: number | null = null;
  for (const s of sets) {
    if (!s.weightKg || !s.reps) continue;
    const e = estimateOneRepMax(s.weightKg, s.reps);
    if (e != null && (best == null || e > best)) best = e;
  }
  return best;
}

const heaviest = (sets: AnalysisSet[]) => sets.reduce<number | null>((m, s) => (s.weightKg && (s.reps ?? 0) > 0 && (m == null || s.weightKg > m) ? s.weightKg : m), null);

export function summarizeSleepNights(nights: SleepNightInput[] | null, from: string, to: string) {
  if (nights == null) return null;
  const inWin = nights.filter((n) => inRange(n.date, from, to));
  if (!inWin.length) return { nights: 0, avg_asleep_hours: null, recorded_nights: 0, self_reported_nights: 0, in_bed_only_nights: 0 };
  return {
    nights: inWin.length,
    avg_asleep_hours: r1(mean(inWin.map((n) => n.asleepMinutes))! / 60),
    recorded_nights: inWin.filter((n) => n.recorded).length,
    self_reported_nights: inWin.filter((n) => !n.recorded).length,
    in_bed_only_nights: inWin.filter((n) => n.estimated).length,
  };
}

export function summarizeCheckins(checkins: CheckinInput[], from: string, to: string) {
  const c = checkins.filter((x) => inRange(x.date, from, to));
  if (!c.length) return null;
  const avg = (f: (x: CheckinInput) => number) => r1(mean(c.map(f)));
  return {
    count: c.length,
    readiness_avg: avg((x) => x.readiness),
    energy_avg: avg((x) => x.energy),
    soreness_avg: avg((x) => x.soreness),
    stress_avg: avg((x) => x.stress),
    sleep_quality_avg: avg((x) => x.sleepQuality),
    scale: "readiness 0–100 (higher = better); energy, soreness, stress, sleep quality 1–5 (soreness/stress: higher = more)",
  };
}

// --------------------------------------------------------------------------- analyze_lift_progress

export interface LiftAnalysisInput {
  exercise: { slug: string; name: string };
  today: string;
  weeks: number;
  units: UnitSystem;
  /** Every logged session with this lift (any order, any date): records need the full history. */
  sessions: AnalysisSession[];
  /**
   * True when the logged load is only what was added to the member's own bodyweight (weighted dips, pull-ups): no
   * set of such a lift is called a possible logging mistake (record-checks). The loader says which lifts those are.
   */
  addedLoad?: boolean;
  program: ProgramAttendanceInput | null;
  /** null = sleep not available (wellness data not allowed). */
  sleep: SleepNightInput[] | null;
  /** Nights in the window a health platform or wearable supplied, left out because sharing them with the AI isn't allowed. */
  sleepNightsNotShared?: number;
  checkins: CheckinInput[];
}

export const MIN_SESSIONS = 4;
export const PLATEAU_MIN_SESSIONS = 6;
export const PLATEAU_DAYS = 28;
export const VOLUME_CHANGE_PCT = 25;
export const CONSISTENCY_MIN_PCT = 70;
export const SHORT_SLEEP_MINUTES = 7 * 60;
export const SHORT_SLEEP_MIN_NIGHTS = 5;
export const RPE_RISE = 0.5;
/** The longer view: the best e1RM in each block of this many weeks, back from today, for at most this many blocks. */
export const LONG_TERM_BLOCK_WEEKS = 13;
export const LONG_TERM_MAX_BLOCKS = 8;
/** A block is compared with another only when it has at least this many sessions with an e1RM: one session is not a level. */
export const LONG_TERM_MIN_BLOCK_SESSIONS = 2;

export function analyzeLiftProgress(input: LiftAnalysisInput) {
  const { today, weeks, units, exercise } = input;
  const unit = weightUnit(units);
  const w = (kg: number) => displayWeight(kg, units);
  const fmt = (kg: number) => `${w(kg)} ${unit}`;
  const start = windowStart(today, weeks);
  const name = exercise.name;

  // A set far above every other session with the lift is more likely mistyped than lifted (record-checks). It is
  // left out of the loads, estimates and records and named in the findings: one slipped digit would otherwise be the
  // "best" that every later session falls short of. The set was still done, so it keeps counting as a set and for effort.
  // This is the lift's own history, judged by the function every other place gets its verdict from (lift-checks).
  const dated = input.sessions.filter((s) => s.date <= today);
  const suspects = judgeLift(input.sessions, { today, addedLoad: input.addedLoad });
  const doubted = new Set<AnalysisSet>(suspects.map((x) => x.set));
  const all = dated
    .map((s) => {
      const sound = doubted.size ? s.sets.filter((x) => !doubted.has(x)) : s.sets;
      return { ...s, sound, e1rm: sessionE1rm(sound), heaviest: heaviest(sound) };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  // One entry per doubted session, naming its best set: "2026-11-20: 225 kg × 5 (3 sets)".
  const doubts = doubtedSessions(exercise.slug, suspects);
  const inWin = all.filter((s) => s.date >= start);
  const firstEver = all[0]?.date ?? null;

  // Records over the whole history: a session sets a record when it beats every earlier session.
  let bestE = 0;
  let prevBestE: number | null = null;
  let bestEIdx = -1;
  let bestW = 0;
  let bestWIdx = -1;
  for (let i = 0; i < all.length; i++) {
    const s = all[i]!;
    if (s.e1rm != null && s.e1rm > bestE + 1e-9) {
      prevBestE = bestEIdx >= 0 ? bestE : null;
      bestE = s.e1rm;
      bestEIdx = i;
    }
    if (s.heaviest != null && s.heaviest > bestW + 1e-9) {
      bestW = s.heaviest;
      bestWIdx = i;
    }
  }
  const e1rmPr = bestEIdx >= 0 ? { date: all[bestEIdx]!.date, sessionsSince: all.length - 1 - bestEIdx, daysSince: daysBetween(all[bestEIdx]!.date, today) } : null;
  const weightPr = bestWIdx >= 0 ? { date: all[bestWIdx]!.date, sessionsSince: all.length - 1 - bestWIdx, daysSince: daysBetween(all[bestWIdx]!.date, today) } : null;

  // Weekly series over the weeks the lift has been trained (from the week of the first-ever session).
  const firstWeek = firstEver && firstEver > start ? Math.floor(daysBetween(start, firstEver) / 7) : 0;
  const weeksCovered = firstEver ? weeks - firstWeek : 0;
  const weekly = [];
  // Each week's best as estimated (kilograms), beside the rounded figure shown: changes are worked out from these.
  const weeklyBestKg: (number | null)[] = [];
  for (let k = firstWeek; firstEver && k < weeks; k++) {
    const ws = addDays(start, k * 7);
    const we = addDays(ws, 6);
    const ss = inWin.filter((s) => inRange(s.date, ws, we));
    const sets = ss.flatMap((s) => s.sets);
    const rpes = sets.map((x) => x.rpe).filter((x): x is number => x != null);
    const best = ss.reduce<number | null>((m, s) => (s.e1rm != null && (m == null || s.e1rm > m) ? s.e1rm : m), null);
    weekly.push({ week_start: ws, sessions: ss.length, hard_sets: sets.filter(isHardSet).length, best_e1rm: best == null ? null : w(best), avg_rpe: r1(mean(rpes)) });
    weeklyBestKg.push(best);
  }
  const gapWeeks = weekly.filter((x) => x.sessions === 0).map((x) => x.week_start);

  // Last 4 weeks vs the 4 before (rolling, ending today), from the full history.
  const recentFrom = addDays(today, -27);
  const priorFrom = addDays(today, -55);
  const priorTo = addDays(today, -28);
  const recent = all.filter((s) => inRange(s.date, recentFrom, today));
  const prior = all.filter((s) => inRange(s.date, priorFrom, priorTo));
  // Weeks of the prior block the lift had already been trained in (a lift started 5 weeks ago has 1 prior week).
  const priorWeeks = firstEver == null || firstEver > priorTo ? 0 : Math.min(4, Math.ceil((daysBetween(firstEver < priorFrom ? priorFrom : firstEver, priorTo) + 1) / 7));
  const maxE = (ss: typeof all) => ss.reduce<number | null>((m, s) => (s.e1rm != null && (m == null || s.e1rm > m) ? s.e1rm : m), null);
  const hard = (ss: typeof all) => ss.flatMap((s) => s.sets).filter(isHardSet).length;
  const rpeOf = (ss: typeof all) => ss.flatMap((s) => s.sets).map((x) => x.rpe).filter((x): x is number => x != null);

  const recentE = maxE(recent);
  const priorE = maxE(prior);

  // The longer view: "how has my squat gone this year?" needs more than the window asked for. It is the best e1RM in
  // each 13-week block for the last eight blocks (two years). Sessions older than that are summed up in `earlier`
  // rather than dropped: a lift that was at 210 kg three years ago and has been at 140 kg since must not read as
  // "no change".
  const blockDays = LONG_TERM_BLOCK_WEEKS * 7;
  const longBlocks: { from: string; to: string; sessions: number; withE1rm: number; bestKg: number | null }[] = [];
  for (let b = LONG_TERM_MAX_BLOCKS - 1; b >= 0 && firstEver; b--) {
    const to = addDays(today, -b * blockDays);
    const from = addDays(to, -(blockDays - 1));
    if (to < firstEver) continue;
    const ss = all.filter((s) => inRange(s.date, from, to));
    longBlocks.push({ from, to, sessions: ss.length, withE1rm: ss.filter((s) => s.e1rm != null).length, bestKg: maxE(ss) });
  }
  const blocks = longBlocks.map((b) => ({ from: b.from, to: b.to, sessions: b.sessions, best_e1rm: b.bestKg == null ? null : w(b.bestKg) }));
  const oldestBlockFrom = longBlocks[0]?.from ?? null;
  const beforeBlocks = oldestBlockFrom ? all.filter((s) => s.date < oldestBlockFrom) : [];
  const earlierBest = maxE(beforeBlocks);
  const earlier = beforeBlocks.length ? { from: beforeBlocks[0]!.date, to: addDays(oldestBlockFrom!, -1), sessions: beforeBlocks.length, best_e1rm: earlierBest == null ? null : w(earlierBest) } : null;
  // The change between the oldest and the newest block that have an e1RM, from the estimates themselves. It is given
  // only when each of the two has at least two sessions with one: a single session is not a level to measure from,
  // and the window figures are withheld on thin data for the same reason.
  const eBlocks = longBlocks.filter((b) => b.bestKg != null);
  const oldestE = eBlocks[0];
  const newestE = eBlocks.at(-1);
  const twoBlocks = oldestE != null && newestE != null && newestE !== oldestE;
  const comparable = twoBlocks && oldestE.withE1rm >= LONG_TERM_MIN_BLOCK_SESSIONS && newestE.withE1rm >= LONG_TERM_MIN_BLOCK_SESSIONS;
  const longTermChange = comparable ? pctChange(oldestE.bestKg!, newestE.bestKg!) : null;
  const longWeeks = LONG_TERM_MAX_BLOCKS * LONG_TERM_BLOCK_WEEKS;
  const longTermNote = [
    `Best e1RM in each ${LONG_TERM_BLOCK_WEEKS}-week block back from today, oldest first: at most ${LONG_TERM_MAX_BLOCKS} blocks, the last ${longWeeks} weeks (about ${Math.round(longWeeks / 52)} years).`,
    earlier
      ? `The ${earlier.sessions} session${earlier.sessions === 1 ? "" : "s"} before ${oldestBlockFrom} ${earlier.sessions === 1 ? "is" : "are"} not in the blocks; "earlier" sums them up.`
      : blocks.length
        ? "The blocks reach back to the first session."
        : null,
    comparable
      ? `change_pct compares the oldest and the newest block that have an e1RM${earlier ? ', and does not reach back into "earlier"' : ""}.`
      : twoBlocks
        ? `change_pct is not given: it would compare the oldest and the newest block with an e1RM, which hold ${oldestE.withE1rm} and ${newestE.withE1rm} sessions with one; each needs at least ${LONG_TERM_MIN_BLOCK_SESSIONS}.`
        : "change_pct needs two blocks with an e1RM.",
  ]
    .filter(Boolean)
    .join(" ");
  const recentSetsPerWeek = hard(recent) / 4;
  const priorSetsPerWeek = priorWeeks ? hard(prior) / priorWeeks : null;
  const setsChange = priorSetsPerWeek ? pctChange(priorSetsPerWeek, recentSetsPerWeek) : null;

  // Window-level e1RM: first vs last week with an e1RM.
  const eWeeks = weekly.map((x, i) => ({ week_start: x.week_start, best_e1rm: x.best_e1rm, bestKg: weeklyBestKg[i] ?? null })).filter((x) => x.bestKg != null);
  const firstEW = eWeeks[0];
  const lastEW = eWeeks.at(-1);
  const winRpes = rpeOf(inWin);

  // RPE at the same load and reps: last 4 weeks vs the 4 before.
  // "The same load" is the same to half a unit as the member reads it (half a pound for a pound member), and it is
  // named as it was last logged: 225 lb (102.06 kg), grouped to half a kilogram, was reported back as 224.9 lb.
  // "Last logged" is the latest set in the group, not the first one met: one entry at 100.2 kg at the start of the
  // recent weeks, followed by sets at 100 kg, used to name the whole group 100.2 kg.
  const sameLoadOf = (kg: number) => Math.round(displayWeight(kg, units, 2) * 2) / 2;
  const loadKey = (s: AnalysisSet) => (s.weightKg && s.reps && s.rpe != null ? `${sameLoadOf(s.weightKg)}|${s.reps}` : null);
  const groups = new Map<string, { kg: number; loggedOn: string; reps: number; recent: number[]; prior: number[] }>();
  for (const [bucket, ss] of [["recent", recent], ["prior", prior]] as const) {
    // Sessions are oldest first and a session's sets are in the order done, so the last set to arrive on the latest
    // date is the one most recently logged.
    for (const session of ss) {
      for (const s of session.sound) {
        const key = loadKey(s);
        if (!key) continue;
        const g = groups.get(key) ?? { kg: s.weightKg!, loggedOn: session.date, reps: s.reps!, recent: [], prior: [] };
        if (session.date >= g.loggedOn) {
          g.kg = s.weightKg!;
          g.loggedOn = session.date;
        }
        g[bucket].push(s.rpe!);
        groups.set(key, g);
      }
    }
  }
  const sameLoad = [...groups.values()]
    .filter((g) => g.recent.length && g.prior.length)
    .sort((a, b) => Math.min(b.recent.length, b.prior.length) - Math.min(a.recent.length, a.prior.length) || b.recent.length + b.prior.length - (a.recent.length + a.prior.length) || b.kg - a.kg)[0];
  const sameLoadOut = sameLoad
    ? {
        load: w(sameLoad.kg),
        reps: sameLoad.reps,
        prior_4_weeks_avg_rpe: r1(mean(sameLoad.prior)),
        prior_sets: sameLoad.prior.length,
        last_4_weeks_avg_rpe: r1(mean(sameLoad.recent)),
        recent_sets: sameLoad.recent.length,
        change: r1(mean(sameLoad.recent)! - mean(sameLoad.prior)!),
      }
    : null;

  // Program attendance over the window (from when the program started, if later).
  let program = null as null | { name: string; days_per_week: number; from: string; planned_sessions: number; completed_sessions: number; pct: number };
  if (input.program) {
    const from = input.program.startedOn && input.program.startedOn > start ? input.program.startedOn : start;
    const days = daysBetween(from, today) + 1;
    if (days >= 7) {
      const planned = Math.round((input.program.daysPerWeek * days) / 7);
      const completed = input.program.completedDates.filter((d) => inRange(d, from, today)).length;
      if (planned > 0) program = { name: input.program.name, days_per_week: input.program.daysPerWeek, from, planned_sessions: planned, completed_sessions: completed, pct: Math.round((completed / planned) * 100) };
    }
  }

  const sleep = summarizeSleepNights(input.sleep, start, today);
  const checkins = summarizeCheckins(input.checkins, start, today);

  // ---- findings (fixed rules)
  const findings: Finding[] = [];
  for (const d of doubts) {
    const more = d.moreSets;
    findings.push({
      id: "possible_logging_error",
      evidence: `${d.date}: ${fmt(d.weightKg)} × ${d.reps} is logged${d.sets > 1 ? ` (${d.sets} sets)` : ""}, an estimated 1-rep max of ${fmt(d.levelKg)} against a best of ${fmt(d.usualBestKg)} in the other sessions${more ? `; ${more} more set${more === 1 ? "" : "s"} that day ${more === 1 ? "is" : "are"} above that best too` : ""}. ${more ? "They are" : "It is"} left out of every load, estimate and record here in case ${more ? "they were" : "it was"} mistyped.`,
    });
  }
  const thin = inWin.length < MIN_SESSIONS;
  if (thin) {
    findings.push({ id: "insufficient_data", evidence: `${inWin.length} session${inWin.length === 1 ? "" : "s"} with ${name} in the last ${weeks} weeks; at least ${MIN_SESSIONS} are needed before judging a trend.` });
  } else {
    if (e1rmPr && inWin.length >= PLATEAU_MIN_SESSIONS && e1rmPr.daysSince >= PLATEAU_DAYS && e1rmPr.sessionsSince >= 2) {
      findings.push({ id: "plateau", evidence: `Best e1RM ${fmt(bestE)} was set on ${e1rmPr.date} (${e1rmPr.daysSince} days ago); ${e1rmPr.sessionsSince} sessions since without beating it.` });
    }
    if (e1rmPr && e1rmPr.daysSince < PLATEAU_DAYS && prevBestE != null) {
      findings.push({ id: "progressing", evidence: `New best e1RM ${fmt(bestE)} on ${e1rmPr.date}, up from ${fmt(prevBestE)}.` });
    }
    if (weeksCovered >= 2 && inWin.length / weeksCovered < 1) {
      findings.push({ id: "low_frequency", evidence: `${inWin.length} sessions over ${weeksCovered} weeks (${r1(inWin.length / weeksCovered)} per week).` });
    }
    if (setsChange != null && Math.abs(setsChange) > VOLUME_CHANGE_PCT) {
      findings.push({
        id: setsChange < 0 ? "volume_dropped" : "volume_rose",
        evidence: `Hard sets per week: ${r1(priorSetsPerWeek)} in the 4 weeks before → ${r1(recentSetsPerWeek)} in the last 4 weeks (${setsChange > 0 ? "+" : ""}${setsChange}%).`,
      });
    }
    if (program && program.planned_sessions >= 3 && program.pct < CONSISTENCY_MIN_PCT) {
      findings.push({ id: "inconsistent", evidence: `${program.completed_sessions} of ${program.planned_sessions} planned ${program.name} sessions since ${program.from} (${program.pct}%).` });
    }
    if (sameLoadOut && sameLoadOut.prior_sets >= 2 && sameLoadOut.recent_sets >= 2 && (sameLoadOut.change ?? 0) >= RPE_RISE) {
      findings.push({
        id: "rpe_rising_at_same_load",
        evidence: `At ${sameLoadOut.load} ${unit} × ${sameLoadOut.reps}: average RPE ${sameLoadOut.prior_4_weeks_avg_rpe} (${sameLoadOut.prior_sets} sets, 4 weeks before) → ${sameLoadOut.last_4_weeks_avg_rpe} (${sameLoadOut.recent_sets} sets, last 4 weeks).`,
      });
    }
    if (gapWeeks.length >= 2) findings.push({ id: "gap_weeks", evidence: `${gapWeeks.length} of ${weeksCovered} weeks had no ${name} session (weeks starting ${gapWeeks.join(", ")}).` });
    if (sleep && sleep.nights >= SHORT_SLEEP_MIN_NIGHTS && sleep.avg_asleep_hours != null && sleep.avg_asleep_hours * 60 < SHORT_SLEEP_MINUTES) {
      findings.push({ id: "short_sleep", evidence: `Average ${sleep.avg_asleep_hours} h asleep over ${sleep.nights} logged nights in this window${sleep.in_bed_only_nights ? ` (${sleep.in_bed_only_nights} are time in bed only)` : ""}.` });
    }
  }

  // ---- most useful missing data, most useful first
  const missing: string[] = [];
  if (thin) missing.push(`fewer than ${MIN_SESSIONS} ${name} sessions in the last ${weeks} weeks`);
  if (inWin.length && !inWin.some((s) => s.e1rm != null)) missing.push("no sets with a load and 1–12 reps, so no e1RM");
  if (inWin.length && !winRpes.length) missing.push(`no RPE logged for ${name}`);
  // Nights left out because they aren't shared with the AI were logged: never "no sleep logged" (Phase 5, QC-3).
  const notShared = input.sleepNightsNotShared ?? 0;
  if (input.sleep == null) missing.push("no sleep data (sleep logging isn't switched on)");
  else if (!sleep?.nights) missing.push(notShared ? `no sleep the coach can see in this window: ${nightsFromHealthPlatform(notShared)}, and no other night was logged` : "no sleep logged in this window");
  else if (notShared) missing.push(`in this window ${nightsFromHealthPlatform(notShared)}, so the sleep figures cover only nights entered in the app`);
  if (!checkins) missing.push("no recovery check-ins in this window");
  if (!input.program) missing.push("no active program, so attendance against a plan can't be checked");

  return {
    exercise: name,
    slug: exercise.slug,
    unit,
    window: { weeks, start, end: today, weeks_with_this_lift: weeksCovered },
    sessions_in_window: inWin.length,
    sessions_total: all.length,
    weekly,
    e1rm: thin
      ? null
      : {
          window_first: firstEW ? { week_start: firstEW.week_start, value: firstEW.best_e1rm } : null,
          window_last: lastEW && lastEW !== firstEW ? { week_start: lastEW.week_start, value: lastEW.best_e1rm } : null,
          window_change_pct: firstEW && lastEW && lastEW !== firstEW ? pctChange(firstEW.bestKg!, lastEW.bestKg!) : null,
          last_4_weeks_best: recentE == null ? null : w(recentE),
          last_4_weeks_sessions: recent.length,
          prior_4_weeks_best: priorE == null ? null : w(priorE),
          prior_4_weeks_sessions: prior.length,
          change_4w_pct: recentE != null && priorE != null ? pctChange(priorE, recentE) : null,
        },
    frequency: { sessions_per_week: weeksCovered ? r1(inWin.length / weeksCovered) : null, weeks: weeksCovered, sessions: inWin.length },
    hard_sets_per_week: {
      window_avg: weeksCovered ? r1(hard(inWin) / weeksCovered) : null,
      last_4_weeks_avg: thin ? null : r1(recentSetsPerWeek),
      prior_4_weeks_avg: thin ? null : r1(priorSetsPerWeek),
      prior_weeks_counted: priorWeeks,
      change_pct: thin ? null : setsChange,
      definition: `completed, non-warm-up sets; a set logged below RPE ${HARD_SET_MIN_RPE} is not counted`,
    },
    rpe: {
      window_avg: r1(mean(winRpes)),
      sets_with_rpe: winRpes.length,
      last_4_weeks_avg: thin ? null : r1(mean(rpeOf(recent))),
      last_4_weeks_sets: rpeOf(recent).length,
      prior_4_weeks_avg: thin ? null : r1(mean(rpeOf(prior))),
      prior_4_weeks_sets: rpeOf(prior).length,
      same_load: thin ? null : sameLoadOut,
    },
    records: {
      best_e1rm: bestEIdx >= 0 ? w(bestE) : null,
      best_e1rm_date: e1rmPr?.date ?? null,
      sessions_since_e1rm_pr: e1rmPr?.sessionsSince ?? null,
      days_since_e1rm_pr: e1rmPr?.daysSince ?? null,
      heaviest_set: bestWIdx >= 0 ? w(bestW) : null,
      heaviest_set_date: weightPr?.date ?? null,
      sessions_since_weight_pr: weightPr?.sessionsSince ?? null,
    },
    long_term: {
      first_session: firstEver,
      block_weeks: LONG_TERM_BLOCK_WEEKS,
      blocks,
      earlier,
      change_pct: longTermChange,
      note: longTermNote,
    },
    possible_logging_errors: doubts.map((d) => loggingErrorEntry(d, units)),
    gap_weeks: gapWeeks,
    program_consistency: program,
    recovery: { sleep, checkins },
    findings,
    missing,
    rules:
      "e1RM is Epley from the best loaded set of 1–12 reps. Findings come from fixed rules on these numbers; explain only what is listed and quote the evidence. Don't claim a trend that isn't listed, and don't extrapolate. If insufficient_data or missing items appear, ask for the single most useful missing piece. For questions about months or years, use long_term, not the window: the best e1RM by block for about the last 2 years, with older sessions summed up in long_term.earlier; quote its note for what change_pct compares. A possible_logging_error is a set far above the member's other sessions, left out of everything here: say which entry it is and ask them to check or correct it in that workout. Don't call it a record or measure a drop from it, and don't say it is certainly wrong: it may be real.",
  };
}

export type LiftAnalysis = ReturnType<typeof analyzeLiftProgress>;
