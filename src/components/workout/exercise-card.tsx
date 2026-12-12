"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, Crosshair, History, Link2, Unlink, MessageSquare, Pause, Play, Plus, Repeat2, SkipForward, Trash2, Undo2, X } from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Button } from "@/components/ui/button";
import { confirmDialog } from "@/components/ui/confirm";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ExerciseDemoMini } from "@/components/train/exercise-demo";
import { displayWeight, formatDuration, toKg, weightUnit } from "@/lib/domain/units";
import type { UnitSystem } from "@/lib/domain/types";
import { setCanComplete, type DraftAction, type DraftExercise, type DraftSet } from "@/lib/domain/workout-draft";
import { distanceMode, distanceUnit, formatDistance, fromMetres, toMetres } from "@/lib/domain/exercise-tracking";

function parseNum(v: string): number | null {
  if (v.trim() === "") return null;
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function NumberCell({
  value,
  onCommit,
  label,
  inputMode = "decimal",
  placeholder,
  className,
}: {
  value: number | null;
  onCommit: (n: number | null) => void;
  label: string;
  inputMode?: "decimal" | "numeric";
  placeholder?: string;
  className?: string;
}) {
  const [text, setText] = useState(value == null ? "" : String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value == null ? "" : String(value));
  }, [value]);
  return (
    <input
      type="text"
      inputMode={inputMode}
      // The phone keyboard shows "Done", and Enter closes it: no hunting for a way out of the number pad.
      enterKeyHint="done"
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      onFocus={(e) => {
        focused.current = true;
        e.currentTarget.select();
      }}
      onBlur={() => {
        focused.current = false;
        onCommit(parseNum(text));
      }}
      onChange={(e) => {
        const next = e.target.value.replace(/[^0-9.,]/g, "");
        setText(next);
        const n = parseNum(next);
        if (n != null || next === "") onCommit(n);
      }}
      className={cn(
        "h-11 w-full min-w-0 rounded-lg border border-border bg-elevated px-2 text-center text-base font-semibold tabular-nums focus-visible:border-tone-text/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/40",
        className,
      )}
    />
  );
}

function Stopwatch({ onStop, label }: { onStop: (seconds: number) => void; label: string }) {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (startedAt == null) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [startedAt]);
  const elapsed = startedAt ? Math.floor((now - startedAt) / 1000) : 0;
  return startedAt ? (
    <button
      type="button"
      onClick={() => {
        onStop(elapsed);
        setStartedAt(null);
      }}
      className="flex h-11 w-full items-center justify-center gap-1 rounded-lg bg-tone/15 text-sm font-semibold tabular-nums text-tone-text"
      aria-label={`Stop timer for ${label} at ${elapsed} seconds`}
    >
      <Pause className="size-3.5" aria-hidden /> {formatDuration(elapsed)}
    </button>
  ) : (
    <button
      type="button"
      onClick={() => {
        setStartedAt(Date.now());
        setNow(Date.now());
      }}
      className="flex h-11 w-full items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-foreground"
      aria-label={`Start timer for ${label}`}
    >
      <Play className="size-4" aria-hidden />
    </button>
  );
}

/** Column layout of the set rows: distance work and reps use two equal inputs, plain timed sets a timer. */
function gridFor(exercise: DraftExercise): string {
  return exercise.isTimed && !exercise.usesDistance ? "grid-cols-[2rem_1fr_3.2rem_3.4rem_2.75rem]" : "grid-cols-[2rem_1fr_1fr_3.4rem_2.75rem]";
}

/**
 * What to do the first time, when there is no history to suggest a number from. No working weight is invented for a
 * beginner: they choose a light one (or an easier version) that leaves a few reps in reserve, and what they log
 * becomes the starting point the app progresses from.
 */
