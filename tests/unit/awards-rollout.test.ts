import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { evidencedStats } from "@/lib/domain/awards";
import { getAchievementData } from "@/server/services/achievements";

/*
 * Rollout order for Phase 2 (docs/phase-2/DATABASE.md): the app is released first and the database is migrated
 * straight after. For that short while the new code runs against a database without migration 105, where
 * discipline_checkins has no created_at column. Home and Badges must still open, with progress worked out as before.
 */

type Row = Record<string, unknown>;
interface Result {
  data: Row[] | null;
  error: { code: string; message: string } | null;
}

/** A stand-in for the database client: answers each table's query from `tables`, or with `fail` for a given selection. */
function fakeClient(tables: Record<string, Row[]>, fail?: (table: string, columns: string) => Result["error"]): { client: SupabaseClient; selections: string[] } {
  const selections: string[] = [];
  const client = {
    from(table: string) {
      let columns = "";
      const answer = (): Result => {
        const error = fail?.(table, columns) ?? null;
        const wanted = columns.split(",").map((c) => c.trim().replace(/\(.*$/, "").replace(/!inner$/, ""));
        return { data: error ? null : (tables[table] ?? []).map((row) => Object.fromEntries(Object.entries(row).filter(([k]) => wanted.includes(k)))), error };
      };
      // Every filter and ordering call returns the same builder; awaiting it gives the answer.
      const builder: Record<string, unknown> = new Proxy(
        {},
        {
          get(_target, name: string) {
            if (name === "then") return (resolve: (r: Result) => unknown) => Promise.resolve(answer()).then(resolve);
            if (name === "select")
              return (c: string) => {
                columns = c;
                selections.push(`${table}: ${c}`);
                return builder;
              };
            return () => builder;
          },
        },
      );
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient, selections };
}

const TABLES: Record<string, Row[]> = {
  workout_sessions: [{ id: "w1", started_at: "2026-11-30T07:00:00Z", total_volume_kg: 1000, created_at: "2026-11-30T08:00:00Z" }],
  discipline_checkins: [
    { goal_id: "g1", checked_on: "2026-11-29", created_at: "2026-11-29T09:00:00Z" },
    { goal_id: "g1", checked_on: "2026-11-30", created_at: "2026-11-30T09:00:00Z" },
  ],
  faith_journal_entries: [{ id: "j1", entry_date: "2026-11-28", created_at: "2026-11-28T20:00:00Z" }],
};

describe("the awards code against a database that has not been migrated yet", () => {
  it("with the column present, practice days carry their evidence", async () => {
    const { client } = fakeClient(TABLES);
    const { stats, evidence } = await getAchievementData(client, "u1", "UTC");
    expect(stats.faithDays.sort()).toEqual(["2026-11-28", "2026-11-29", "2026-11-30"]);
    expect(evidence.faithDays).toEqual({ "2026-11-28": "2026-11-28", "2026-11-29": "2026-11-29", "2026-11-30": "2026-11-30" });
  });

  it("without the column the screen still gets every day; only the evidence for practice days is missing", async () => {
    const missing = (table: string, columns: string) => (table === "discipline_checkins" && columns.includes("created_at") ? { code: "42703", message: "column discipline_checkins.created_at does not exist" } : null);
    const { client, selections } = fakeClient(TABLES, missing);
    const { stats, evidence } = await getAchievementData(client, "u1", "UTC");
    // Asked with the column, refused, asked again without it.
    expect(selections.filter((s) => s.startsWith("discipline_checkins"))).toEqual(["discipline_checkins: goal_id, checked_on, created_at", "discipline_checkins: goal_id, checked_on"]);
    // Progress is what it would have been.
    expect(stats.faithDays.sort()).toEqual(["2026-11-28", "2026-11-29", "2026-11-30"]);
    expect(stats.workouts).toHaveLength(1);
    // The journal day still has its evidence; the two practice days have none, so they cannot be made permanent yet.
    expect(evidence.faithDays).toEqual({ "2026-11-28": "2026-11-28" });
    expect(evidencedStats(stats, evidence).faithDays).toEqual(["2026-11-28"]);
  });

  it("any other failure is still a failure", async () => {
    const denied = (table: string) => (table === "discipline_checkins" ? { code: "42501", message: "permission denied" } : null);
    const { client } = fakeClient(TABLES, denied);
    await expect(getAchievementData(client, "u1", "UTC")).rejects.toMatchObject({ code: "42501" });
  });
});
