import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Clock, Dumbbell, Flag, Flame, Lock, Play, Repeat, ShieldAlert, Snowflake, TrendingUp } from "lucide-react";
import { Notice } from "@/components/common/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProgramActions } from "@/components/train/program-actions";
import { canAccessTier } from "@/lib/domain/plans";
import { completionRequirement, equipmentSummary, requiredSessions, sessionLengthLabel, sessionMinutesRange } from "@/lib/domain/program-catalog";
import { EQUIPMENT_LABELS, type Equipment } from "@/lib/domain/types";
import { getProgramSeed, programDayMinutes } from "@/data/programs";
import { programRetirement } from "@/data/program-retirements";
import { formatDuration } from "@/lib/domain/units";
import type { ProgramRow } from "@/lib/types/db";
import { cn, titleCase } from "@/lib/utils";
import { getServerSupabase } from "@/lib/supabase/server";
import { getUserPlan, requireOnboardedUser } from "@/server/auth";
import { logError } from "@/server/log";
import { loggedProgramSessions } from "@/server/services/training";
import { BackLink } from "@/components/platform/back-link";

export const metadata = { title: "Program" };

interface DayRow {
  id: string;
  day_number: number;
  name: string;
  focus: string;
  estimated_minutes: number | null;
  warmup: string[];
  cooldown: string[];
}

interface PeRow {
  id: string;
  day_id: string;
  position: number;
  sets: number;
  reps: string | null;
  duration_seconds: number | null;
  rest_seconds: number;
  intensity: string | null;
  rpe: number | null;
  notes: string | null;
  exercise: { id: string; slug: string; name: string } | null;
}

/** Split a long description into its opening (about two sentences) and the rest, which sits behind "More". */
function splitIntro(text: string): [string, string] {
  const t = text.trim();
  if (t.length <= 240) return [t, ""];
  const sentences = t.match(/[^.!?]+[.!?]+(\s+|$)/g) ?? [t];
  let lead = "";
  for (const sentence of sentences) {
    if (lead && lead.length + sentence.length > 200) break;
    lead += sentence;
  }
  const rest = t.slice(lead.length).trim();
  return rest ? [lead.trim(), rest] : [t, ""];
}

