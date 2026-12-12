"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, BellRing, Check, ChevronDown, ChevronsDown, CopyPlus, Flag, Info, Minus, Pause, Play, Plus, Repeat2, SkipForward, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { displayWeight, formatDuration, toKg, weightUnit } from "@/lib/domain/units";
import { ExerciseDemo } from "@/components/train/exercise-demo";
import { ExerciseInfoDialog } from "@/components/train/exercise-info-dialog";
import type { UnitSystem } from "@/lib/domain/types";
import { canAddDropSet, lastDoneBefore, sameNumbers, setCanComplete, type CurrentSetInfo, type DraftAction, type DraftExercise, type DraftSet } from "@/lib/domain/workout-draft";
import { needsWeightFirst } from "@/lib/domain/load";

/**
 * After a completion, the Complete button moves on to the next set, so the per-set double-tap guard in the logger
 * can't see a shaky second tap: the card ignores a second completion this soon after the first.
 */
const CARD_DOUBLE_TAP_MS = 700;
/** One tap on − / + moves the weight by a plate pair's worth: 5 lb or 2.5 kg. */
const WEIGHT_STEP: Record<UnitSystem, number> = { imperial: 5, metric: 2.5 };
/** Skip set · Swap · Next exercise: three equal, quieter buttons (icon over label) that fit a 320px-wide phone. */
const SECONDARY_MOVE = "h-auto min-h-14 flex-col gap-1 whitespace-normal px-1 py-1.5 text-sm leading-tight";

/** "155 lb × 8", "8 reps", "45 s": a set's numbers in a few characters (empty when it has none yet). */
export function setNumbers(exercise: Pick<DraftExercise, "isTimed" | "usesDistance">, set: DraftSet, units: UnitSystem): string {
  if (exercise.usesDistance) return "";
  if (exercise.isTimed) return set.durationSeconds ? `${set.durationSeconds} s` : "";
  const w = set.weightKg != null && set.weightKg > 0 ? `${displayWeight(set.weightKg, units)} ${weightUnit(units)}` : null;
  if (w && set.reps) return `${w} × ${set.reps}`;
  if (set.reps) return `${set.reps} reps`;
  return w ?? "";
}

/** The "Then: …" line: what comes after this set, so the member knows what to set up during the rest. */
export function thenText(current: CurrentSetInfo, after: CurrentSetInfo | null, units: UnitSystem): string {
  if (!after) return "Last set, then finish.";
  const label = (i: CurrentSetInfo) => (i.warmup ? `warm-up ${i.warmupNumber} of ${i.warmupCount}` : i.drop ? `drop set ${i.dropNumber}` : `set ${i.workingNumber} of ${i.workingCount}`);
  const nums = after.set ? setNumbers(after.exercise, after.set, units) : "";
  if (after.exercise.id === current.exercise.id) return `Then: ${label(after)}${nums ? ` · ${nums}` : ""}`;
  return `Then: ${after.exercise.name}${after.set ? `, ${label(after)}` : ""}${nums ? ` · ${nums}` : ""}`;
}

/**
 * One tap on − / +: a value already on the step moves by one step; a value between steps (292.1 lb carried over
 * from a kg entry) snaps to the nearest step in that direction (292.1 → 295 or 290). Never below 0; − on an empty
 * field leaves it empty. Only the number being entered changes: sets already logged are untouched.
 */
export function stepValue(value: number | null, dir: 1 | -1, step: number): number | null {
  if (value == null) return dir < 0 ? null : step;
  const round = (n: number) => Math.round(n * 100) / 100;
  const steps = value / step;
  const onStep = Math.abs(steps - Math.round(steps)) < 1e-6;
  const next = onStep ? (Math.round(steps) + dir) * step : (dir > 0 ? Math.ceil(steps) : Math.floor(steps)) * step;
  return Math.max(0, round(next));
}

