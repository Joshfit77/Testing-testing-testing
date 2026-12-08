/**
 * Logged entries that are more likely a typing mistake than a lift or a weigh-in.
 *
 * A pound figure typed into a kilogram field, an extra digit or a slipped decimal point puts one entry far above
 * everything around it. Left alone it becomes the member's "best", every session after it is "no new best", and the
 * app recommends a reset for a stall that never happened; a mistyped weigh-in halves or doubles protein per kilogram.
 *
 * These checks only say an entry is doubtful. Nothing is changed or deleted: whoever shows the figures leaves the
 * entry out, says which one and why, and asks the member to check it. The limits are deliberately wide so that real
 * progress, a heavy single after weeks of higher reps, a light day beside a heavy day, an easy week and a return to
 * an old level after a layoff are not called mistakes. Pure (no I/O).
 *
 * What the checks cannot tell apart. Whoever words a notice must keep it open ("possible", "may be real"), because
 * some of these entries are real:
 *   - A level reached only once is doubted until it is reached again. That includes a real jump in the newest
 *     session (someone who started far too light and doubles the load) and a lone best from before a long break
 *     when the member came back at under two thirds of it. One more session within reach of that level clears it;
 *     nothing else does.
 *   - Two mistakes at the same level vouch for each other, such as two sessions in a row typed in pounds, and are
 *     not noticed. For weigh-ins they are reported as a disagreement when they are 30% apart from the rest.
 *   - Small slips (135 typed for 115), mistakes on light loads, and a lift with fewer than six sessions are not
 *     noticed.
 *   - In a doubted session every set above the member's other sessions is left out, so a small real best logged in
 *     the same session as a mistake is left out with it.
 *   - Where the logged load is only what was added to the member's own bodyweight (weighted dips, pull-ups), the
 *     plate alone says little about how strong a set was. The caller says which lifts those are (`addedLoad`) and
 *     they are not judged at all; without that, a true heavy single on such a lift is doubted until it is repeated.
 *   - A weigh-in 10% from the ones around it is doubted even when it is real (a very fast loss). The newest one is
 *     never just dropped: `newestDoubted` says what the change would be if it is right, and a second weigh-in near
 *     it settles it.
 */
import { daysBetween } from "./dates";
import { estimateOneRepMax } from "./strength";

/** Room for the last binary digit, so that "exactly one and a half times" counts as at least one and a half times. */
const EPS = 1e-9;
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

// --------------------------------------------------------------------------- lifts

/** A session stands apart when its best set is at least this many times the best of the sessions it is compared with. */
export const SPIKE_RATIO = 1.5;
/** …and at least this far above it (kg of estimated 1-rep max), so a jump between small dumbbells never counts. */
export const SPIKE_MIN_KG = 20;
/** Other sessions of the lift, not themselves doubted, needed to compare with before a session is judged. */
export const SPIKE_MIN_COMPARED = 5;

export interface CheckedSet {
  reps: number | null;
  weightKg: number | null;
}

/**
 * How strong a set says the member is: its estimated 1-rep max, with reps above 12 counted as 12 (the estimate stops
 * at 12 reps, so a longer set is given a floor, never an overestimate). Null without a load and reps.
 */
export function setLevel(s: CheckedSet): number | null {
  if (!s.weightKg || !s.reps || s.reps < 1) return null;
  return estimateOneRepMax(s.weightKg, Math.min(s.reps, 12));
}

/** The best set of a session, as `setLevel`. Null when no set has a load and reps. */
export function sessionLevel(sets: readonly CheckedSet[]): number | null {
  let best: number | null = null;
  for (const x of sets) {
    const level = setLevel(x);
    if (level != null && (best == null || level > best)) best = level;
  }
  return best;
}

/**
 * Is `levelKg` far enough above `otherBestKg` to stand apart from it: at least SPIKE_RATIO times it and at least
 * SPIKE_MIN_KG more. This is the only comparison `suspectLiftSets` makes, so a caller that wants to know beforehand
 * whether anything could be doubted can ask the same question.
 */
