import Link from "next/link";
import { Activity, BarChart3, BookmarkCheck, CalendarDays, ChevronDown, ChevronRight, Dumbbell, Footprints, HeartPulse, History, Pause, Plus, Trophy, Wand2 } from "lucide-react";
import { ActionButton } from "@/components/common/action-button";
import { TodayWorkoutAction } from "@/components/home/today-workout-action";
import { MainHeader } from "@/components/shell/main-header";
import { MissedSessionsCard } from "@/components/calendar/missed-sessions-card";
import { Button } from "@/components/ui/button";
import { formatDuration } from "@/lib/domain/units";
import { getServerSupabase } from "@/lib/supabase/server";
import { dataUnavailable, getUserPlan, outageOnReadError, requireOnboardedUser } from "@/server/auth";
import { isReadOutage } from "@/lib/supabase/read-error";
import { hasFeature } from "@/lib/domain/plans";
import { pauseActiveProgramAction } from "@/server/actions/programs";
import { completedProgramSessions, getActiveProgram } from "@/server/services/training";
import { programProgress } from "@/lib/domain/program-progress";
import { ProgressBar } from "@/components/ui/progress-bar";
import { logError } from "@/server/log";
import { cn } from "@/lib/utils";
import { getAiAllowance } from "@/server/services/ai-coach";
import { loadProgramSchedule } from "@/server/services/schedule";
import { isoDateInTz } from "@/lib/domain/dates";
import { parseLayoutPrefs, sectionLayout, TRAIN_SECTIONS, type TrainSection } from "@/lib/layout-prefs";

export const metadata = { title: "Train" };

const card = "rounded-2xl border border-border bg-card";

/**
 * Train: today's session with Start on the first screen; then the active program on its own (where the member stands,
 * what is next); then each place in training as its own tile: the program library, the builder, the exercise library,
 * workout history, personal records, running and the calendar. Less-used tools stay one tap further under "More
 * training tools" (nothing was removed).
 */
