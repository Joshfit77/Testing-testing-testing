"use client";

import { useEffect, useRef, useState } from "react";
import { Hourglass, Maximize2, TriangleAlert } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { ExerciseMeta } from "@/lib/exercise-motion/types";
import { shownDemoAsset as getDemoAsset } from "@/lib/exercise-demos";
import { demoCaption, demoReadiness } from "@/lib/exercise-demo-readiness";
import { ExerciseDemo25D, ExerciseDemo25DStill } from "./exercise-demo-25d";
import { MuscleKey } from "./muscle-key";

/**
 * Exercise demonstrations: one original 2D character, the black-and-gold athlete (src/lib/exercise-motion/athlete.ts),
 * drawn on a canvas for every exercise. What an exercise shows depends on how far its demonstration is
 * (src/lib/exercise-demo-readiness.ts): the moving athlete, still pose frames, or a clearly labelled placeholder. The
 * written steps, cues and mistakes are always shown alongside by the page. A 2.5D clip replaces the athlete only once
 * the owner has approved it (src/lib/exercise-demos.ts).
 */

type MotionModule = typeof import("@/lib/exercise-motion");
type Highlight = ReturnType<MotionModule["highlightFor"]>;

/** The exercise's trained muscles, which glow on the athlete. */
export interface DemoMuscles {
  primary: readonly string[];
  secondary?: readonly string[];
  /** The exercise's catalog category, when the caller has it: lets the muscle key name the training focus. */
  category?: string | null;
}

// The motion library is loaded on demand so pages that never show a demo don't pay for it. A failed download (offline,
// an update interrupted mid-way) is not remembered, so the next attempt fetches again.
let modPromise: Promise<MotionModule> | null = null;
const loadMotion = () =>
  (modPromise ??= import("@/lib/exercise-motion").catch((err: unknown) => {
    modPromise = null;
    throw err;
  }));

/** The glowing muscles: from the caller when it has them, otherwise looked up in the catalog (loaded on demand). */
async function highlightOf(slug: string, m: MotionModule, muscles?: DemoMuscles): Promise<Highlight> {
  if (muscles) return m.highlightFor([...muscles.primary], [...(muscles.secondary ?? [])]);
  const { EXERCISES } = await import("@/data/exercises");
  const e = EXERCISES.find((x) => x.slug === slug);
  return m.highlightFor(e?.primary ?? [], e?.secondary ?? []);
}

export interface ExerciseDemoProps {
  slug: string;
  name: string;
  meta?: Omit<ExerciseMeta, "slug">;
  muscles?: DemoMuscles;
  className?: string;
  /** Show play/pause and speed controls plus the badge (default true). */
  controls?: boolean;
  autoplay?: boolean;
}

/** The exercise's demonstration, as far as it is ready: moving, pose frames, or a labelled placeholder. */
export function ExerciseDemo(props: ExerciseDemoProps) {
  const asset = getDemoAsset(props.slug);
  if (asset) return <ExerciseDemo25D slug={props.slug} name={props.name} asset={asset} className={props.className} controls={props.controls} autoplay={props.autoplay} />;
  const readiness = demoReadiness(props.slug);
  if (readiness === "poses") return <ExercisePoseFrames {...props} />;
  if (readiness === "placeholder") return <DemoPlaceholder name={props.name} className={props.className} />;
  return <ExerciseIllustration {...props} />;
}