export function standsApart(levelKg: number, otherBestKg: number): boolean {
  return levelKg >= otherBestKg * SPIKE_RATIO - EPS && levelKg - otherBestKg >= SPIKE_MIN_KG - EPS;
}

export interface SuspectSet<S extends CheckedSet> {
  /** Index of the session in the list that was passed in. */
  session: number;
  date: string;
  set: S;
  /** What this set works out at (kg of estimated 1-rep max). */
  levelKg: number;
  /** The best of the lift's sessions that are not doubted (kg): what this set was found to be far above. */
  usualBestKg: number;
  /** True for the one set to name for its session: the session's best. The session's other doubted sets follow it. */
  sessionBest: boolean;
  /** How many sets of this session are left out, this one included ("225 kg × 5 and two more sets that day"). */
  setsLeftOut: number;
}

export interface SuspectLiftOptions {
  /**
   * True when the load logged for this lift is only what was added to the member's own bodyweight (weighted dips,
   * pull-ups, push-ups with a plate). Nothing is judged: +50 kg for one rep after weeks of +20 kg for ten is a normal
   * heavy single for someone who weighs 80 kg, and the plate alone cannot show that. The exercise catalogue has no
   * field of its own for this; the app already tells these lifts apart for its records ("most reps at bodyweight",
   * "heaviest added weight") with `measureFor(slug) === "bodyweight"` in exercise-milestones.ts, and that is what a
   * caller should pass. A mistyped plate on such a lift goes unnoticed.
   */
  addedLoad?: boolean;
}

/**
 * Sets of one exercise that stand far above every other session the member has logged with it.
 *
 * Every session of the lift counts, whatever its date and whether it came before or after. Sessions are taken from
 * the highest down. The highest is doubted when no other session comes near it: its best set is at least
 * SPIKE_RATIO times, and SPIKE_MIN_KG above, the best of all the others (`standsApart`). It is then set aside and
 * the next highest is judged against what remains, so two different mistakes are both found. The first session that
 * does not stand apart ends it: that session and everything below it are sound. A session is only judged while at
 * least SPIKE_MIN_COMPARED sessions remain to compare it with.
 *
 * So a level the member reaches twice is never doubted, however far apart the two sessions are: a heavy day beside a
 * weekly easy day, a lift trained every two months, a jump that the next session repeats. And a level reached once
 * is doubted wherever it sits in the log: the first session ever, the middle, or the newest.
 *
 * In a doubted session every set above the best of the sound sessions is returned, the session's best first (a whole
 * session typed in pounds has ramp-up sets above the member's real best too); its sets at or below that still count.
 * Sessions come back oldest first. The sets returned are the very objects passed in.
 */
export function suspectLiftSets<S extends CheckedSet>(sessions: readonly { date: string; sets: readonly S[] }[], opts: SuspectLiftOptions = {}): SuspectSet<S>[] {
  if (opts.addedLoad) return [];
  const ranked = sessions
    .map((s, index) => ({ index, date: s.date, level: sessionLevel(s.sets) }))
    .filter((s): s is { index: number; date: string; level: number } => s.level != null)
    .sort((a, b) => b.level - a.level || a.date.localeCompare(b.date) || a.index - b.index);
  // ranked[0 .. doubted) stand apart, each from everything below it.
  let doubted = 0;
  while (ranked.length - doubted - 1 >= SPIKE_MIN_COMPARED && standsApart(ranked[doubted]!.level, ranked[doubted + 1]!.level)) doubted++;
  if (!doubted) return [];
  const usualBest = ranked[doubted]!.level;
  const out: SuspectSet<S>[] = [];
  for (const cur of ranked.slice(0, doubted).sort((a, b) => a.date.localeCompare(b.date) || a.index - b.index)) {
    const above = sessions[cur.index]!.sets
      .map((set) => ({ set, level: setLevel(set) }))
      .filter((x): x is { set: S; level: number } => x.level != null && x.level > usualBest)
      .sort((a, b) => b.level - a.level);
    above.forEach((x, i) => out.push({ session: cur.index, date: cur.date, set: x.set, levelKg: x.level, usualBestKg: usualBest, sessionBest: i === 0, setsLeftOut: above.length }));
  }
  return out;
}

