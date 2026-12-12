import { isoDateInTz } from "@/lib/domain/dates";

/** "Dec 10, 2026": the member's local date of an instant (in their profile time zone), the same wherever the server runs. */
export function formatPrDate(instant: string, tz: string): string {
  const day = isoDateInTz(new Date(instant), tz);
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