/** The moving 2D athlete performing the exercise, looping. */
export function ExerciseIllustration({
  slug,
  name,
  meta,
  muscles,
  className,
  controls = true,
  autoplay = true,
}: ExerciseDemoProps) {
  const host = useRef<HTMLDivElement>(null);
  const metaKey = JSON.stringify(meta ?? {});
  const musclesKey = JSON.stringify(muscles ?? null);
  // "Try again" after a failed load.
  const [attempt, setAttempt] = useState(0);
  // What happened to the load this render asked for; until it reports, the player is loading.
  const loadKey = `${slug}|${name}|${metaKey}|${musclesKey}|${controls}|${autoplay}|${attempt}`;
  const [outcome, setOutcome] = useState<{ key: string; state: "ready" | "error" } | null>(null);
  const state: "loading" | "ready" | "error" = outcome?.key === loadKey ? outcome.state : "loading";
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let destroyed = false;
    let ctrl: { destroy(): void } | null = null;
    loadMotion()
      .then(async (m) => {
        const highlight = await highlightOf(slug, m, JSON.parse(musclesKey) ?? undefined);
        if (destroyed || !host.current) return;
        const parsed = JSON.parse(metaKey) as Omit<ExerciseMeta, "slug">;
        ctrl = m.mountExerciseMotion(el, slug, {
          autoplay,
          controls,
          style: "athlete",
          highlight,
          // The controls sit in their own strip under the picture, so the athlete needs no room kept clear for them.
          badge: controls ? "Animated demo" : "",
          meta: { slug, name, ...parsed },
          label: `Animated demonstration of ${name}. ${m.getMotion(slug, { slug, name, ...parsed }).label}`,
        });
        setOutcome({ key: loadKey, state: "ready" });
      })
      .catch(() => {
        // The animation code could not be loaded or started. The written steps on the page still stand; say so here,
        // and leave nothing half-built behind the message.
        if (destroyed) return;
        el.replaceChildren();
        setOutcome({ key: loadKey, state: "error" });
      });
    return () => {
      destroyed = true;
      ctrl?.destroy();
    };
  }, [slug, name, metaKey, musclesKey, controls, autoplay, loadKey]);
  return (
    <div
      className={cn("relative overflow-hidden bg-[#0a0a0a]", className)}
      data-testid="exercise-demo"
      data-demo-readiness="animated"
      data-demo-state={state}
    >
      {/* The player mounts itself in here. */}
      <div ref={host} className="absolute inset-0" />
      {state === "loading" && controls && (
        // Shown only if loading takes a moment (the fade starts after 0.3 s), so a fast load never flashes text.
        <p
          role="status"
          className="pointer-events-none absolute inset-0 m-0 flex items-center justify-center p-4 text-center text-xs text-muted-foreground"
          style={{ animation: "fade-in 0.2s ease-out 0.3s both" }}
          data-testid="demo-loading"
        >
          Loading the demonstration…
        </p>
      )}
      {state === "error" &&
        (controls ? (
          <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center" data-testid="demo-error">
            <TriangleAlert className="size-6 text-gold" aria-hidden />
            <p className="m-0 text-sm font-semibold text-foreground">The demonstration could not be loaded</p>
            <p className="m-0 max-w-[32ch] text-xs text-muted-foreground">Check your connection and try again. The written steps, form cues and common mistakes still apply.</p>
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              className="mt-1 inline-flex min-h-11 items-center rounded-full border border-gold-muted px-4 text-sm font-semibold text-gold-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
              data-testid="demo-retry"
            >
              Try again
            </button>
          </div>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center" role="img" aria-label={`${name}: the demonstration could not be loaded`} data-testid="demo-error">
            <TriangleAlert className="size-4 text-muted-foreground" aria-hidden />
          </div>
        ))}
    </div>
  );
}

/** The two key positions of the movement as still frames: where it starts and the middle of the rep. */
const POSES = [
  { label: "Start", phase: 0 },
  { label: "Mid-rep", phase: 0.5 },
] as const;

/**
 * Still pose frames, for an exercise whose key positions are right but whose movement between them is still being
 * finished. Drawn once with the same athlete, so nothing animates and nothing can mislead mid-movement.
 */
