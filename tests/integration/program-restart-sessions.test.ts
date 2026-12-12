import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, grantPlan, stackAvailable, type TestUser } from "./helpers";

const available = await stackAvailable();

/**
 * Restarting a program reuses its user_programs row (one per member and program). The sessions logged in the earlier
 * run stay linked to that row, so the session counts shown for the program must only include the current run's.
 */
describe.skipIf(!available)("program session counts after a restart", async () => {
  const { createPrivateProgram, activateProgram } = await import("@/server/services/programs");
  const { completedProgramSessions, loggedProgramSessions } = await import("@/server/services/training");
  const { loadExercises, toCatalog } = await import("@/server/services/catalog");
  const { buildCustomProgram } = await import("@/lib/domain/custom-programs");

  let member: TestUser;

  beforeAll(async () => {
    member = await createTestUser("program-restart");
    await grantPlan(member, "plus");
  });
  afterAll(async () => {
    await deleteTestUser(member);
  });

  it("counts only the sessions logged since the program was last started", async () => {
    const catalog = toCatalog(await loadExercises(member.client));
    const seed = buildCustomProgram(
      {
        type: "bench",
        goal: "increase_1rm",
        experience: "intermediate",
        daysPerWeek: 3,
        sessionMinutes: 60,
        weeks: 8,
        units: "metric",
        age: 30,
        heightCm: 180,
        bodyweightKg: 85,
        maxesKg: { bench: 100 },
        equipment: ["barbell", "rack", "bench", "dumbbell", "cable", "pull_up_bar"],
      },
      catalog,
    );
    const programId = await createPrivateProgram(member.client, member.id, seed, "custom");
    const userProgramId = await activateProgram(member.client, member.id, programId);

    const { data: week } = await member.client.from("program_weeks").select("program_days(id, day_number)").eq("program_id", programId).eq("week_number", 1).single();
    const days = ((week!.program_days ?? []) as { id: string; day_number: number }[]).sort((a, b) => a.day_number - b.day_number);
    const logDay = async (dayId: string) => {
      const startedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const { error } = await member.client.from("workout_sessions").insert({
        user_id: member.id,
        client_id: randomUUID(),
        user_program_id: userProgramId,
        program_day_id: dayId,
        name: "Program day",
        status: "completed",
        started_at: startedAt,
        ended_at: new Date().toISOString(),
      });
      expect(error).toBeNull();
    };

    // First run: the week's three sessions.
    for (const d of days) await logDay(d.id);
    expect(await completedProgramSessions(member.client, member.id, userProgramId)).toBe(3);
    expect(await loggedProgramSessions(member.client, member.id, userProgramId)).toBe(3);

    // Restart from week 1: the same row, and nothing logged in the new run yet.
    await new Promise((r) => setTimeout(r, 20));
    const restartedId = await activateProgram(member.client, member.id, programId, { restart: true });
    expect(restartedId).toBe(userProgramId);
    expect(await completedProgramSessions(member.client, member.id, userProgramId)).toBe(0);
    expect(await loggedProgramSessions(member.client, member.id, userProgramId)).toBe(0);

    // One session in the new run.
    await logDay(days[0]!.id);
    expect(await completedProgramSessions(member.client, member.id, userProgramId)).toBe(1);
    expect(await loggedProgramSessions(member.client, member.id, userProgramId)).toBe(1);

    // Pausing and resuming (not a restart) keeps the run.
    const other = await createPrivateProgram(member.client, member.id, { ...seed, name: `${seed.name} B` }, "custom");
    await activateProgram(member.client, member.id, other);
    await activateProgram(member.client, member.id, programId);
    expect(await completedProgramSessions(member.client, member.id, userProgramId)).toBe(1);
  });
});
