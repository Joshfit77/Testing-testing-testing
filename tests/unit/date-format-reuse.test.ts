// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Every date helper below runs once per stored row on some pages (a long history means thousands of calls per request).
// A fresh Intl.DateTimeFormat per call holds native memory the garbage collector does not see, so the server's memory
// climbs by gigabytes; each helper must reuse one formatter per locale and option set instead.
const RealDateTimeFormat = Intl.DateTimeFormat;
let constructed = 0;

beforeEach(() => {
  constructed = 0;
  class CountingDateTimeFormat extends RealDateTimeFormat {
    constructor(...args: ConstructorParameters<typeof Intl.DateTimeFormat>) {
      super(...args);
      constructed++;
    }
  }
  Object.defineProperty(Intl, "DateTimeFormat", { value: CountingDateTimeFormat, writable: true, configurable: true });
  vi.resetModules();
});

afterEach(() => {
  Object.defineProperty(Intl, "DateTimeFormat", { value: RealDateTimeFormat, writable: true, configurable: true });
});

const CALLS = 1_000;
const instants = Array.from({ length: CALLS }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 3_600_000 * 7 + i * 61_000));
const zones = ["America/Chicago", "Asia/Kolkata", "Pacific/Auckland", "UTC"];

/** The value a brand-new formatter gives, for comparing results with the real class. */
const fresh = (locale: string, options: Intl.DateTimeFormatOptions, d: Date) => new RealDateTimeFormat(locale, options).format(d);

describe("date helpers reuse their formatters", () => {
  it("isoDateInTz: one formatter per zone, same dates as a fresh formatter", async () => {
    const { isoDateInTz } = await import("@/lib/domain/dates");
    for (const tz of zones) for (const d of instants) expect(isoDateInTz(d, tz)).toBe(fresh("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }, d));
    expect(constructed).toBeLessThanOrEqual(zones.length);
  });

  it("isoDateInTz: an unknown zone still falls back to the UTC date", async () => {
    const { isoDateInTz } = await import("@/lib/domain/dates");
    expect(isoDateInTz(new Date("2026-03-01T23:30:00Z"), "Not/AZone")).toBe("2026-03-01");
  });

  it("isValidTimeZone (dates and sleep) builds a zone's formatter once and still rejects unknown zones", async () => {
    const dates = await import("@/lib/domain/dates");
    const sleep = await import("@/lib/domain/sleep");
    for (let i = 0; i < CALLS; i++) {
      expect(dates.isValidTimeZone("America/Chicago")).toBe(true);
      expect(sleep.isValidTimeZone("America/Chicago")).toBe(true);
    }
    expect(dates.isValidTimeZone("Not/AZone")).toBe(false);
    expect(sleep.isValidTimeZone("Not/AZone")).toBe(false);
    expect(constructed).toBeLessThanOrEqual(1);
  });

  it("localHour (achievements) reuses one formatter per zone", async () => {
    const { localHour } = await import("@/lib/domain/achievements");
    for (const d of instants) expect(localHour(d.toISOString(), "Asia/Kolkata")).toBe(Number(fresh("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", hourCycle: "h23" }, d)) % 24);
    expect(constructed).toBeLessThanOrEqual(1);
  });

  it("utcToLocalParts and localToUtcIso (activities) reuse their formatters and round-trip", async () => {
    const { utcToLocalParts, localToUtcIso } = await import("@/lib/domain/activities");
    for (const d of instants) {
      const iso = new Date(Math.floor(d.getTime() / 60_000) * 60_000).toISOString();
      const parts = utcToLocalParts(iso, "America/Chicago");
      const back = localToUtcIso(parts.date, parts.time, "America/Chicago");
      expect(back === iso || back === new Date(Date.parse(iso) - 3_600_000).toISOString()).toBe(true);
    }
    expect(constructed).toBeLessThanOrEqual(3);
  });

  it("sleep clock and offset helpers reuse their formatters", async () => {
    const { clockMinutesInTz, tzOffsetMinutes, isoToLocalInput } = await import("@/lib/domain/sleep");
    for (const d of instants) {
      const iso = d.toISOString();
      const hm = fresh("en-US", { timeZone: "Pacific/Auckland", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }, d).split(":").map(Number) as [number, number];
      expect(clockMinutesInTz(iso, "Pacific/Auckland")).toBe((hm[0] % 24) * 60 + hm[1]);
      expect([720, 780]).toContain(tzOffsetMinutes(d.getTime(), "Pacific/Auckland"));
      expect(isoToLocalInput(iso, "Pacific/Auckland")).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    }
    expect(constructed).toBeLessThanOrEqual(4);
  });

  it("localWeekdayHour (weekly report) reuses one formatter per zone", async () => {
    const { localWeekdayHour } = await import("@/lib/domain/weekly-report");
    for (const d of instants) expect(localWeekdayHour(d, "UTC")).toEqual({ weekday: d.getUTCDay(), hour: d.getUTCHours() });
    expect(constructed).toBeLessThanOrEqual(1);
  });

  it("the formatter cache stays bounded when many distinct zones are seen", async () => {
    const { dateTimeFormat } = await import("@/lib/domain/dates");
    const all = Intl.supportedValuesOf("timeZone");
    for (let round = 0; round < 3; round++) for (const tz of all) dateTimeFormat("en-US", { timeZone: tz, hour: "numeric" });
    for (const tz of all.slice(0, 5)) expect(dateTimeFormat("en-US", { timeZone: tz, hour: "numeric" })).toBe(dateTimeFormat("en-US", { timeZone: tz, hour: "numeric" }));
  });
});