export function ExercisePoseFrames({ slug, name, meta, muscles, className, controls = true }: ExerciseDemoProps) {
  const refs = useRef<(HTMLCanvasElement | null)[]>([]);
  const metaKey = JSON.stringify(meta ?? {});
  const musclesKey = JSON.stringify(muscles ?? null);
  useEffect(() => {
    let cancelled = false;
    void loadMotion().then(async (m) => {
      const highlight = await highlightOf(slug, m, JSON.parse(musclesKey) ?? undefined);
      if (cancelled) return;
      POSES.forEach((p, i) => {
        const c = refs.current[i];
        if (!c) return;
        const r = c.getBoundingClientRect();
        m.drawExerciseStill(c, slug, {
          meta: { slug, name, ...(JSON.parse(metaKey) as object) },
          phase: p.phase,
          width: r.width || 160,
          height: r.height || 120,
          style: "athlete",
          highlight,
        });
      });
    }).catch(() => {
      // The frames stay blank; the labelled written steps beside them carry the exercise.
    });
    return () => {
      cancelled = true;
    };
  }, [slug, name, metaKey, musclesKey]);
  return (
    <div
      className={cn("relative grid grid-cols-2 gap-px overflow-hidden bg-border", className)}
      data-testid="exercise-demo"
      data-demo-readiness="poses"
      role="group"
      aria-label={`${name}: the start and mid-rep positions, as still frames`}
    >
      {POSES.map((p, i) => (
        <figure key={p.label} className="relative m-0 h-full min-h-0 bg-[#0a0a0a]">
          <canvas
            ref={(el) => {
              refs.current[i] = el;
            }}
            className="block h-full w-full"
            role="img"
            aria-label={`${name}, ${p.label.toLowerCase()} position`}
          />
          <figcaption className="absolute bottom-1.5 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-widest text-gold-highlight">
            {p.label}
          </figcaption>
        </figure>
      ))}
      {controls && (
        <span className="absolute left-1.5 top-1.5 rounded bg-black/65 px-1.5 py-0.5 text-xs font-semibold text-muted-foreground" data-testid="pose-frames-badge">
          Pose frames · animation in progress
        </span>
      )}
    </div>
  );
}

/**
 * Shown while an exercise's demonstration is not ready: says so plainly, so nobody mistakes it for a finished one.
 * `compact` is the small version for thumbnails and the workout card.
 */
export function DemoPlaceholder({ name, className, compact = false }: { name: string; className?: string; compact?: boolean }) {
  return (
    <div
      className={cn("flex flex-col items-center justify-center gap-1.5 bg-[#0a0a0a] p-2 text-center", className)}
      data-testid="exercise-demo"
      data-demo-readiness="placeholder"
      role="img"
      aria-label={`${name}: demonstration in progress. Follow the written steps for now.`}
    >
      <Hourglass className={cn("text-gold", compact ? "size-4" : "size-6")} aria-hidden />
      {compact ? (
        <span className="text-xs font-semibold uppercase leading-tight tracking-widest text-muted-foreground">Demo soon</span>
      ) : (
        <>
          <span className="text-sm font-semibold text-foreground">Demonstration in progress</span>
          <span className="max-w-[28ch] text-xs text-muted-foreground">Follow the written steps, form cues and common mistakes for now.</span>
        </>
      )}
    </div>
  );
}