function Stepper({
  label,
  value,
  unit,
  step,
  onChange,
  inputMode = "decimal",
  testId,
}: {
  label: string;
  value: number | null;
  unit: string;
  step: number;
  onChange: (n: number | null) => void;
  inputMode?: "decimal" | "numeric";
  testId: string;
}) {
  const [text, setText] = useState(value == null ? "" : String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value == null ? "" : String(value));
  }, [value]);
  const commit = (raw: string) => {
    const t = raw.trim().replace(",", ".");
    if (t === "") return onChange(null);
    const n = Number(t);
    if (Number.isFinite(n) && n >= 0) onChange(n);
  };
  const bump = (dir: 1 | -1) => onChange(stepValue(value, dir, step));
  return (
    <div className="min-w-0 space-y-1" data-testid={testId}>
      <p className="text-center text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        {label} {unit && <span className="normal-case tracking-normal">({unit})</span>}
      </p>
      {/* The −/+ buttons keep a full 48 × 48 px touch target (never squeezed); the number takes what is left. */}
      <div className="flex items-center gap-1.5">
        <Button type="button" variant="secondary" size="icon" className="size-12 shrink-0" onClick={() => bump(-1)} aria-label={`Less ${label.toLowerCase()}`} data-testid={`${testId}-less`}>
          <Minus aria-hidden />
        </Button>
        <input
          type="text"
          inputMode={inputMode}
          enterKeyHint="done"
          aria-label={unit ? `${label} (${unit})` : label}
          value={text}
          placeholder="—"
          onFocus={(e) => {
            focused.current = true;
            e.currentTarget.select();
          }}
          onBlur={() => {
            focused.current = false;
            commit(text);
          }}
          onChange={(e) => setText(e.target.value.replace(/[^0-9.,]/g, ""))}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          className="h-14 w-full min-w-0 rounded-xl border border-border bg-elevated text-center font-display text-3xl font-bold tabular-nums text-foreground focus-visible:border-tone/60 focus-visible:outline-none"
        />
        <Button type="button" variant="secondary" size="icon" className="size-12 shrink-0" onClick={() => bump(1)} aria-label={`More ${label.toLowerCase()}`} data-testid={`${testId}-more`}>
          <Plus aria-hidden />
        </Button>
      </div>
    </div>
  );
}

/** A ring that empties as the rest runs down. Decorative: the time is also written out. */
function RestRing({ remaining, total }: { remaining: number; total: number }) {
  const r = 27;
  const c = 2 * Math.PI * r;
  const frac = total > 0 ? Math.min(1, Math.max(0, remaining / total)) : 0;
  return (
    <svg viewBox="0 0 64 64" className="size-44 shrink-0 -rotate-90" aria-hidden>
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="4" className="stroke-[#2a2620]" />
      <circle
        cx="32"
        cy="32"
        r={r}
        fill="none"
        strokeWidth="4"
        strokeLinecap="round"
        className="stroke-tone-text transition-[stroke-dashoffset] duration-1000 ease-linear"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - frac)}
      />
    </svg>
  );
}

/** The current exercise's coaching notes and trained muscles (from the exercise library). */
export interface CurrentExerciseForm {
  /** The library's written set-up steps. */
  steps: readonly string[];
  cues: readonly string[];
  mistakes: readonly string[];
  primary: readonly string[];
  secondary: readonly string[];
  /** The exercise's catalog category (names the training focus beside the muscles). */
  category?: string | null;
}

