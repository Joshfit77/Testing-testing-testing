// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/server/actions/body-map", () => ({ setStrengthStandardsAction: vi.fn() }));

import { MuscleMap } from "@/components/progress/muscle-map";
import { allRegionStats, type MapSession } from "@/lib/domain/body-map";
import { addDays } from "@/lib/domain/dates";
import { estimateOneRepMax } from "@/lib/domain/strength";
import { rankAll } from "@/lib/domain/strength-ranks";
import type { UnitSystem } from "@/lib/domain/types";
import { formatWeight } from "@/lib/domain/units";

/**
 * The muscle map's estimated one-rep max is the figure the lift's own screen shows (Phase 5, after the live pilot).
 * The map used to round the estimate to a tenth of a kilogram before the screen converted it to pounds, so a pound
 * member saw 257.3 lb here and 257.2 lb on the bench press's own screen for the same set, 100 kg × 5.
 */

afterEach(cleanup);

const TODAY = "2026-12-07";
const bench = (kg: number, reps: number) => ({ slug: "bench-press", name: "Bench Press", primary: ["chest", "triceps"], secondary: ["shoulders"], category: "strength", sets: [{ weightKg: kg, reps, durationSeconds: null, completed: true, isWarmup: false }] });

/** The chest's detail on the muscle map for a member who benched the same set this week and six weeks ago. */
function chestDetail(kg: number, reps: number, units: UnitSystem) {
  const sessions: MapSession[] = [
    { id: "recent", date: addDays(TODAY, -3), exercises: [bench(kg, reps)] },
    { id: "before", date: addDays(TODAY, -40), exercises: [bench(kg, reps)] },
  ];
  const { regions, overall } = rankAll({ sessions, bodyweightKg: 80, table: "men", today: TODAY });
  render(
    <MuscleMap
      regions={regions}
      stats={allRegionStats({ sessions, records: [], today: TODAY })}
      overall={overall}
      table="men"
      bodyweight={{ kg: 80, date: TODAY }}
      staleBodyweightDate={null}
      units={units}
      rulesVersion="test"
      initialRegion="chest"
    />,
  );
  return within(screen.getByTestId("region-detail"));
}

describe("the muscle map's estimated one-rep max", () => {
  it("100 kg × 5 read in pounds is 257.2 lb, as on the lift's own screen", () => {
    const onTheLiftsScreen = formatWeight(estimateOneRepMax(100, 5), "imperial");
    expect(onTheLiftsScreen).toBe("257.2 lb");
    const detail = chestDetail(100, 5, "imperial");
    expect(detail.getByText(/^Best estimate each month/).textContent).toContain("Last 28 days 257.2 lb vs 257.2 lb the 28 days before.");
    // The chart's own numbers, read as a table: one point for each month, both 257.2 lb.
    const chart = within(detail.getByRole("figure", { name: "Bench Press: estimated 1-rep max" }));
    fireEvent.click(chart.getByRole("button", { name: "Show Bench Press: estimated 1-rep max as table" }));
    const cells = chart.getAllByRole("cell").map((c) => c.textContent);
    expect(cells.filter((c) => c?.endsWith(" lb"))).toEqual(["257.2 lb", "257.2 lb"]);
    expect(detail.queryByText(/257\.3/)).toBeNull();
  });

  it("is unchanged for a member who reads kilograms", () => {
    const detail = chestDetail(100, 5, "metric");
    expect(detail.getByText(/^Best estimate each month/).textContent).toContain("Last 28 days 116.7 kg vs 116.7 kg the 28 days before.");
  });
});