/** Small demo that opens a larger one when tapped (workout logger). */
export function ExerciseDemoMini({
  slug,
  name,
  meta,
  muscles,
  className,
  animate = true,
}: {
  slug: string;
  name: string;
  meta?: Omit<ExerciseMeta, "slug">;
  muscles?: DemoMuscles;
  className?: string;
  /** Loop the animation inline (current exercise); otherwise a still that animates when enlarged. */
  animate?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const asset = getDemoAsset(slug);
  const readiness = demoReadiness(slug);
  // The muscle key in the enlarged view: from the caller, or looked up in the catalog once the dialog opens (loaded on
  // demand, so the workout screen pays nothing until someone taps the demo).
  const [catalogMuscles, setCatalogMuscles] = useState<DemoMuscles | null>(null);
  useEffect(() => {
    if (!open || muscles || catalogMuscles) return;
    let cancelled = false;
    void import("@/data/exercises").then(({ EXERCISES }) => {
      const e = EXERCISES.find((x) => x.slug === slug);
      if (!cancelled && e) setCatalogMuscles({ primary: e.primary, secondary: e.secondary, category: e.category });
    });
    return () => {
      cancelled = true;
    };
  }, [open, muscles, catalogMuscles, slug]);
  const keyMuscles = muscles ?? catalogMuscles;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "group relative shrink-0 overflow-hidden rounded-lg border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold",
          className
        )}
        aria-label={`Show the ${name} demonstration larger`}
      >
        {readiness === "placeholder" && !asset ? (
          <DemoPlaceholder name={name} compact className="pointer-events-none h-full w-full" />
        ) : animate && (asset || readiness === "animated") ? (
          <ExerciseDemo slug={slug} name={name} meta={meta} muscles={muscles} controls={false} className="pointer-events-none h-full w-full" />
        ) : (
          <ExerciseThumb slug={slug} name={name} meta={meta} muscles={muscles} className="pointer-events-none h-full w-full" />
        )}
        <span
          className="absolute bottom-0.5 right-0.5 rounded bg-black/60 p-0.5 text-gold-highlight opacity-80 group-hover:opacity-100"
          aria-hidden
        >
          <Maximize2 className="size-3" />
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription className="sr-only">Demonstration of {name}</DialogDescription>
          {open ? (
            <ExerciseDemo
              slug={slug}
              name={name}
              meta={meta}
              muscles={muscles}
              className={cn("mt-3 w-full rounded-xl", asset ? "max-h-[60vh]" : "aspect-square max-h-[62vh]")}
            />
          ) : null}
          <p className="mt-2 text-xs text-muted-foreground">{demoCaption(readiness, Boolean(asset))}</p>
          {keyMuscles && keyMuscles.primary.length > 0 && (
            <MuscleKey className="mt-3" primary={keyMuscles.primary} secondary={keyMuscles.secondary ?? []} category={keyMuscles.category} showColours={!asset && readiness !== "placeholder"} />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Still thumbnail of an exercise: the athlete's still frame, or the small placeholder while the demo isn't ready. */
export function ExerciseThumb(props: { slug: string; name: string; meta?: Omit<ExerciseMeta, "slug">; muscles?: DemoMuscles; className?: string }) {
  const asset = getDemoAsset(props.slug);
  if (asset) return <ExerciseDemo25DStill name={props.name} asset={asset} className={props.className} />;
  if (demoReadiness(props.slug) === "placeholder") return <DemoPlaceholder name={props.name} compact className={props.className} />;
  return <IllustrationThumb {...props} />;
}

function IllustrationThumb({
  slug,
  name,
  meta,
  muscles,
  className,
}: {
  slug: string;
  name: string;
  meta?: Omit<ExerciseMeta, "slug">;
  muscles?: DemoMuscles;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const metaKey = JSON.stringify(meta ?? {});
  const musclesKey = JSON.stringify(muscles ?? null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let done = false;
    const draw = () => {
      if (done) return;
      done = true;
      void loadMotion().then(async (m) => {
        const highlight = await highlightOf(slug, m, JSON.parse(musclesKey) ?? undefined);
        if (!ref.current) return;
        const r = canvas.getBoundingClientRect();
        m.drawExerciseStill(canvas, slug, {
          meta: { slug, name, ...(JSON.parse(metaKey) as object) },
          width: r.width || 96,
          height: r.height || 72,
          style: "athlete",
          highlight,
        });
      }).catch(() => {
        // A decorative thumbnail: it stays blank, and the row's name and muscles still identify the exercise.
      });
    };
    if (typeof IntersectionObserver === "undefined") {
      draw();
      return;
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        draw();
      }
    });
    io.observe(canvas);
    return () => io.disconnect();
  }, [slug, name, metaKey, musclesKey]);
  return (
    <canvas
      ref={ref}
      className={cn("block bg-[#0a0a0a]", className)}
      role="img"
      aria-label={`${name} demonstration (still)`}
    />
  );
}