export default async function TrainPage() {
  const { user, profile } = await requireOnboardedUser();
  const supabase = await getServerSupabase();
  const tz = profile.timezone ?? "UTC";
  const [active, schedule, inProgressRes, plan] = await Promise.all([
    getActiveProgram(supabase, user.id),
    loadProgramSchedule(supabase, user.id, tz),
    supabase.from("workout_sessions").select("name").eq("user_id", user.id).eq("status", "in_progress").order("started_at", { ascending: false }).limit(1).maybeSingle(),
    getUserPlan(user.id),
  ]).catch(outageOnReadError);
  // Not knowing whether a workout is in progress is not "none in progress" (Start would begin another one).
  if (isReadOutage(inProgressRes)) await dataUnavailable();
  const canBuild = hasFeature(plan, "custom_program_builder");
  // Same gate as /train/review: Pro, or a subscription that kept its AI allowance.
  const canReview = (await getAiAllowance(user.id, plan)).chatLimit > 0;
  const today = active?.today ?? null;
  const todayIso = isoDateInTz(new Date(), tz);
  const first = schedule?.planned[0];
  const next = first && today && first.dayId === today.id ? first : null;
  const plannedLater = next && next.date > todayIso ? next : null;
  const plannedLabel = plannedLater ? new Date(`${plannedLater.date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }) : null;
  const startHref = today && active ? `/train/workout?day=${today.id}&up=${active.userProgramId}` : "/train/workout?blank=1";

  // Sessions actually finished in this program, from workout history (the position alone also moves on a skip).
  const sessionsDone = active
    ? await completedProgramSessions(supabase, user.id, active.userProgramId).catch((err: unknown) => {
        logError("train.program_sessions", err);
        return null;
      })
    : null;
  const progress = active ? programProgress(active, !today) : null;
  // What follows the session in the card above (today's, or the one planned next).
  const upNext = (schedule?.planned ?? []).filter((x) => x.dayId !== today?.id).slice(0, 3);
  const dayLabel = (iso: string) => (iso === todayIso ? "Today" : new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }));

  const sections = sectionLayout(TRAIN_SECTIONS, parseLayoutPrefs(profile.layout_prefs).train);
  const tools = [
    { href: "/train/templates", icon: BookmarkCheck, label: "My workouts" },
    { href: "/train/workout?blank=1", icon: Plus, label: "Empty workout" },
    { href: "/train/recovery", icon: HeartPulse, label: "Recovery" },
    { href: "/train/review", icon: Activity, label: canReview ? "Training review" : "Training review (Pro)" },
  ];

  // One tile for each place in training, in the member's order (You → Customize).
  const places: Record<Exclude<TrainSection, "tools">, { href: string; icon: typeof Dumbbell; label: string; detail: string }> = {
    programs: { href: "/train/programs", icon: BarChart3, label: "Program library", detail: canBuild ? "Find a plan" : "Free starter and Pro plans" },
    build: { href: "/train/build", icon: Wand2, label: "Build my program", detail: canBuild ? "Made around you" : "Pro" },
    exercises: { href: "/train/exercises", icon: Dumbbell, label: "Exercise library", detail: "Demonstrations" },
    history: { href: "/train/history", icon: History, label: "Workout history", detail: "Sessions you logged" },
    records: { href: "/progress/overview#records", icon: Trophy, label: "Personal records", detail: "Your bests" },
    run: { href: "/run", icon: Footprints, label: "Run & walk", detail: "GPS and manual" },
    calendar: { href: "/calendar", icon: CalendarDays, label: "Training calendar", detail: "Plan the week" },
  };

  return (
    <div className="space-y-4">
      <MainHeader title="Train" />

      {schedule && schedule.missed.missed.length > 0 && (
        <MissedSessionsCard
          view={{
            missed: schedule.missed.missed.map((m) => ({ dayId: m.dayId, name: m.name, wasDue: m.wasDue })),
            resume: schedule.missed.resumeAt ? { name: schedule.missed.resumeAt.name, date: schedule.missed.resumeAt.date } : null,
            canSkip: schedule.missed.canSkip,
          }}
          today={todayIso}
          canReschedule={hasFeature(plan, "advanced_calendar")}
          startHref={startHref}
        />
      )}

      <section aria-labelledby="today-title" className="card-tone overflow-hidden rounded-2xl">
        <div className="px-4 pt-4">
          <h2 id="today-title" className="t-label !text-tone-text">
            Today&apos;s workout
          </h2>
        </div>
        {today ? (
          <>
            <div className="flex items-center gap-3 px-4 py-3">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-tone/12 text-tone-text">
                <Dumbbell className="size-6" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-lg font-semibold">{today.name}</span>
                <span className="block text-sm text-muted-foreground">
                  {[today.estimated_minutes ? `${today.estimated_minutes} min` : null, `${today.exercises.length} exercise${today.exercises.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}
                </span>
              </span>
            </div>
            <div className="px-4">
              <TodayWorkoutAction userId={user.id} startHref={startHref} serverInProgress={(inProgressRes.data?.name as string | undefined) ?? null} {...(plannedLater ? { startLabel: "Start workout early" } : {})} />
              {plannedLater && (
                <p className="pt-2 text-center text-sm text-muted-foreground">
                  Planned for {plannedLabel}
                  {plannedLater.moved ? " (moved)" : ""} ·{" "}
                  <Link href={`/calendar?day=${plannedLater.date}`} className="inline-flex min-h-11 items-center rounded-lg px-3 font-semibold text-tone-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-gold-highlight">
                    Open calendar
                  </Link>
                </p>
              )}
            </div>
            <details className="group mt-2 border-t border-border">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                <span>{today.exercises.length} exercises in this session</span>
                <ChevronDown className="size-5 text-tone-text transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <ul className="divide-y divide-border border-t border-border" aria-label="Exercises">
                {today.exercises.map((e, i) => (
                  <li key={e.id}>
                    <Link href={`/train/exercises/${e.exercise.slug}`} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-elevated/50">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-elevated text-sm font-semibold tabular-nums text-muted-foreground" aria-hidden>
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{e.exercise.name}</span>
                        <span className="block text-sm text-muted-foreground">
                          {e.sets} {e.sets === 1 ? "set" : "sets"} × {e.reps ? `${e.reps} reps` : e.duration_seconds ? formatDuration(e.duration_seconds) : "—"}
                        </span>
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-tone-text" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          </>
        ) : (
          <div className="p-4 pt-2">
            <p className="text-sm text-muted-foreground">
              {active ? "You've finished this program. Choose your next one, or log a free workout." : canBuild ? "No active program. Build one around your goals, start one from the library, or log a free workout." : "No active program. Rebuild your free starter program from your answers, or log a free workout."}
            </p>
            <div className="mt-3 space-y-2">
              <TodayWorkoutAction userId={user.id} startHref={startHref} serverInProgress={(inProgressRes.data?.name as string | undefined) ?? null} />
              {/* The builder and the library are Pro; Free members rebuild their free starter program instead. */}
              <div className="grid grid-cols-2 gap-2">
                <Button asChild variant={canBuild ? "default" : "secondary"}>
                  {canBuild ? <Link href="/train/build">Build my program</Link> : <Link href="/profile/preferences" data-testid="rebuild-starter">Rebuild starter program</Link>}
                </Button>
                <Button asChild variant="secondary">
                  <Link href="/train/programs">{canBuild ? "Browse programs" : "Programs (Pro)"}</Link>
                </Button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* The active program on its own: where the member stands and what comes next. */}
      {active && progress && (
        <section aria-labelledby="program-title" className={`${card} p-4`} data-testid="active-program">
          <h2 id="program-title" className="t-label">
            Active program
          </h2>
          <Link href={`/train/programs/${active.programSlug}`} className="mt-1 flex min-h-11 items-center gap-2 hover:underline">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-lg font-semibold">{active.programName}</span>
              <span className="block text-sm text-muted-foreground">
                {today ? `Week ${active.currentWeek} of ${active.durationWeeks} · Day ${active.currentDay} of ${active.daysPerWeek}` : `Week ${active.durationWeeks} of ${active.durationWeeks} · finished`}
                {active.isDeload ? " · Deload" : ""}
              </span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-tone-text" aria-hidden />
          </Link>
          <ProgressBar className="mt-2" value={progress.percent} label="Program progress" />
          <p className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
            <span className="font-semibold tabular-nums" data-testid="program-percent">
              {progress.percent}% complete
            </span>
            {sessionsDone !== null && (
              <span className="text-muted-foreground" data-testid="program-sessions">
                {sessionsDone} of {progress.sessionsTotal} sessions logged
              </span>
            )}
          </p>
          {upNext.length > 0 && (
            <div className="mt-3 border-t border-border pt-3">
              <h3 className="t-eyebrow text-muted-foreground">Up next</h3>
              <ol className="mt-1" aria-label="Upcoming sessions">
                {upNext.map((x) => (
                  <li key={x.dayId} className="flex min-h-9 items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-medium">{x.name}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {dayLabel(x.date)}
                      {x.moved ? " (moved)" : ""}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-x-2">
            <Link href="/calendar" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-tone-text hover:underline">
              <CalendarDays className="size-4" aria-hidden /> Calendar
            </Link>
            {today && (
              <ActionButton action={pauseActiveProgramAction} fields={{}} variant="ghost" size="sm" className="ml-auto" confirmMessage="Pause this program? You can resume it from Programs.">
                <Pause aria-hidden /> Pause program
              </ActionButton>
            )}
          </div>
        </section>
      )}

      {/* Each place in training as its own tile, in the member's order (You → Customize); a hidden one is still one
          tap away in Search. */}
      {sections.some((x) => x !== "tools") && (
        <nav aria-label="Training sections" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {sections
            .filter((x): x is Exclude<TrainSection, "tools"> => x !== "tools")
            .map((x, i, all) => {
              const t = places[x];
              // An odd tile out at the end takes the whole row on a phone rather than leaving a gap.
              const wide = i === all.length - 1 && all.length % 2 === 1;
              return (
                <Link key={x} href={t.href} className={cn(card, "flex min-h-14 items-center gap-2.5 px-3 py-2 hover:border-tone/60", wide && "col-span-2 lg:col-span-1")}>
                  <t.icon className="size-5 shrink-0 text-tone-text" aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{t.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{t.detail}</span>
                  </span>
                </Link>
              );
            })}
        </nav>
      )}
      {sections.includes("tools") && (
      <details className={`group ${card}`} data-testid="train-tools">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between px-4 text-body font-semibold [&::-webkit-details-marker]:hidden">
          <span>More training tools</span>
          <ChevronDown className="size-5 text-tone-text transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <nav aria-label="Training tools" className="grid grid-cols-2 gap-2 px-3 pb-3">
          {tools.map((t) => (
            <Link key={t.href} href={t.href} className="flex min-h-14 items-center gap-2.5 rounded-xl border border-border bg-elevated/50 px-3 py-2 text-body font-medium leading-tight hover:border-tone/60">
              <t.icon className="size-5 shrink-0 text-tone-text" aria-hidden />
              <span className="min-w-0 flex-1">{t.label}</span>
            </Link>
          ))}
        </nav>
      </details>
      )}
    </div>
  );
}
