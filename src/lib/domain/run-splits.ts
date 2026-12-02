/** A stored split, as the GPS recorder writes it: cumulative distance and moving time at the split, plus its own time. */
export interface StoredSplit {
  index: number;
  unit: "mi" | "km";
  distance_m: number;
  moving_s: number;
  split_s?: number;
}

export interface SplitRow {
  key: number;
  /** "Mile 1", or the real length of a short final split: "0.11 mi". */
  label: string;
  /** This split's own moving time in seconds. */
  seconds: number;
  /** True when the split is shorter than a whole mile or kilometre (the last stretch of a run). */
  partial: boolean;
  /** The split's unit, and its pace in seconds per that unit (a short last split is scaled up to a whole unit); null without a length or a time. */
  unit: "mi" | "km";
  paceSeconds: number | null;
  /** The fastest whole split, when there are at least two to compare. A short last split is never the best. */
  best: boolean;
}

const UNIT_M = { mi: 1609.344, km: 1000 } as const;

/**
 * The rows of a run's split table. Whole splits are numbered; a final split shorter than a whole unit is labelled by
 * its own length, so a 3.11-mile run reads 1, 2, 3, 0.11 mi instead of claiming a fourth mile. Each row has its pace,
 * and the fastest whole split is marked (the earliest wins a tie).
 */
export function splitRows(splits: StoredSplit[]): SplitRow[] {
  const sorted = [...splits].sort((a, b) => a.index - b.index);
  const rows = sorted.map((sp, i): SplitRow => {
    const size = UNIT_M[sp.unit] ?? 1000;
    const prevDistance = sorted[i - 1]?.distance_m ?? 0;
    const prevMoving = sorted[i - 1]?.moving_s ?? 0;
    const length = sp.distance_m - prevDistance;
    const partial = length > 0 && length < size * 0.98;
    const seconds = Math.max(0, Math.round(sp.split_s ?? sp.moving_s - prevMoving));
    const unitWord = sp.unit === "mi" ? "Mile" : "Km";
    return {
      key: sp.index,
      label: partial ? `${(length / size).toFixed(2)} ${sp.unit}` : `${unitWord} ${sp.index}`,
      seconds,
      partial,
      unit: sp.unit,
      // A whole split's pace is its own time; a short one is its time over its real length.
      paceSeconds: seconds > 0 && length > 0 ? (partial ? seconds / (length / size) : seconds) : null,
      best: false,
    };
  });
  const whole = rows.filter((r) => !r.partial && r.seconds > 0);
  if (whole.length >= 2) {
    const fastest = whole.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    fastest.best = true;
  }
  return rows;
}