export interface CurrentSetCardProps {
  info: CurrentSetInfo | null;
  units: UnitSystem;
  dispatch: (a: DraftAction) => void;
  /** "Last time: 3 × 8 at 185 lb", when the exercise has history. */
  lastTime: string | null;
  /** "Target 4 × 6–8 · RPE 8" from the program day, when there is one. */
  target: string | null;
  /** Seconds of rest left (0 when not resting). */
  rest: number;
  restTotal: number;
  paused: boolean;
  /** Scroll to the exercise's full card (every set, notes, substitutions). */
  onShowExercise: (exerciseKey: string) => void;
  onFinish: () => void;
  /** Un-complete a set just logged here (bypasses the double-tap guard; also ends the rest it started). */
  onUndo: (exerciseKey: string, setId: string) => void;
  /** Open the skip-exercise sheet (it asks why, with the pain advice). */
  onSkipExercise?: (exerciseKey: string) => void;
  /** Move on to the next exercise now: the sets left on this one are marked not done (undoable), no questions asked. */
  onNextExercise?: (exerciseKey: string) => void;
  /** What comes after the current set ("Then: …"); null when this is the last one. */
  after?: CurrentSetInfo | null;
  /** The rest just ran out: say so for a few seconds, so the member knows to go. */
  restOver?: boolean;
  /**
   * The card is scrolled off screen and the header's compact rest bar is showing instead: this one is then inert and
   * hidden from assistive technology, so there is only ever one rest timer to hear or reach.
   */
  restElsewhere?: boolean;
  /** Form cues, common mistakes and trained muscles of the current exercise, when the library has them. */
  form?: CurrentExerciseForm | null;
  /** Open the substitute sheet for an exercise (its alternatives first). */
  onSubstitute?: (exerciseKey: string) => void;
  /** Pause or resume the workout clock (the rest countdown pauses with it). */
  onTogglePause?: () => void;
  /** A loaded exercise: the weight is entered, or "no added weight" confirmed, before a set is logged (T8). */
  loaded?: boolean;
  /** Any exercise of the workout by key (the set just logged may belong to the exercise before the current one). */
  exerciseByKey?: (exerciseKey: string) => DraftExercise | null;
}

/**
 * The set to do now, front and centre: the exercise and its demonstration, what you did last time, big weight and
 * reps controls already filled in, one button to complete it, then the rest countdown. It drives the same draft as the
 * exercise cards below (so saving, offline use and recovery after an interruption are unchanged). A set just logged or
 * skipped can be undone; the next set can take the last set's numbers with one tap.
 */
