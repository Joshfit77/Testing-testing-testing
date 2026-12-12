import { formatDuration, SLEEP_SOURCE_LABELS, type NightSummary } from "@/lib/domain/sleep";

/** "Fri, Dec 11" for a night's date (the morning it ended), read as that date wherever the code runs. */
function nightDate(nightOf: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${nightOf}T00:00:00Z`));
}

/**
 * Home's one-line sleep summary. "Last night" only for the night that ended this morning; an older night is dated,
 * as the Sleep page does, so the night before last is never shown as last night.
 */
export function homeSleepLine(night: Pick<NightSummary, "nightOf" | "asleepMinutes" | "asleepEstimated" | "sources">, today: string): string {
  const amount = `${formatDuration(night.asleepMinutes)}${night.asleepEstimated ? " in bed" : " asleep"}`;
  const sources = night.sources.map((s) => SLEEP_SOURCE_LABELS[s]).join(", ");
  return night.nightOf === today ? `Last night ${amount} · ${sources}` : `${nightDate(night.nightOf)} · ${amount} · ${sources}`;
}
