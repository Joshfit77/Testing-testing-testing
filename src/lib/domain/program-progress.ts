/**
 * Where a member stands in a training program, from the program's position (the session due next). The position
 * moves when a session is finished or, on the member's request, skipped; so this is "how far through the program",
 * and the number of sessions actually logged is counted separately (workout history).
 */
export interface ProgramPosition {
  durationWeeks: number;
  daysPerWeek: number;
  /** 1-based week and day of the session due next. */
  currentWeek: number;
  currentDay: number;
}

export interface ProgramProgress {
  /** Sessions before the one due next. */
  sessionsBefore: number;
  sessionsTotal: number;
  /** Whole percent, 0 to 100. 100 only when the program is finished; never rounded up to 100 before that. */
  percent: number;
  /** Weeks still to do, counting the current one (0 when finished). */
  weeksLeft: number;
}

export function programProgress(p: ProgramPosition, finished = false): ProgramProgress {
  const weeks = Math.max(1, Math.floor(p.durationWeeks) || 1);
  const days = Math.max(1, Math.floor(p.daysPerWeek) || 1);
  const total = weeks * days;
  if (finished) return { sessionsBefore: total, sessionsTotal: total, percent: 100, weeksLeft: 0 };
  const week = Math.min(weeks, Math.max(1, Math.floor(p.currentWeek) || 1));
  const day = Math.min(days, Math.max(1, Math.floor(p.currentDay) || 1));
  const before = (week - 1) * days + (day - 1);
  return { sessionsBefore: before, sessionsTotal: total, percent: Math.min(99, Math.floor((before / total) * 100)), weeksLeft: weeks - week + 1 };
}