export function CurrentSetCard({
  info,
  units,
  dispatch,
  lastTime,
  target,
  rest,
  restTotal,
  paused,
  onShowExercise,
  onFinish,
  onUndo,
  onSkipExercise,
  onNextExercise,
  after = null,
  restOver = false,
  restElsewhere = false,
  form = null,
  onSubstitute,
  onTogglePause,
  loaded = false,
  exerciseByKey,
}: CurrentSetCardProps) {
  const [infoOpen, setInfoOpen] = useState(false);
  const [undo, setUndo] = useState<{ exerciseKey: string; setId: string; label: string; kind: "done" | "skipped" } | null>(null);
  const [blocked, setBlocked] = useState(false);
  // T8: the weight was asked for (a loaded exercise, no weight entered yet).
  const [askWeight, setAskWeight] = useState(false);
  const lastComplete = useRef(0);
  // Anything else touched between two taps on Complete (a number changed, the rest skipped) shows the next tap is
  // deliberate, not a bounce: the double-tap guard lets it through.
  const deliberate = () => {
    lastComplete.current = 0;
  };
  // The undo offer goes away after a while, or when a different set is completed.
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 12_000);
    return () => clearTimeout(t);
  }, [undo]);
  useEffect(() => {
    setBlocked(false);
    setAskWeight(false);
  }, [info?.set?.id]);

  const resting = rest > 0;
  // M3: logging a set from lower down the screen starts the rest above the fold; bring the countdown and Skip rest
  // into view (under the sticky header) as the rest starts. Only when it starts, never while the member scrolls.
  const restRef = useRef<HTMLDivElement>(null);
  const wasResting = useRef(resting);
  useEffect(() => {
    const started = resting && !wasResting.current;
    wasResting.current = resting;
    if (!started || restElsewhere) return;
    const el = restRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top >= 64 && r.bottom <= window.innerHeight) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  }, [resting, restElsewhere]);
  const restRow = resting ? (
    // The countdown big in the middle, pause under it, then the adjustments: what the member is looking at while resting.
    <div
      ref={restRef}
      className="scroll-mt-20 space-y-3 rounded-2xl border border-tone/35 bg-[#0e0c08] p-4"
      role={restElsewhere ? undefined : "timer"}
      aria-label={restElsewhere ? undefined : "Rest timer"}
      aria-hidden={restElsewhere || undefined}
      inert={restElsewhere}
      data-testid="current-rest"
    >
      <div className="flex flex-col items-center">
        <div className="relative">
          <RestRing remaining={rest} total={restTotal} />
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            {/* The time comes first in the DOM (what assistive tech and the tests read); the label sits above it visually. */}
            <span className="order-2 font-display text-[2.5rem] font-bold leading-none tabular-nums text-tone-text" data-testid="rest-remaining">
              {formatDuration(rest)}
            </span>
            <span className="order-1 t-eyebrow text-muted-foreground">Rest</span>
            {onTogglePause && (
              <button
                type="button"
                onClick={onTogglePause}
                className="relative order-3 mt-2 flex size-10 items-center justify-center rounded-full bg-gold-gradient text-black shadow-bronze after:absolute after:-inset-1 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-highlight"
                aria-label={paused ? "Resume rest" : "Pause rest"}
                aria-pressed={paused}
              >
                {paused ? <Play className="ml-0.5 size-5 fill-current" aria-hidden /> : <Pause className="size-5 fill-current" aria-hidden />}
              </button>
            )}
          </div>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{paused ? "Paused." : info?.set ? "Next set when the timer ends, or skip it." : "Rest, then finish when you're ready."}</p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Button
          variant="secondary"
          className="h-12 rounded-full border-border bg-[#171512] px-2 text-body font-semibold"
          onClick={() => {
            deliberate();
            dispatch({ type: "adjustRest", deltaSeconds: -30, now: new Date().toISOString() });
          }}
          aria-label="Subtract 30 seconds"
        >
          <Minus aria-hidden /> 30s
        </Button>
        <Button
          variant="secondary"
          className="h-12 rounded-full border-border bg-[#171512] px-2 text-body font-semibold"
          onClick={() => {
            deliberate();
            dispatch({ type: "adjustRest", deltaSeconds: 30, now: new Date().toISOString() });
          }}
          aria-label="Add 30 seconds"
        >
          <Plus aria-hidden /> 30s
        </Button>
        <Button
          className="h-12 rounded-full px-2 text-body"
          onClick={() => {
            deliberate();
            dispatch({ type: "clearRest" });
          }}
        >
          <SkipForward aria-hidden /> Skip rest
        </Button>
      </div>
    </div>
  ) : null;

  const undoRow = undo ? (
    <p className="flex items-center justify-between gap-2 text-sm" role="status" data-testid="set-undo">
      <span className="text-muted-foreground">
        {undo.kind === "done" ? <Check className="mr-1 inline size-4 text-success" aria-hidden /> : <SkipForward className="mr-1 inline size-4" aria-hidden />}
        {undo.label} {undo.kind === "done" ? "logged" : "skipped"}
      </span>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          if (undo.kind === "done") onUndo(undo.exerciseKey, undo.setId);
          else dispatch({ type: "unskipSet", exerciseKey: undo.exerciseKey, setId: undo.setId });
          lastComplete.current = 0; // doing it again straight away is deliberate, not a double tap
          setUndo(null);
        }}
      >
        <Undo2 aria-hidden /> Undo
      </Button>
    </p>
  ) : null;
  // Drop set: straight after a working set just logged, go again lighter with no rest (the weight is the member's).
  const undoExercise = undo ? (exerciseByKey?.(undo.exerciseKey) ?? (info?.exercise.id === undo.exerciseKey ? info.exercise : null)) : null;
  const dropOffer =
    undo && undo.kind === "done" && undoExercise && canAddDropSet(undoExercise, undo.setId) ? (
      <Button
        type="button"
        variant="secondary"
        className="min-h-11 w-full"
        data-testid="add-drop-set"
        onClick={() => {
          deliberate();
          dispatch({ type: "addDropSet", exerciseKey: undo.exerciseKey, afterSetId: undo.setId });
          setUndo(null);
        }}
      >
        <ChevronsDown aria-hidden /> Add a drop set (no rest)
      </Button>
    ) : null;

  // Everything done: say so, keep the rest timer, and offer Finish.
  if (!info) {
    return (
      <section className="card-tone space-y-3 rounded-2xl p-4" aria-label="Current set" data-testid="current-set-card">
        <p className="font-display text-xl font-bold">Every planned set is done</p>
        <p className="text-sm text-muted-foreground">Add another set or exercise below, or finish and see your summary.</p>
        {undoRow}
        {dropOffer}
        {restRow}
        <Button className="w-full" size="lg" onClick={onFinish}>
          <Flag aria-hidden /> Finish workout
        </Button>
      </section>
    );
  }

  const { exercise, set } = info;
  const setLabel = !set
    ? "No sets yet"
    : info.warmup
      ? `Warm-up ${info.warmupNumber} of ${info.warmupCount}`
      : info.drop
        ? `Drop set ${info.dropNumber}`
        : `Set ${info.workingNumber} of ${info.workingCount}`;
  const update = (patch: Partial<DraftSet>) => {
    if (!set) return;
    deliberate();
    dispatch({ type: "updateSet", exerciseKey: exercise.id, setId: set.id, patch });
  };
  const unit = weightUnit(units);
  // Timed holds and distance work keep their own controls in the exercise card (stopwatch, distance units).
  const simple = !exercise.usesDistance;
  // "Same as last set": offered when the next set doesn't already carry the numbers of the set just done.
  const lastDone = set && simple ? lastDoneBefore(exercise, set.id) : null;
  // Not on a drop set: it is meant to be lighter than the set before it.
  const repeatable = lastDone && set && !set.isDrop && !sameNumbers(lastDone, set) ? setNumbers(exercise, lastDone, units) : "";

  /** A second tap this soon after the first (a bounce, a shaky hand) is the same tap. */
  const settled = () => {
    const t = Date.now();
    if (t - lastComplete.current < CARD_DOUBLE_TAP_MS) return false;
    lastComplete.current = t;
    return true;
  };

  const complete = () => {
    if (!set) return;
    if (Date.now() - lastComplete.current < CARD_DOUBLE_TAP_MS) return;
    if (!setCanComplete(exercise, set)) {
      setBlocked(true);
      return;
    }
    // Never log a loaded lift at zero by accident: ask for the weight (or an explicit "no added weight") first.
    if (needsWeightFirst(exercise, set, loaded)) {
      setAskWeight(true);
      document.querySelector<HTMLInputElement>('[data-testid="current-weight"] input')?.focus();
      return;
    }
    settled();
    dispatch({ type: "toggleSetComplete", exerciseKey: exercise.id, setId: set.id, now: new Date().toISOString() });
    setUndo({ exerciseKey: exercise.id, setId: set.id, label: `${exercise.name}, ${setLabel.toLowerCase()}`, kind: "done" });
  };

  const skip = () => {
    if (!set || !settled()) return;
    dispatch({ type: "skipSet", exerciseKey: exercise.id, setId: set.id });
    setUndo({ exerciseKey: exercise.id, setId: set.id, label: `${exercise.name}, ${setLabel.toLowerCase()}`, kind: "skipped" });
  };

  return (
    <section className="card-tone space-y-4 rounded-2xl p-4" aria-label="Current set" data-testid="current-set-card">
      {/* Wraps under the picture at large text sizes so the name never squeezes to one letter per line. */}
      <div className="flex flex-wrap items-start gap-3">
        <button
          type="button"
          onClick={() => setInfoOpen(true)}
          className="group relative h-[72px] w-24 shrink-0 overflow-hidden rounded-xl border border-border bg-[#0a0a0a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
          aria-label={`Show the ${exercise.name} demonstration larger`}
        >
          <ExerciseDemo slug={exercise.slug} name={exercise.name} muscles={form ? { primary: form.primary, secondary: form.secondary } : undefined} controls={false} className="pointer-events-none h-full w-full" />
        </button>
        <div className="min-w-[8rem] flex-1 basis-[8rem]">
          <p className="text-xs font-semibold uppercase tracking-widest text-tone-text">
            Exercise {info.exerciseNumber} of {info.exerciseCount}
            {exercise.supersetId ? " · superset" : ""}
          </p>
          <h2 className="line-clamp-3 break-words font-display text-[1.75rem] font-bold leading-tight [text-wrap:balance]" data-testid="current-exercise">
            {exercise.name}
          </h2>
          {target && <p className="text-sm text-tone-text">{target}</p>}
          {lastTime && <p className="text-sm text-foreground/85" data-testid="current-last-time">{lastTime}</p>}
          {/* Setup, form cues and common mistakes live in one place: the info sheet (also opened by the picture). */}
          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            className="-ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-tone-text underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
            data-testid="exercise-info-button"
          >
            <Info className="size-4" aria-hidden /> Exercise info
          </button>
        </div>
      </div>
      <ExerciseInfoDialog
        open={infoOpen}
        onOpenChange={setInfoOpen}
        slug={exercise.slug}
        name={exercise.name}
        muscles={form ? { primary: form.primary, secondary: form.secondary, category: form.category } : undefined}
        text={form ? { steps: form.steps, cues: form.cues, mistakes: form.mistakes } : null}
      />

      {/* While resting, the countdown comes first: it is what the member is looking at. */}
      {restRow}
      {!resting && restOver && set && (
        <p className="flex items-center gap-2 rounded-xl border border-tone/40 bg-tone/10 px-3 py-2 font-semibold text-tone-text" role="status" data-testid="rest-over">
          <BellRing className="size-4" aria-hidden /> Rest over. {setLabel} is ready.
        </p>
      )}

      <p className={cn("text-center font-display text-lg font-semibold", info.warmup ? "text-tone-text" : "text-muted-foreground")} aria-live="polite" data-testid="current-set-label">
        {setLabel}
      </p>

      {set && simple && (
        <div className={cn("grid gap-3", exercise.isTimed ? "grid-cols-1" : "set-steppers")}>
          {exercise.isTimed ? (
            <Stepper
              label="Time"
              unit="sec"
              step={5}
              inputMode="numeric"
              value={set.durationSeconds}
              onChange={(n) => update({ durationSeconds: n == null ? null : Math.round(n) })}
              testId="current-seconds"
            />
          ) : (
            <>
              <Stepper
                label="Weight"
                unit={unit}
                step={WEIGHT_STEP[units]}
                value={set.weightKg == null ? null : displayWeight(set.weightKg, units)}
                onChange={(n) => update({ weightKg: n == null ? null : toKg(n, units) })}
                testId="current-weight"
              />
              <Stepper
                label="Reps"
                unit=""
                step={1}
                inputMode="numeric"
                value={set.reps}
                onChange={(n) => update({ reps: n == null ? null : Math.round(n) })}
                testId="current-reps"
              />
            </>
          )}
        </div>
      )}
      {set && !simple && <p className="text-sm text-muted-foreground">Enter the distance and time for this set in the exercise card below.</p>}

      {set && repeatable && (
        <Button
          type="button"
          variant="secondary"
          className="w-full"
          onClick={() => {
            deliberate();
            dispatch({ type: "repeatLastSet", exerciseKey: exercise.id, setId: set.id });
          }}
          data-testid="repeat-last-set"
        >
          <CopyPlus aria-hidden /> Same as last set ({repeatable})
        </Button>
      )}

      {set ? (
        <Button className="h-14 w-full text-lg" onClick={complete} data-testid="complete-set" disabled={!simple}>
          <Check className="size-5" aria-hidden /> Complete set
        </Button>
      ) : (
        <Button className="w-full" variant="secondary" onClick={() => dispatch({ type: "addSet", exerciseKey: exercise.id })}>
          <Plus aria-hidden /> Add a set
        </Button>
      )}
      {askWeight && needsWeightFirst(exercise, set ?? { weightKg: 1, completed: true }, loaded) && (
        <div className="space-y-2 rounded-xl border border-tone/60 bg-tone/10 p-3" role="alert" data-testid="weight-first">
          <p className="font-semibold">How much weight?</p>
          <p className="text-sm">Enter the weight above, then complete the set. We never guess a weight for you.</p>
          <Button
            type="button"
            variant="secondary"
            className="min-h-11 w-full"
            data-testid="no-added-weight"
            onClick={() => {
              dispatch({ type: "confirmNoWeight", exerciseKey: exercise.id });
              setAskWeight(false);
              if (set) {
                settled();
                dispatch({ type: "toggleSetComplete", exerciseKey: exercise.id, setId: set.id, now: new Date().toISOString() });
                setUndo({ exerciseKey: exercise.id, setId: set.id, label: `${exercise.name}, ${setLabel.toLowerCase()}`, kind: "done" });
              }
            }}
          >
            No added weight – log reps only
          </Button>
        </div>
      )}
      {blocked && (
        <p className="text-sm text-tone-text" role="alert">
          {exercise.isTimed ? "Enter the time you held it for, then complete the set." : loaded ? "Enter your reps, then complete the set." : "Enter your reps, then complete the set. Leave the weight empty for bodyweight."}
        </p>
      )}
      {/* Right under the button just tapped, where the thumb already is. */}
      {undoRow}
      {dropOffer}
      {set && (
        <p className="text-sm text-muted-foreground" data-testid="then-next">
          {thenText(info, after, units)}
        </p>
      )}
      {/* Every set of this exercise, under the controls (M2): the numbers to enter and Complete set come first. */}
      {set && simple && exercise.sets.length > 1 && (
        <ol className="space-y-1.5" aria-label="Sets" data-testid="set-rows">
          {(() => {
            let warm = 0;
            let work = 0;
            return exercise.sets.map((row) => {
              const n = row.isWarmup ? ++warm : row.isDrop ? 0 : ++work;
              const active = row.id === set.id;
              const nums = setNumbers(exercise, row, units);
              return (
                <li
                  key={row.id}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-xl px-3 text-body",
                    active ? "bg-tone-gradient font-semibold text-black shadow-[0_8px_20px_-14px_var(--tone-lo)]" : row.completed ? "bg-[#101010] text-foreground" : "bg-[#101010] text-muted-foreground",
                    row.skipped && !active && "line-through opacity-60",
                  )}
                  aria-current={active ? "step" : undefined}
                  data-testid={active ? "set-row-active" : undefined}
                >
                  <span className={cn("w-7 text-sm font-semibold tabular-nums", active ? "text-black/70" : "text-muted-foreground")}>{row.isWarmup ? `W${n}` : row.isDrop ? "D" : n}</span>
                  <span className="min-w-0 flex-1 truncate tabular-nums">{nums || (row.skipped ? "Skipped" : active ? "Enter your numbers" : "—")}</span>
                  {row.completed ? (
                    <span className={cn("flex size-6 items-center justify-center rounded-full", active ? "bg-black/15 text-black" : "bg-tone/20 text-tone-text")} aria-label="Done">
                      <Check className="size-4" aria-hidden />
                    </span>
                  ) : (
                    <span className={cn("block size-6 rounded-full border-2", active ? "border-black/60" : "border-[#3a352c]")} aria-hidden />
                  )}
                </li>
              );
            });
          })()}
        </ol>
      )}
      {/* One row of secondary moves under the one primary action. */}
      <div className={cn("grid gap-2", set ? "grid-cols-3" : "grid-cols-1")}>
        {set && (
          <Button variant="secondary" className={SECONDARY_MOVE} onClick={skip} data-testid="skip-set">
            <SkipForward aria-hidden /> Skip set
          </Button>
        )}
        <Button variant="secondary" className={SECONDARY_MOVE} onClick={() => onSubstitute?.(exercise.id)} disabled={!onSubstitute} data-testid="current-swap">
          <Repeat2 aria-hidden /> Swap
        </Button>
        {set && (
          <Button variant="secondary" className={SECONDARY_MOVE} onClick={() => onNextExercise?.(exercise.id)} disabled={!onNextExercise} data-testid="next-exercise">
            <ArrowRight aria-hidden /> Next exercise
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {onSkipExercise && set ? (
          <Button size="sm" variant="ghost" className="shrink-0" onClick={() => onSkipExercise(exercise.id)} data-testid="skip-exercise">
            Skip exercise…
          </Button>
        ) : (
          <span />
        )}
        <Button size="sm" variant="ghost" className="shrink-0" onClick={() => onShowExercise(exercise.id)}>
          All sets <ChevronDown aria-hidden />
        </Button>
      </div>
      {paused && <p className="text-xs text-muted-foreground">The workout is paused: the clock is stopped, and completing a set won&apos;t start a rest.</p>}
    </section>
  );
}
