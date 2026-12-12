import { describe, expect, it } from "vitest";
import { createDraft, loggedSetLabels, restRemaining, workoutReducer, type DraftAction, type ExerciseRef, type WorkoutDraft } from "@/lib/domain/workout-draft";
import { repeatFromSession, type RepeatSource } from "@/lib/domain/workout-templates";

/** Workout logger findings from the 2026-12 Training audit (TRAINING-3, TRAINING-4, TRAINING-6). */
const T0 = "2026-12-01T09:00:00.000Z";
const at = (s: number) => new Date(Date.parse(T0) + s * 1000).toISOString();
const bench: ExerciseRef = { id: "ex-bench", slug: "barbell-bench-press", name: "Barbell Bench Press", isTimed: false };
const row: ExerciseRef = { id: "ex-row", slug: "barbell-row", name: "Barbell Row", isTimed: false };
const run = (d: WorkoutDraft, ...actions: DraftAction[]) => actions.reduce(workoutReducer, d);

/** Fill a set in and tick it. */
const done = (d: WorkoutDraft, exerciseKey: string, setId: string, now: string): WorkoutDraft =>
  run(d, { type: "updateSet", exerciseKey, setId, patch: { weightKg: 60, reps: 8 } }, { type: "toggleSetComplete", exerciseKey, setId, now });

describe("rest -30s / +30s while the workout is paused (TRAINING-3)", () => {
  function pausedWithRest(): WorkoutDraft {
    const d = createDraft({ name: "Push", now: T0, exercises: [{ exercise: bench, restSeconds: 90, target: { sets: 3, reps: "8" } }] });
    const e = d.exercises[0]!;
    // Rest until 100; paused at 40 with 60 s left.
    return run(done(d, e.id, e.sets[0]!.id, at(10)), { type: "pause", now: at(40) });
  }

  it("changes the paused countdown, which then carries on from the new value on resume", () => {
    const paused = pausedWithRest();
    expect(restRemaining(paused, at(40))).toBe(60);
    const longer = run(paused, { type: "adjustRest", deltaSeconds: 30, now: at(50) });
    expect(restRemaining(longer, at(50))).toBe(90);
    expect(restRemaining(longer, at(500))).toBe(90); // still frozen while paused
    expect(longer.rest.durationSeconds).toBe(120);
    const shorter = run(paused, { type: "adjustRest", deltaSeconds: -30, now: at(50) });
    expect(restRemaining(shorter, at(50))).toBe(30);
    const resumed = run(longer, { type: "resume", now: at(200) });
    expect(resumed.rest.endsAt).toBe(at(290));
    expect(restRemaining(resumed, at(200))).toBe(90);
  });

  it("ends the rest when shortened to nothing", () => {
    const ended = run(pausedWithRest(), { type: "adjustRest", deltaSeconds: -60, now: at(50) });
    expect(ended.rest).toEqual({ endsAt: null, durationSeconds: 0, pausedRemaining: null });
    expect(restRemaining(ended, at(50))).toBe(0);
  });

  it("still does nothing when no rest is running", () => {
    const d = createDraft({ name: "Push", now: T0, exercises: [{ exercise: bench, restSeconds: 90, target: { sets: 3, reps: "8" } }] });
    const paused = run(d, { type: "pause", now: at(5) });
    expect(run(paused, { type: "adjustRest", deltaSeconds: 30, now: at(6) })).toBe(paused);
  });
});

describe("superset rest after a round with a skipped set (TRAINING-4)", () => {
  function pair(): WorkoutDraft {
    return createDraft({
      name: "Pair",
      now: T0,
      exercises: [
        { exercise: bench, restSeconds: 90, target: { sets: 3, reps: "8" }, supersetGroup: 1 },
        { exercise: row, restSeconds: 90, target: { sets: 3, reps: "8" }, supersetGroup: 1 },
      ],
    });
  }

  it("rests once the round is finished, when one of its sets was skipped", () => {
    const d = pair();
    const [a, b] = d.exercises;
    let w = run(d, { type: "skipSet", exerciseKey: a!.id, setId: a!.sets[1]!.id });
    w = done(w, b!.id, b!.sets[1]!.id, at(100));
    expect(restRemaining(w, at(100))).toBe(90);
    expect(w.rest.endsAt).toBe(at(190));
  });

  it("still gives no rest in the middle of a round", () => {
    const d = pair();
    const [a] = d.exercises;
    const w = done(d, a!.id, a!.sets[0]!.id, at(10));
    expect(w.rest.endsAt).toBeNull();
  });
});

describe("starting set counts are not cut short (TRAINING-6)", () => {
  it("repeating a workout with 12 sets of one exercise starts with 12", () => {
    const source: RepeatSource = {
      name: "Volume day",
      exercises: [
        {
          position: 0,
          skipped: false,
          exercise: { id: bench.id, slug: bench.slug, name: bench.name, is_timed: false },
          sets: Array.from({ length: 12 }, (_, i) => ({ set_number: i + 1, reps: 5, duration_seconds: null, distance_m: null, is_warmup: false, is_drop: false, completed: true })),
        },
      ],
    };
    const again = repeatFromSession(source);
    expect(again.exercises[0]!.target.sets).toBe(12);
    const d = createDraft({ name: again.name, now: T0, exercises: again.exercises });
    expect(d.exercises[0]!.sets).toHaveLength(12);
  });

  it("caps at 20, the most a repeated workout or a template keeps", () => {
    const d = createDraft({ name: "Big", now: T0, exercises: [{ exercise: bench, target: { sets: 30, reps: "5" } }] });
    expect(d.exercises[0]!.sets).toHaveLength(20);
    expect(createDraft({ name: "Small", now: T0, exercises: [{ exercise: bench, target: { sets: 0, reps: "5" } }] }).exercises[0]!.sets).toHaveLength(1);
  });
});

describe("set labels in a saved workout (TRAINING-5)", () => {
  const w = { isWarmup: true, isDrop: false };
  const s = { isWarmup: false, isDrop: false };
  const drop = { isWarmup: false, isDrop: true };

  it("numbers working sets among themselves, after warm-ups", () => {
    expect(loggedSetLabels([w, w, s, s])).toEqual(["Warm-up", "Warm-up", "Set 1", "Set 2"]);
  });

  it("a drop set does not move the next working set's number", () => {
    expect(loggedSetLabels([s, drop, s, drop, drop, s])).toEqual(["Set 1", "Drop set", "Set 2", "Drop set", "Drop set", "Set 3"]);
    expect(loggedSetLabels([{ isWarmup: false }, { isWarmup: false, isDrop: null }])).toEqual(["Set 1", "Set 2"]);
  });
});
