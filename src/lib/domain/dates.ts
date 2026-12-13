/** Date helpers operating on ISO calendar dates (YYYY-MM-DD) in the user's time zone. */

const formatters = new Map<string, Intl.DateTimeFormat>();
const FORMATTER_LIMIT = 1_000;

/**
 * One shared Intl.DateTimeFormat per locale and option set. Building a formatter is slow and each one holds native
 * memory the garbage collector does not count, so helpers that run once per stored row must not build a new one per
 * call: on a long history that grew the server's memory by gigabytes. Throws, and keeps nothing, for an unknown zone.
 */
export function dateTimeFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    if (formatters.size >= FORMATTER_LIMIT) formatters.clear();
    formatters.set(key, formatter);
  }
  return formatter;
}

/** An IANA time zone name the runtime knows (what the device reports), e.g. "America/New_York". */
export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try {
    dateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function isoDateInTz(date: Date, timeZone = "UTC"): string {
  try {
    return dateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * True only for a real calendar date written YYYY-MM-DD. Use it on dates read from a URL: "2026-13-45" would make
 * addDays throw (RangeError), and "2026-02-30" would silently become March 2.
 */
export function isValidIsoDate(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const t = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === value;
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** Monday-based start of week for an ISO date. */
export function startOfWeek(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return addDays(isoDate, -dow);
}

export const RANGES = {
  "7d": { label: "7 days", days: 7 },
  "30d": { label: "30 days", days: 30 },
  "90d": { label: "90 days", days: 90 },
  "1y": { label: "1 year", days: 365 },
} as const;
export type RangeKey = keyof typeof RANGES;

export function parseRange(value: string | undefined | null): RangeKey {
  return value && value in RANGES ? (value as RangeKey) : "30d";
}

export function rangeStart(range: RangeKey, today: string): string {
  return addDays(today, -(RANGES[range].days - 1));
}

export function eachDay(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}