/** "4 × 6-8 · RPE 8": the program's prescription for this exercise, or null outside a program. */
export function exerciseTargetText(exercise: Pick<DraftExercise, "target">, units: UnitSystem): string | null {
  const t = exercise.target;
  return t
    ? [
        `${t.sets} × ${t.reps ?? (t.distanceM ? formatDistance(t.distanceM, units) : t.seconds ? formatDuration(t.seconds) : "")}`,
        t.intensity,
        t.rpe ? `RPE ${t.rpe}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;
}

export function firstTimeTip(exercise: Pick<DraftExercise, "isTimed" | "usesDistance">): string {
  if (exercise.usesDistance) return "First time: go at an easy, steady pace you could keep up. Log what you did.";
  if (exercise.isTimed) return "First time: an easy, steady effort. Stop early if your form slips, and log the time you did.";
  return "First time: start light. Use a weight, or an easier version, that leaves at least 3 reps in reserve. Your next session builds from what you log.";
}

function columnLabels(exercise: DraftExercise, units: UnitSystem): [string, string] {
  const mode = exercise.usesDistance ? distanceMode(exercise.slug) : null;
  if (mode === "loaded") return [weightUnit(units), distanceUnit(mode, units)];
  if (mode === "cardio") return ["Seconds", distanceUnit(mode, units)];
  if (exercise.isTimed) return ["Seconds", "Timer"];
  return [weightUnit(units), "Reps"];
}

function SetRow({
  exercise,
  set,
  index,
  units,
  dispatch,
  showComplete,
  isNext = false,
}: {
  exercise: DraftExercise;
  set: DraftSet;
  index: number;
  units: UnitSystem;
  dispatch: (a: DraftAction) => void;
  showComplete: boolean;
  isNext?: boolean;
}) {
  const label = `${exercise.name} set ${index + 1}`;
  const update = (patch: Partial<DraftSet>) => dispatch({ type: "updateSet", exerciseKey: exercise.id, setId: set.id, patch });
  const mode = exercise.usesDistance ? distanceMode(exercise.slug) : null;
  const dUnit = mode ? distanceUnit(mode, units) : null;
  const distanceCell = dUnit && (
    <NumberCell
      value={set.distanceM == null ? null : fromMetres(set.distanceM, dUnit)}
      onCommit={(n) => update({ distanceM: n == null ? null : toMetres(n, dUnit) })}
      label={`${label} distance in ${dUnit}`}
      placeholder={dUnit}
    />
  );
  return (
    <li
      className={cn(
        "grid items-center gap-2 rounded-xl px-1 py-1.5 transition-colors",
        gridFor(exercise),
        set.completed && "bg-success/10",
        set.skipped && !set.completed && "opacity-50",
        isNext && !set.completed && "ring-1 ring-gold-muted",
      )}
      data-skipped={set.skipped && !set.completed ? "" : undefined}
    >
      {set.isDrop ? (
        // A drop set stays a drop set (removing it is in the set menu); it is never turned into a warm-up.
        <span className="flex h-11 items-center justify-center text-sm font-bold text-tone-text" aria-label={`${label}: drop set`} title="Drop set: no rest after the set before it">
          D
        </span>
      ) : (
        <button
          type="button"
          onClick={() => update({ isWarmup: !set.isWarmup })}
          className={cn("h-11 rounded-lg text-sm font-bold", set.isWarmup ? "text-tone-text" : "text-muted-foreground")}
          aria-label={set.isWarmup ? `${label}: warm-up set. Mark as working set` : `${label}: working set. Mark as warm-up`}
          title="Tap to toggle warm-up"
        >
          {set.isWarmup ? "W" : index + 1}
        </button>
      )}
      {mode === "loaded" ? (
        <>
          <NumberCell
            value={set.weightKg == null ? null : displayWeight(set.weightKg, units)}
            onCommit={(n) => update({ weightKg: n == null ? null : toKg(n, units) })}
            label={`${label} weight in ${weightUnit(units)}`}
            placeholder={weightUnit(units)}
          />
          {distanceCell}
        </>
      ) : mode === "cardio" ? (
        <>
          <NumberCell value={set.durationSeconds} onCommit={(n) => update({ durationSeconds: n == null ? null : Math.round(n) })} label={`${label} seconds`} inputMode="numeric" placeholder="sec" />
          {distanceCell}
        </>
      ) : exercise.isTimed ? (
        <>
          <NumberCell value={set.durationSeconds} onCommit={(n) => update({ durationSeconds: n == null ? null : Math.round(n) })} label={`${label} seconds`} inputMode="numeric" placeholder="sec" />
          <Stopwatch label={label} onStop={(s) => update({ durationSeconds: s })} />
        </>
      ) : (
        <>
          <NumberCell
            value={set.weightKg == null ? null : displayWeight(set.weightKg, units)}
            onCommit={(n) => update({ weightKg: n == null ? null : toKg(n, units) })}
            label={`${label} weight in ${weightUnit(units)}`}
            placeholder={weightUnit(units)}
          />
          <NumberCell value={set.reps} onCommit={(n) => update({ reps: n == null ? null : Math.round(n) })} label={`${label} reps`} inputMode="numeric" placeholder="reps" />
        </>
      )}
      {/* How hard a set felt is answered after it, so RPE appears once the set is done (or already has one): a set
          still to do shows only what's needed to do it. */}
      {set.completed || set.rpe != null ? (
        <select
          aria-label={`${label} RPE`}
          value={set.rpe ?? ""}
          onChange={(e) => update({ rpe: e.target.value ? Number(e.target.value) : null })}
          className="h-11 w-full rounded-lg border border-border bg-elevated px-1 text-center text-sm text-foreground"
        >
          <option value="">RPE</option>
          {[5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10].map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      ) : (
        <span aria-hidden className="text-center text-sm text-muted-foreground/50" data-testid="rpe-later">
          –
        </span>
      )}
      {showComplete ? (
        <button
          type="button"
          onClick={() => dispatch({ type: "toggleSetComplete", exerciseKey: exercise.id, setId: set.id, now: new Date().toISOString() })}
          aria-pressed={set.completed}
          aria-disabled={!set.completed && !setCanComplete(exercise, set)}
          aria-label={
            set.completed
              ? `${label} completed. Mark incomplete`
              : `${set.skipped ? `${label} skipped. ` : ""}${
                  setCanComplete(exercise, set)
                    ? `Mark ${label} complete`
                    : `${label}: enter ${exercise.usesDistance ? "the distance" : exercise.isTimed ? "the seconds" : "reps"} to mark it complete`
                }`
          }
          title={!set.completed && !setCanComplete(exercise, set) ? `Enter ${exercise.usesDistance ? "the distance" : exercise.isTimed ? "the seconds" : "reps"} first` : undefined}
          className={cn(
            "flex size-11 items-center justify-center rounded-lg border transition-colors",
            set.completed ? "border-success bg-success text-white" : "border-border bg-elevated text-muted-foreground hover:border-tone/60",
            !set.completed && !setCanComplete(exercise, set) && "opacity-40",
          )}
        >
          <Check className="size-5" aria-hidden />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => dispatch({ type: "removeSet", exerciseKey: exercise.id, setId: set.id })}
          aria-label={`Remove ${label}`}
          className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive"
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
    </li>
  );
}

export function ExerciseCard({
  exercise,
  index,
  total,
  units,
  dispatch,
  onSubstitute,
  onSkip,
  showComplete = true,
  current = false,
  lastTime = null,
  coachTarget = null,
  firstTime = false,
  loaded = false,
  weightAsk = null,
  nextSetId = null,
  superset = null,
}: {
  exercise: DraftExercise;
  index: number;
  total: number;
  units: UnitSystem;
  dispatch: (a: DraftAction) => void;
  onSubstitute: () => void;
  onSkip: () => void;
  showComplete?: boolean;
  /** The exercise the athlete is on now: its demo loops inline. */
  current?: boolean;
  /** "Last time: 3×5 @ 225 lb". */
  lastTime?: string | null;
  /** "Your target: 102.5 kg × 5 reps" (accepted from the training review or the AI coach). */
  coachTarget?: string | null;
  /** Never logged before and no coach target: a starting tip instead of a number the app can't know yet. */
  firstTime?: boolean;
  /** The set to do next (highlighted). */
  nextSetId?: string | null;
  /** Superset placement: its letter, this exercise's place in it, and whether the next exercise can be joined. */
  superset?: { letter: string | null; position: number; size: number; canLinkNext: boolean } | null;
  /** A loaded exercise (T8): a set needs its weight, or "no added weight", before it's logged. */
  loaded?: boolean;
  /** The set the logger just refused to complete without a weight: ask for it there. */
  weightAsk?: string | null;
}) {
  const [notesOpen, setNotesOpen] = useState(Boolean(exercise.notes));
  const done = exercise.sets.filter((s) => s.completed).length;
  const targetText = exerciseTargetText(exercise, units);

  if (exercise.skipped) {
    return (
      <section className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-border bg-card/50 p-4" aria-label={`${exercise.name} (skipped)`}>
        <div>
          <p className="font-semibold text-muted-foreground line-through">{exercise.name}</p>
          <p className="text-xs text-muted-foreground">Skipped{exercise.skipReason ? ` · ${exercise.skipReason}` : ""}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => dispatch({ type: "unskipExercise", exerciseKey: exercise.id })}>
          <Undo2 aria-hidden /> Undo
        </Button>
      </section>
    );
  }

  const [col1, col2] = columnLabels(exercise, units);
  const inSuperset = Boolean(superset?.letter);
  return (
    <section
      className={cn("rounded-2xl border border-border bg-card p-4", inSuperset && "border-l-4 border-l-gold", current && "border-tone/60")}
      aria-labelledby={`ex-${exercise.id}`}
      data-superset={superset?.letter ?? undefined}
    >
      {inSuperset && (
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-tone-text">
          Superset {superset!.letter} · {superset!.position + 1} of {superset!.size}
          <span className="font-normal normal-case tracking-normal text-muted-foreground"> — alternate sets, rest after each round</span>
        </p>
      )}
      <header className="mb-3 flex items-start justify-between gap-2">
        <ExerciseDemoMini slug={exercise.slug} name={exercise.name} animate={current} className="h-[60px] w-20" />
        <div className="min-w-0 flex-1">
          <h3 id={`ex-${exercise.id}`} className="font-display text-lg font-semibold uppercase leading-tight [overflow-wrap:anywhere]">
            <Link href={`/train/exercises/${exercise.slug}?from=workout`} className="hover:text-tone-text">
              {exercise.name}
            </Link>
          </h3>
          {exercise.substitutedFromName && <p className="text-xs text-muted-foreground">Substituted for {exercise.substitutedFromName}</p>}
          <p className="text-xs text-muted-foreground">
            {targetText && <span className="text-tone-text">Target {targetText} · </span>}
            {done}/{exercise.sets.length} sets · rest {exercise.restSeconds}s{inSuperset && superset!.position < superset!.size - 1 ? " after the round" : ""}
          </p>
          {lastTime && (
            <p className="mt-0.5 flex items-center gap-1 text-xs text-foreground/85" data-testid="last-time">
              <History className="size-3.5 shrink-0 text-tone-text" aria-hidden /> {lastTime}
            </p>
          )}
          {coachTarget && (
            <p className="mt-0.5 flex items-center gap-1 text-xs text-tone-text" data-testid="coach-target">
              <Crosshair className="size-3.5 shrink-0 text-tone-text" aria-hidden /> {coachTarget}
            </p>
          )}
          {firstTime && !coachTarget && !lastTime && <p className="mt-0.5 text-xs text-foreground/85" data-testid="first-time-tip">{firstTimeTip(exercise)}</p>}
        </div>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`Options for ${exercise.name}`}>
              <ChevronDown aria-hidden />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" sideOffset={6} className="z-50 min-w-52 rounded-xl border border-border bg-elevated p-1 text-sm shadow-2xl">
              {[
                { label: "Substitute exercise", icon: Repeat2, onSelect: onSubstitute },
                { label: "Skip exercise", icon: SkipForward, onSelect: onSkip },
                { label: notesOpen ? "Hide notes" : "Add notes", icon: MessageSquare, onSelect: () => setNotesOpen((o) => !o) },
                ...(superset?.canLinkNext ? [{ label: inSuperset ? "Add next exercise to superset" : "Superset with next exercise", icon: Link2, onSelect: () => dispatch({ type: "linkSuperset", exerciseKey: exercise.id }) }] : []),
                ...(inSuperset ? [{ label: "Remove from superset", icon: Unlink, onSelect: () => dispatch({ type: "unlinkSuperset", exerciseKey: exercise.id }) }] : []),
                ...(index > 0 ? [{ label: "Move up", icon: ArrowUp, onSelect: () => dispatch({ type: "moveExercise", exerciseKey: exercise.id, direction: -1 }) }] : []),
                ...(index < total - 1 ? [{ label: "Move down", icon: ArrowDown, onSelect: () => dispatch({ type: "moveExercise", exerciseKey: exercise.id, direction: 1 }) }] : []),
                {
                  label: "Remove exercise",
                  icon: Trash2,
                  onSelect: async () => {
                    // Logged work is never thrown away on one tap.
                    if (done > 0) {
                      const ok = await confirmDialog({ title: `Remove ${exercise.name}?`, message: `The ${done} ${done === 1 ? "set" : "sets"} you logged for it will be deleted from this workout.`, confirmLabel: "Remove", destructive: true });
                      if (!ok) return;
                    }
                    dispatch({ type: "removeExercise", exerciseKey: exercise.id });
                  },
                  danger: true,
                },
              ].map((item) => (
                <DropdownMenu.Item
                  key={item.label}
                  onSelect={item.onSelect}
                  className={cn("flex h-10 cursor-pointer items-center gap-2 rounded-lg px-3 outline-none data-[highlighted]:bg-card", "danger" in item && item.danger && "text-destructive-foreground")}
                >
                  <item.icon className="size-4" aria-hidden /> {item.label}
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </header>

      {/* At large text sizes the five columns can be wider than the phone: they scroll here, not the whole page. */}
      <div className="overflow-x-auto">
      <div
        className={cn(
          "grid gap-2 px-1 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground",
          gridFor(exercise),
        )}
        aria-hidden
      >
        <span className="text-center">Set</span>
        <span className="text-center">{col1}</span>
        <span className="text-center">{col2}</span>
        <span className="text-center">RPE</span>
        <span className="text-center">{showComplete ? "Done" : ""}</span>
      </div>
      <ol className="space-y-1">
        {exercise.sets.map((s, i) => (
          <Fragment key={s.id}>
            <SetRow exercise={exercise} set={s} index={i} units={units} dispatch={dispatch} showComplete={showComplete} isNext={s.id === nextSetId} />
            {loaded && weightAsk === s.id && !s.completed && !exercise.noWeightConfirmed && (
              <li className="space-y-2 rounded-xl border border-tone/60 bg-tone/10 p-3 text-sm" role="alert" data-testid="weight-first-row">
                <p>
                  <span className="font-semibold">How much weight?</span> Enter it for this set, then tick it done. We never guess a weight for you.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="min-h-11"
                  onClick={() => {
                    dispatch({ type: "confirmNoWeight", exerciseKey: exercise.id });
                    dispatch({ type: "toggleSetComplete", exerciseKey: exercise.id, setId: s.id, now: new Date().toISOString() });
                  }}
                >
                  No added weight – log reps only
                </Button>
              </li>
            )}
          </Fragment>
        ))}
      </ol>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" className="h-auto min-h-9 flex-1 whitespace-normal" onClick={() => dispatch({ type: "addSet", exerciseKey: exercise.id })}>
          <Plus aria-hidden /> Add set
        </Button>
        {exercise.sets.length > 0 && showComplete && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-auto min-h-9 max-w-full whitespace-normal"
            onClick={async () => {
              const last = exercise.sets[exercise.sets.length - 1]!;
              if (last.completed) {
                const ok = await confirmDialog({ title: `Remove set ${exercise.sets.length}?`, message: "That set is marked done; removing it deletes what you logged.", confirmLabel: "Remove", destructive: true });
                if (!ok) return;
              }
              dispatch({ type: "removeSet", exerciseKey: exercise.id, setId: last.id });
            }}
            aria-label={`Remove last set of ${exercise.name}`}
          >
            <Trash2 aria-hidden /> Remove set
          </Button>
        )}
      </div>
      {notesOpen && (
        <Textarea
          className="mt-3 min-h-16"
          value={exercise.notes}
          onChange={(e) => dispatch({ type: "setExerciseNotes", exerciseKey: exercise.id, notes: e.target.value })}
          placeholder="Notes for this exercise (cues, how it felt, equipment settings)"
          aria-label={`Notes for ${exercise.name}`}
          maxLength={1000}
        />
      )}
    </section>
  );
}