// --------------------------------------------------------------------------- weigh-ins

/** A weigh-in this far (percent) from the middle of the weigh-ins around it is doubted, unless one beside it agrees. */
export const WEIGH_IN_OUTLIER_PCT = 10;
/** "Around it": within this many days either side, and at least this many other weigh-ins. */
export const WEIGH_IN_NEAR_DAYS = 21;
export const WEIGH_IN_MIN_NEAR = 3;
/** Two weigh-ins within this much (percent of the heavier) of each other agree. */
export const WEIGH_IN_AGREE_PCT = 5;
/** Two weigh-ins next to each other that differ by this much can't both be right, looking back this many days. */
export const WEIGH_IN_PAIR_PCT = 30;
export const WEIGH_IN_PAIR_DAYS = 90;

export interface WeighIn {
  date: string;
  kg: number;
}

export interface WeighInCheck {
  /**
   * Weigh-ins that disagree with the ones around them and stand alone: left out of trends and per-kilogram figures,
   * and named to the member. Oldest first.
   */
  outliers: (WeighIn & { usualKg: number; diffPct: number })[];
  /** The rest, oldest first. Empty only when there are no usable weigh-ins at all. */
  kept: WeighIn[];
  /**
   * Two kept weigh-ins next to each other that differ by more than a body can change in the days between them, with
   * nothing to say which is wrong (two weigh-ins only, or a run of them in the wrong unit followed by a run in the
   * right one). The most recent such pair in the WEIGH_IN_PAIR_DAYS before the newest kept weigh-in. Everything is
   * kept; no bodyweight, per-kilogram figure or trend should be given while it stands. It stands until the member
   * corrects an entry or the pair is more than WEIGH_IN_PAIR_DAYS behind the newest weigh-in, however many weigh-ins
   * follow it: only the member knows which run was right. `earlier` and `later` are the objects in `kept`; `lastTwo`
   * is true when they are the newest two weigh-ins, false when later weigh-ins followed.
   */
  conflict: { earlier: WeighIn; later: WeighIn; diffPct: number; days: number; lastTwo: boolean } | null;
  /**
   * Set when the newest weigh-in is doubted and is dated after every kept one: it may be a mistake, or a change too
   * fast to be safe, and must not simply vanish. `lastKept` is the latest weigh-in to rely on (say its date, not
   * "now"). The change figures are what the doubted weigh-in would mean if it is right: `changeKg` and `changePct`
   * (of `lastKept`) over `days`, and the same as a weekly rate, `perWeekKg` and `perWeekPct` (percent of bodyweight a
   * week). Over fewer than seven days the weekly rate is a projection: quote the change and the days instead.
   */
  newestDoubted: { weighIn: WeighIn & { usualKg: number; diffPct: number }; lastKept: WeighIn; days: number; changeKg: number; changePct: number; perWeekKg: number; perWeekPct: number } | null;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};
const pct = (from: number, to: number) => Math.round((Math.abs(to - from) / from) * 1000) / 10;