export default async function ProgramDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ week?: string; saved?: string }>;
}) {
  const { slug } = await params;
  const { week: weekParam, saved: savedParam } = await searchParams;
  const { user } = await requireOnboardedUser();
  const supabase = await getServerSupabase();

  const { data: programData } = await supabase.from("training_programs").select("*").eq("slug", slug).maybeSingle();
  if (!programData) notFound();
  const program = programData as ProgramRow;

  const [plan, upRes, weeksRes, categoryRes] = await Promise.all([
    getUserPlan(user.id),
    supabase.from("user_programs").select("id, status, current_week, current_day").eq("user_id", user.id).eq("program_id", program.id).maybeSingle(),
    supabase.from("program_weeks").select("id, week_number, focus, is_deload").eq("program_id", program.id).order("week_number"),
    program.category_id ? supabase.from("program_categories").select("name, slug").eq("id", program.category_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const userProgram = upRes.data;
  // Completion progress: sessions logged in the current run of this program (a restart starts the count again).
  const loggedSessions = userProgram
    ? await loggedProgramSessions(supabase, user.id, userProgram.id as string).catch((err: unknown) => {
        logError("program.logged_sessions", err);
        return null;
      })
    : null;
  const { total: totalSessions, required: requiredCount } = requiredSessions(program.days_per_week, program.duration_weeks);
  const seed = program.source === "curated" ? getProgramSeed(program.slug) : undefined;
  // Retired from browsing in the 2026-11 clean-up: still fully usable here by members who started or saved it.
  const retirement = program.source === "curated" ? programRetirement(program.slug) : undefined;
  const replacement = retirement ? getProgramSeed(retirement.replacedBy) : undefined;
  const completionText = completionRequirement(program, seed?.completion ?? null);
  const weeks = weeksRes.data ?? [];
  // A member who already enrolled in or saved this program keeps it (library programs became Pro-only in 2026-11).
  const locked = program.owner_id !== user.id && !canAccessTier(plan, program.tier) && !userProgram;
  const isActive = userProgram?.status === "active";
  const defaultWeek = isActive ? (userProgram?.current_week as number) : 1;
  const weekNumber = Math.min(Math.max(1, Number(weekParam) || defaultWeek), Math.max(1, weeks.length));
  const week = weeks.find((w) => w.week_number === weekNumber);

  const { data: daysData } = week
    ? await supabase.from("program_days").select("id, day_number, name, focus, estimated_minutes, warmup, cooldown").eq("week_id", week.id).order("day_number")
    : { data: [] };
  const days = (daysData ?? []) as DayRow[];

  // Premium prescriptions are only fetched server-side when the user has access.
  let exercisesByDay = new Map<string, PeRow[]>();
  let alternatives = new Map<string, string[]>();
  if (!locked && days.length) {
    const { data: peData } = await supabase
      .from("program_exercises")
      .select("id, day_id, position, sets, reps, duration_seconds, rest_seconds, intensity, rpe, notes, exercise:exercises(id, slug, name)")
      .in(
        "day_id",
        days.map((d) => d.id),
      )
      .order("position");
    const rows = (peData ?? []) as unknown as PeRow[];
    exercisesByDay = rows.reduce((m, r) => m.set(r.day_id, [...(m.get(r.day_id) ?? []), r]), new Map<string, PeRow[]>());
    const exIds = [...new Set(rows.map((r) => r.exercise?.id).filter(Boolean))] as string[];
    if (exIds.length) {
      const { data: alts } = await supabase.from("exercise_alternatives").select("exercise_id, alt:exercises!exercise_alternatives_alternative_id_fkey(name)").in("exercise_id", exIds);
      alternatives = (alts ?? []).reduce((m, a) => {
        const name = (a.alt as unknown as { name: string } | null)?.name;
        if (name) m.set(a.exercise_id as string, [...(m.get(a.exercise_id as string) ?? []), name]);
        return m;
      }, new Map<string, string[]>());
    }
  }

  const goals = program.goals.filter((g) => !g.startsWith("type:"));

  return (
    <div className="space-y-6">
      <BackLink href="/train/programs">Programs</BackLink>

      {savedParam === "1" && (
        <Notice tone="success">Saved to My programs. Your active program hasn&apos;t changed: start this one whenever you&apos;re ready.</Notice>
      )}

      <header className="bg-card-gradient rounded-3xl border border-border p-5 md:p-8">
        <p className="text-sm font-semibold text-tone-text">
          {(categoryRes.data?.name as string) ?? (program.source === "ai" ? "AI-generated" : "Personal program")}
        </p>
        <h1 className="mt-2 font-display text-4xl font-bold uppercase leading-none md:text-5xl">{program.name}</h1>
        {(() => {
          // The first sentence or two up front; the rest one tap away.
          const [lead, rest] = splitIntro(program.description || program.summary);
          return (
            <div className="mt-3 max-w-3xl text-sm text-muted-foreground md:text-base">
              <p>{lead}</p>
              {rest && (
                <details className="group">
                  <summary className="inline-flex min-h-11 cursor-pointer list-none items-center font-semibold text-tone-text [&::-webkit-details-marker]:hidden">
                    <span className="group-open:hidden">More</span>
                    <span className="hidden group-open:inline">Less</span>
                  </summary>
                  <p>{rest}</p>
                </details>
              )}
            </div>
          );
        })()}
        <div className="mt-4 flex flex-wrap gap-2">
          <Badge variant="secondary">{titleCase(program.difficulty)}</Badge>
          <Badge variant="secondary">
            {program.duration_weeks} {program.duration_weeks === 1 ? "week" : "weeks"}
          </Badge>
          <Badge variant="secondary">{program.days_per_week} sessions / week</Badge>
          <Badge variant="secondary">
            <Clock className="size-3" aria-hidden /> {sessionLengthLabel(sessionMinutesRange(programDayMinutes(program.slug) ?? [], program.session_minutes))}
          </Badge>
          {program.low_impact && <Badge variant="success">Low impact</Badge>}
          {goals.map((g) => (
            <Badge key={g} variant="outline">
              {titleCase(g)}
            </Badge>
          ))}
        </div>
        <div className="mt-6">
          <ProgramActions
            programId={program.id}
            locked={locked}
            isActive={isActive}
            isSaved={Boolean(userProgram)}
            pausedWeek={userProgram?.status === "paused" ? (userProgram.current_week as number) : null}
          />
        </div>
      </header>

      {retirement && replacement && (
        <Notice>
          <strong>Retired from the library:</strong>{" "}
          <Link href={`/train/programs/${replacement.slug}`} className="font-semibold text-tone-text underline underline-offset-4">
            {replacement.name}
          </Link>{" "}
          covers {retirement.reason}{" "}
          {userProgram ? "Your copy of this program, its progress and your logged workouts stay exactly as they are." : "If you're choosing a new program, start there."}
        </Notice>
      )}

      {program.needs_specialist_review && (
        <Notice tone="warning">
          <ShieldAlert className="mr-1 inline size-4 text-tone-text" aria-hidden /> <strong>Not yet reviewed by a qualified coach.</strong> This is specialist
          programming ({program.low_impact ? "active aging" : "competition or combat preparation"}). It follows published methods but hasn&apos;t been checked
          by a qualified coach{program.low_impact ? " or physiotherapist" : ""} yet — work with one if you can.
        </Notice>
      )}

      <section className="grid gap-4 md:grid-cols-2" aria-label="Equipment and completion">
        <div className="rounded-2xl border border-border bg-card p-5">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold uppercase">
            <Dumbbell className="size-4 text-tone-text" aria-hidden /> Equipment needed
          </h2>
          {program.equipment.length === 0 && <p className="mt-2 text-sm text-muted-foreground">{equipmentSummary(program.equipment)}</p>}
          {program.equipment.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Equipment list">
              {program.equipment.map((e) => (
                <li key={e}>
                  <Badge variant="secondary">{EQUIPMENT_LABELS[e as Equipment] ?? titleCase(e)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold uppercase">
            <Flag className="size-4 text-tone-text" aria-hidden /> To complete it
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">{completionText}</p>
          {userProgram && loggedSessions !== null && (
            <p className="mt-2 flex items-center gap-1.5 text-sm" aria-live="polite">
              {loggedSessions >= requiredCount && <CheckCircle2 className="size-4 text-success" aria-hidden />}
              <span>
                You&apos;ve logged <strong>{loggedSessions}</strong> of {totalSessions} sessions
                {loggedSessions >= requiredCount ? " — requirement met." : ` (${requiredCount} needed).`}
              </span>
            </p>
          )}
        </div>
      </section>

      {locked && (
        <Notice tone="info">
          <Lock className="mr-1 inline size-4 text-gold" aria-hidden /> You&apos;re viewing the program outline. Upgrade to Pro All Access to see every
          exercise, set, rep and intensity target — and to start the program.
        </Notice>
      )}

      <section className="grid gap-4 md:grid-cols-3" aria-label="Program guidance">
        <div className="rounded-2xl border border-border bg-card p-5 md:col-span-1">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold uppercase">
            <TrendingUp className="size-4 text-tone-text" aria-hidden /> Progression
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">{program.progression}</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold uppercase">
            <Flame className="size-4 text-tone-text" aria-hidden /> Warm-up
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {program.warmup.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold uppercase">
            <Snowflake className="size-4 text-tone-text" aria-hidden /> Cooldown
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {program.cooldown.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      </section>

      {(seed?.instructions?.length || seed?.milestones?.length) && (
        <section className="grid gap-4 md:grid-cols-2" aria-label="How to follow this program" data-testid="program-guide">
          {seed?.instructions?.length ? (
            <div className="rounded-2xl border border-border bg-card p-5">
              <h2 className="flex items-center gap-2 font-display text-lg font-semibold uppercase">
                <CheckCircle2 className="size-4 text-tone-text" aria-hidden /> Before you start
              </h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                {seed.instructions.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {seed?.milestones?.length ? (
            <div className="rounded-2xl border border-border bg-card p-5">
              <h2 className="flex items-center gap-2 font-display text-lg font-semibold uppercase">
                <Flag className="size-4 text-tone-text" aria-hidden /> Weekly milestones
              </h2>
              <ol className="mt-2 space-y-1 text-sm text-muted-foreground">
                {seed.milestones.map((m, i) => (
                  <li key={i} className={cn(isActive && i + 1 === (userProgram?.current_week as number) && "font-semibold text-foreground")}>
                    <span className="font-semibold">Week {i + 1}:</span> {m}
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </section>
      )}

      <section aria-labelledby="schedule-title">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h2 id="schedule-title" className="font-display text-2xl font-bold uppercase">
            Weekly schedule
          </h2>
          {week && (
            <p className="text-sm text-muted-foreground">
              {week.is_deload && <Badge className="mr-2">Deload</Badge>}
              {week.focus as string}
            </p>
          )}
        </div>
        {weeks.length > 1 && (
          <nav aria-label="Weeks" className="scrollbar-none -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1">
            {weeks.map((w) => (
              <Link
                key={w.id as string}
                href={`/train/programs/${program.slug}?week=${w.week_number}`}
                aria-current={w.week_number === weekNumber ? "page" : undefined}
                scroll={false}
                className={cn(
                  // relative: keeps the sr-only "Week" inside the scrolling bar (an absolute box placed by the page widened it).
                  "relative flex size-11 shrink-0 items-center justify-center rounded-xl border text-sm font-semibold",
                  w.week_number === weekNumber ? "border-tone-text/80 bg-tone/10 text-tone-text" : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="sr-only">Week </span>
                {w.week_number as number}
              </Link>
            ))}
          </nav>
        )}

        <ol className="grid gap-4 lg:grid-cols-2">
          {days.map((d) => {
            const exs = exercisesByDay.get(d.id) ?? [];
            const isNext = isActive && userProgram?.current_week === weekNumber && userProgram?.current_day === d.day_number;
            return (
              <li key={d.id} className={cn("rounded-2xl border bg-card p-5", isNext ? "border-tone/60" : "border-border")}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-widest text-tone-text">
                      Day {d.day_number}
                      {isNext && " · Up next"}
                    </p>
                    <h3 className="font-display text-xl font-bold uppercase">{d.name}</h3>
                    <p className="text-xs text-muted-foreground">
                      {d.focus}
                      {d.estimated_minutes ? ` · ~${d.estimated_minutes} min` : ""}
                    </p>
                  </div>
                  {!locked && (
                    <Button asChild variant={isNext ? "default" : "secondary"} className="shrink-0">
                      <Link href={`/train/workout?day=${d.id}${userProgram ? `&up=${userProgram.id}` : ""}`}>
                        <Play aria-hidden /> Start
                      </Link>
                    </Button>
                  )}
                </div>
                {!locked && (
                  <ol className="mt-4 divide-y divide-border">
                    {exs.map((e) => (
                      <li key={e.id} className="py-3">
                        <div className="flex items-start justify-between gap-3">
                          <Link href={`/train/exercises/${e.exercise?.slug}`} className="-my-2.5 inline-block py-2.5 font-semibold hover:text-tone-text">
                            {e.exercise?.name}
                          </Link>
                          <span className="shrink-0 font-display text-base font-semibold text-tone-text">
                            {e.sets} × {e.reps ?? (e.duration_seconds ? formatDuration(e.duration_seconds) : "")}
                          </span>
                        </div>
                        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span>
                            <Repeat className="mr-1 inline size-3" aria-hidden />
                            Rest {e.rest_seconds >= 60 ? `${Math.floor(e.rest_seconds / 60)}:${String(e.rest_seconds % 60).padStart(2, "0")}` : `${e.rest_seconds}s`}
                          </span>
                          {(e.intensity || e.rpe) && <span>{[e.intensity, e.rpe ? `RPE ${e.rpe}` : null].filter(Boolean).join(" · ")}</span>}
                        </p>
                        {e.notes && <p className="mt-1 text-xs text-muted-foreground">{e.notes}</p>}
                        {e.exercise && (alternatives.get(e.exercise.id)?.length ?? 0) > 0 && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            <span className="text-foreground/70">Alternatives:</span> {alternatives.get(e.exercise.id)!.slice(0, 3).join(", ")}
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