/**
 * Weigh-ins that cannot sit beside the ones around them. Bodyweight moves a percent or two from day to day and a few
 * percent over three weeks; ten percent away from the middle of the surrounding weigh-ins is a mistyped figure, a
 * unit mix-up or someone else on a shared scale.
 *
 * A weigh-in is doubted when it is at least WEIGH_IN_OUTLIER_PCT from the middle of the others within
 * WEIGH_IN_NEAR_DAYS and it stands alone: neither the weigh-in just before it nor the one just after it (within
 * those days) is within WEIGH_IN_AGREE_PCT of it. A weight the member weighs in at twice running is therefore
 * never called a typing mistake: a real fast change is accepted at the second weigh-in, and a run of entries in the
 * wrong unit is reported as a disagreement with the run beside it (`conflict`) instead of every entry on both sides
 * being thrown out. One stray figure between ordinary ones, or a second person on the scale now and then, still
 * stands alone and is doubted. When no weigh-in is left standing, none is singled out and all are kept.
 */
/**
 * The weigh-in to work from (per-kilogram figures, calorie estimates, the Profile line): the latest one that is not
 * doubted, or null while two runs of weigh-ins disagree and only the member can say which is right.
 */
export function bodyweightToUse(weights: readonly WeighIn[]): WeighIn | null {
  const check = checkWeighIns(weights);
  return check.conflict ? null : (check.kept.at(-1) ?? null);
}

export function checkWeighIns(weights: readonly WeighIn[]): WeighInCheck {
  const sorted = [...weights].filter((w) => Number.isFinite(w.kg) && w.kg > 0).sort((a, b) => a.date.localeCompare(b.date));
  const agrees = (other: WeighIn | undefined, cur: WeighIn) =>
    other != null && Math.abs(daysBetween(cur.date, other.date)) <= WEIGH_IN_NEAR_DAYS && Math.abs(other.kg - cur.kg) <= (WEIGH_IN_AGREE_PCT / 100) * Math.max(other.kg, cur.kg) + EPS;
  let outliers: WeighInCheck["outliers"] = [];
  let kept: WeighIn[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i]!;
    const near = sorted.filter((w, j) => j !== i && Math.abs(daysBetween(cur.date, w.date)) <= WEIGH_IN_NEAR_DAYS).map((w) => w.kg);
    const usual = near.length >= WEIGH_IN_MIN_NEAR ? median(near) : null;
    const alone = !agrees(sorted[i - 1], cur) && !agrees(sorted[i + 1], cur);
    if (usual != null && alone && pct(usual, cur.kg) >= WEIGH_IN_OUTLIER_PCT) outliers.push({ ...cur, usualKg: usual, diffPct: pct(usual, cur.kg) });
    else kept.push(cur);
  }
  if (!kept.length) {
    // Every weigh-in disagrees with all the others: there is no usual weight to measure any of them against.
    kept = sorted;
    outliers = [];
  }

  let conflict: WeighInCheck["conflict"] = null;
  const newest = kept.at(-1);
  const recent = newest ? kept.filter((w) => daysBetween(w.date, newest.date) <= WEIGH_IN_PAIR_DAYS) : [];
  for (let i = recent.length - 1; i > 0 && !conflict; i--) {
    const earlier = recent[i - 1]!;
    const later = recent[i]!;
    const diffPct = pct(Math.min(earlier.kg, later.kg), Math.max(earlier.kg, later.kg));
    if (diffPct >= WEIGH_IN_PAIR_PCT) conflict = { earlier, later, diffPct, days: daysBetween(earlier.date, later.date), lastTwo: i === recent.length - 1 };
  }

  let newestDoubted: WeighInCheck["newestDoubted"] = null;
  const doubtedLast = outliers.at(-1);
  if (newest && doubtedLast && doubtedLast.date > newest.date) {
    const days = daysBetween(newest.date, doubtedLast.date);
    const changeKg = doubtedLast.kg - newest.kg;
    if (days >= 1)
      newestDoubted = {
        weighIn: doubtedLast,
        lastKept: newest,
        days,
        changeKg: r2(changeKg),
        changePct: r1((changeKg / newest.kg) * 100),
        perWeekKg: r2((changeKg / days) * 7),
        perWeekPct: r1((((changeKg / days) * 7) / newest.kg) * 100),
      };
  }
  return { outliers, kept, conflict, newestDoubted };
}
