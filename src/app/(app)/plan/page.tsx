import Link from "next/link";
import { Award, BookOpen, CalendarDays, ChevronRight, Dumbbell, Flame, Footprints, Home, LineChart, MessageCircleQuestion, NotebookPen, Play, Route, SlidersHorizontal, Sparkles } from "lucide-react";
import { LatinCross } from "@/components/icons/latin-cross";
import { PageHeader } from "@/components/common/page-header";
import { Notice } from "@/components/common/states";
import { BudgetBasisNotice } from "@/components/nutrition/budget-basis-notice";
import { Button } from "@/components/ui/button";
import { ACTIVITY_INFO, weeksToGoal } from "@/lib/domain/calorie-budget";
import { isoDateInTz } from "@/lib/domain/dates";
import { formatLongDate, goalDate, paceLabel } from "@/lib/domain/diary";
import { DIETS } from "@/lib/domain/diets";
import { EQUIPMENT_LABELS, GOAL_LABELS, SECONDARY_GOAL_LABELS, type Equipment, type ExperienceLevel, type SecondaryGoal } from "@/lib/domain/types";
import { formatWeight } from "@/lib/domain/units";
import { getServerSupabase } from "@/lib/supabase/server";
import { outageOnReadError, requireOnboardedUser } from "@/server/auth";
import { loadBudgetContext } from "@/server/services/nutrition-targets";
import { getActiveProgram } from "@/server/services/training";
import { memberAiAvailability } from "@/server/ai-release";

export const metadata = { title: "Your plan" };

const EXPERIENCE_PHRASE: Record<ExperienceLevel, string> = {
  new: "you're new to training",
  beginner: "you've trained for under a year",
  intermediate: "you've trained for 1–3 years",
  advanced: "you've trained for 3+ years",
};

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const sp = await searchParams;
  const isNew = sp.new === "1";
  const { user, profile } = await requireOnboardedUser();
  const supabase = await getServerSupabase();
  const units = profile.unit_system;
  const today = isoDateInTz(new Date(), profile.timezone);

  const [ctx, goalsRes, active, secondRes, aiRelease] = await Promise.all([
    loadBudgetContext(supabase, user.id),
    supabase.from("nutrition_goals").select("calories, protein_g, carbs_g, fat_g, water_ml, is_estimate").eq("user_id", user.id).maybeSingle(),
    getActiveProgram(supabase, user.id),
    supabase.from("onboarding_answers").select("secondary_goal, experience, days_per_week, session_minutes, equipment").eq("user_id", user.id).maybeSingle(),
    // "Narrow Gate Biblical AI" is listed only on the full Biblical AI release (flag, kill switch and live-AI rule).
    memberAiAvailability(user.id),
  ]).catch(outageOnReadError);
  const secondGoal = (secondRes.data?.secondary_goal as SecondaryGoal | null | undefined) ?? null;
  // Why this program: the answers it was built from, in the member's own terms.
  const a = secondRes.data as { experience?: ExperienceLevel | null; days_per_week?: number | null; session_minutes?: number | null; equipment?: Equipment[] | null } | null;
  const gear = a?.equipment ?? [];
  const gearText = !gear.length || (gear.length === 1 && gear[0] === "bodyweight") ? "no equipment" : gear.filter((g) => g !== "bodyweight").map((g) => EQUIPMENT_LABELS[g].toLowerCase()).join(", ");
  const why =
    ctx && a
      ? [
          `your main goal is ${GOAL_LABELS[ctx.goal].toLowerCase()}`,
          a.experience ? EXPERIENCE_PHRASE[a.experience] : null,
          a.days_per_week ? `you can train ${a.days_per_week} ${a.days_per_week === 1 ? "day" : "days"} a week${a.session_minutes ? ` for about ${a.session_minutes} minutes` : ""}` : null,
          `you have ${gearText}`,
        ]
          .filter(Boolean)
          .join(", ")
      : null;
  const goals = goalsRes.data as { calories: number; protein_g: number; carbs_g: number; fat_g: number; water_ml: number; is_estimate: boolean } | null;

  let program: { sessionMinutes: number; weekOne: { id: string; day_number: number; name: string; focus: string | null; estimated_minutes: number | null }[] } | null = null;
  if (active) {
    const [{ data: tp }, { data: week }] = await Promise.all([
      supabase.from("training_programs").select("session_minutes").eq("id", active.programId).maybeSingle(),
      supabase.from("program_weeks").select("id").eq("program_id", active.programId).eq("week_number", 1).maybeSingle(),
    ]);
    const { data: days } = week
      ? await supabase.from("program_days").select("id, day_number, name, focus, estimated_minutes").eq("week_id", week.id).order("day_number")
      : { data: [] };
    program = { sessionMinutes: (tp?.session_minutes as number) ?? 0, weekOne: (days ?? []) as NonNullable<typeof program>["weekOne"] };
  }

  const budget = ctx?.budget ?? null;
  const usesBudget = Boolean(budget && goals?.is_estimate);
  const effective = budget?.effectiveWeeklyChangeKg ?? 0;
  const weeks = ctx && budget ? weeksToGoal(ctx.weightKg, ctx.goalWeightKg, effective) : null;
  const startHref = active?.today ? `/train/workout?day=${active.today.id}&up=${active.userProgramId}` : "/train";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow={isNew ? "You're all set" : "Your plan"}
        title={isNew ? "Your plan is ready" : "Your plan"}
        description={
          ctx
            ? `Built from your answers, for your goal: ${GOAL_LABELS[ctx.goal]}.${secondGoal ? ` Also working toward: ${SECONDARY_GOAL_LABELS[secondGoal]} (noted; your program follows your main goal).` : ""} Rooted in faith. Built for strength.`
            : "Your training program and daily calorie budget."
        }
      />

      {/* The starting approach at a glance: what was chosen and what it led to, with one place to correct it. */}
      {ctx && (
        <section aria-labelledby="summary-title" className="rounded-2xl border border-border bg-card p-4 md:p-5" data-testid="plan-summary">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="summary-title" className="t-label">
              Your starting approach
            </h2>
            <Link href="/profile/preferences" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-gold-highlight hover:underline" data-testid="plan-review-answers">
              <SlidersHorizontal className="size-4" aria-hidden /> Review or change your answers
            </Link>
          </div>
          <dl className="mt-2 grid gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-elevated/40 p-3">
              <dt className="t-eyebrow text-muted-foreground">Goal</dt>
              <dd className="mt-1 text-body font-semibold">{GOAL_LABELS[ctx.goal]}</dd>
              {secondGoal && <dd className="text-sm text-muted-foreground">Also: {SECONDARY_GOAL_LABELS[secondGoal]}</dd>}
            </div>
            <div className="rounded-xl border border-border bg-elevated/40 p-3">
              <dt className="t-eyebrow text-muted-foreground">Training</dt>
              <dd className="mt-1 text-body font-semibold">{active ? `${active.daysPerWeek} ${active.daysPerWeek === 1 ? "day" : "days"} a week` : a?.days_per_week ? `${a.days_per_week} days a week` : "Not set"}</dd>
              <dd className="text-sm text-muted-foreground">{active ? active.programName : "No active program"}</dd>
            </div>
            <div className="rounded-xl border border-border bg-elevated/40 p-3">
              <dt className="t-eyebrow text-muted-foreground">Nutrition</dt>
              <dd className="mt-1 text-body font-semibold tabular-nums">{goals ? `${goals.calories.toLocaleString("en-US")} kcal a day` : "No targets yet"}</dd>
              {goals && (
                <dd className="text-sm tabular-nums text-muted-foreground">
                  P {goals.protein_g} g · C {goals.carbs_g} g · F {goals.fat_g} g{goals.is_estimate ? " (estimate)" : ""}
                </dd>
              )}
            </div>
          </dl>
          <p className="mt-3 text-sm text-muted-foreground" data-testid="plan-how-built">
            Your program comes from the app&apos;s program builder and your targets from a standard equation, both from the answers you gave. Neither is written by AI or reviewed by a professional.
          </p>
        </section>
      )}

      {/* The one thing to do next, above the fold: today's session, ready to start. */}
      {active?.today && (
        <section aria-labelledby="start-title" className="rounded-2xl border border-gold-muted bg-card p-5" data-testid="plan-start-today">
          <h2 id="start-title" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Today&apos;s workout
          </h2>
          <p className="mt-1 text-lg font-semibold">{active.today.name}</p>
          <p className="text-sm text-muted-foreground">
            {[
              `Week ${active.currentWeek} · Day ${active.currentDay} of ${active.daysPerWeek}`,
              active.today.estimated_minutes ? `~${active.today.estimated_minutes} min` : null,
              `${active.today.exercises.length} exercise${active.today.exercises.length === 1 ? "" : "s"}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {active.today.exercises[0] && <p className="mt-1 text-sm">First up: <strong>{active.today.exercises[0].exercise.name}</strong></p>}
          <Button asChild size="lg" className="mt-4 w-full">
            <Link href={startHref}>
              <Play aria-hidden /> Start Today&apos;s Workout
            </Link>
          </Button>
        </section>
      )}

      <section aria-labelledby="budget-title" className="bg-card-gradient rounded-2xl border border-gold-muted/60 p-5 md:p-6">
        <h2 id="budget-title" className="flex items-center gap-2 font-display text-xl font-bold uppercase">
          <Flame className="size-5 text-gold" aria-hidden /> Daily calorie budget
        </h2>
        {goals ? (
          <>
            <p className="mt-3 font-display text-5xl font-bold tabular-nums text-gold-highlight">
              {goals.calories.toLocaleString("en-US")} <span className="text-lg text-muted-foreground">kcal / day {goals.is_estimate ? "(estimate)" : "(your custom target)"}</span>
            </p>
            {budget && (
              <p className="mt-1 text-sm text-muted-foreground">
                Maintenance: about {budget.maintenance.toLocaleString("en-US")} kcal / day before workouts
                {ctx?.activity ? ` (${ACTIVITY_INFO[ctx.activity].label.toLowerCase()})` : ""}.
              </p>
            )}
            <BudgetBasisNotice budget={budget} className="mt-3" />
            <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
              {(
                [
                  ["Protein", goals.protein_g],
                  ["Carbs", goals.carbs_g],
                  ["Fat", goals.fat_g],
                ] as const
              ).map(([l, v]) => (
                <div key={l} className="rounded-xl border border-border bg-card p-3">
                  <dt className="text-xs uppercase tracking-widest text-muted-foreground">{l}</dt>
                  <dd className="font-display text-2xl font-bold tabular-nums">{v} g</dd>
                </div>
              ))}
            </dl>
            {ctx && budget && (
              <div className="mt-4 space-y-1 text-sm">
                <p>
                  <span className="font-semibold">Pace:</span> {paceLabel(ctx.effectiveRateKg ?? 0, units)}
                  {ctx.goalWeightKg ? ` · goal weight ${formatWeight(ctx.goalWeightKg, units)}` : ""}
                </p>
                {usesBudget &&
                  (effective === 0 || ctx.effectiveRateKg === 0 ? (
                    <p className="text-muted-foreground">Your budget is set to maintain your current weight ({formatWeight(ctx.weightKg, units)}).</p>
                  ) : weeks != null && weeks > 0 ? (
                    <p className="text-muted-foreground">
                      Estimated goal date: <span className="font-semibold text-foreground">{formatLongDate(goalDate(today, weeks))}</span> (about {weeks} weeks at this pace).
                    </p>
                  ) : ctx.goalWeightKg ? null : (
                    <p className="text-muted-foreground">Add a goal weight in the Nutrition tab to see an estimated goal date.</p>
                  ))}
                {usesBudget && budget.floored && (
                  <Notice tone="warning">
                    We raised your budget to {goals.calories.toLocaleString("en-US")} kcal, the lowest we suggest without medical supervision.{" "}
                    {effective < 0
                      ? `At this budget you'd lose about ${formatWeight(Math.abs(effective), units)} per week, slower than the pace you picked.`
                      : "At this budget you'd roughly maintain your weight."}
                  </Notice>
                )}
              </div>
            )}
            <p className="mt-4 text-xs text-muted-foreground">
              Calories are an estimate (Mifflin-St Jeor equation and your activity level), not medical or dietary advice. Logged workouts add calories back on
              the day. If you&apos;re pregnant, have a medical condition or a history of disordered eating, check with your doctor or a registered dietitian.
              {ctx ? ` Diet style: ${DIETS[ctx.diet].name}.` : ""}
            </p>
          </>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">No calorie budget yet. Log your bodyweight in Progress, then set targets in the Nutrition tab.</p>
        )}
      </section>

      <section aria-labelledby="program-title" className="rounded-2xl border border-border bg-card p-5 md:p-6">
        <h2 id="program-title" className="flex items-center gap-2 font-display text-xl font-bold uppercase">
          <Dumbbell className="size-5 text-gold" aria-hidden /> Your training program
        </h2>
        {active && program ? (
          <>
            <p className="mt-3 font-display text-2xl font-semibold uppercase">{active.programName}</p>
            <p className="text-sm text-muted-foreground">
              {active.durationWeeks} weeks × {active.daysPerWeek} days/week × {program.sessionMinutes} min
            </p>
            {why && (
              <p className="mt-2 rounded-xl border border-gold-muted/50 bg-gold/5 px-3 py-2 text-sm" data-testid="program-why">
                <span className="font-semibold text-gold-highlight">Why this program: </span>
                because {why}. Change your goals or equipment any time in the You tab; your workout history stays.
              </p>
            )}
            {program.weekOne.length > 0 && (
              <>
                <h3 className="mt-4 flex items-center gap-2 text-sm font-semibold">
                  <CalendarDays className="size-4 text-gold" aria-hidden /> Week 1
                </h3>
                <ol className="mt-2 space-y-2">
                  {program.weekOne.map((d) => (
                    <li key={d.id} className="flex items-start justify-between gap-3 rounded-xl border border-border bg-elevated/40 px-3 py-2 text-sm">
                      <span>
                        <span className="font-semibold">
                          Day {d.day_number}: {d.name}
                        </span>
                        {d.focus && <span className="block text-xs text-muted-foreground">{d.focus}</span>}
                      </span>
                      {d.estimated_minutes ? <span className="shrink-0 text-xs tabular-nums text-muted-foreground">~{d.estimated_minutes} min</span> : null}
                    </li>
                  ))}
                </ol>
              </>
            )}
          </>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">You don&apos;t have an active program. Build one from Train.</p>
        )}
      </section>

      {/* Where progress shows up, and what the Faith tab holds: the two things a new member hasn't seen yet. */}
      <section aria-labelledby="track-title" className="rounded-2xl border border-border bg-card p-4 md:p-5" data-testid="plan-progress-tools">
        <h2 id="track-title" className="flex items-center gap-2 font-display text-xl font-bold uppercase">
          <LineChart className="size-5 text-gold" aria-hidden /> Track your progress
        </h2>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {[
            { href: "/progress", icon: LineChart, title: "My Progress", body: "Bodyweight, lifts, volume and consistency over time." },
            { href: "/progress/overview#records", icon: Dumbbell, title: "Personal records", body: "Your best lifts, kept as you log." },
            { href: "/progress/badges", icon: Award, title: "Badges", body: "Milestones for workouts, food logging and days in the Word." },
            { href: "/run", icon: Footprints, title: "Runs and walks", body: "Distance, pace and history." },
          ].map((t) => (
            <li key={t.href}>
              <Link href={t.href} className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-elevated/40 px-3 py-2 hover:border-gold-muted">
                <t.icon className="size-5 shrink-0 text-gold" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold">{t.title}</span>
                  <span className="block text-sm text-muted-foreground">{t.body}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-gold" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="faith-title" className="rounded-2xl border border-border bg-card p-4 md:p-5" data-testid="plan-faith-resources">
        <h2 id="faith-title" className="flex items-center gap-2 font-display text-xl font-bold uppercase">
          <LatinCross className="size-5 text-gold" aria-hidden /> Grow in faith
        </h2>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {[
            { href: "/faith", icon: Sparkles, title: "Today's verse and devotional", body: "A short reading for each day." },
            { href: "/faith/bible", icon: BookOpen, title: "The Bible", body: "The Berean Standard Bible, with your place kept." },
            { href: "/faith/journey", icon: Route, title: "Reading journeys", body: "Guided plans, a day at a time." },
            { href: "/faith/journal", icon: NotebookPen, title: "Prayer journal", body: "Private to you." },
            ...(aiRelease.biblical ? [{ href: "/faith/biblical-ai", icon: MessageCircleQuestion, title: "Narrow Gate Biblical AI", body: "Ask questions about Scripture." }] : []),
          ].map((t) => (
            <li key={t.href}>
              <Link href={t.href} className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-elevated/40 px-3 py-2 hover:border-gold-muted">
                <t.icon className="size-5 shrink-0 text-gold" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold">{t.title}</span>
                  <span className="block text-sm text-muted-foreground">{t.body}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-gold" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-muted-foreground">Nothing here is required to train. Reminders stay off until you choose them in You, then Notifications.</p>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row">
        {!active?.today && (
          <Button asChild size="lg" className="sm:flex-1">
            <Link href="/train/build">
              <Dumbbell aria-hidden /> Build a program
            </Link>
          </Button>
        )}
        <Button asChild size="lg" variant={active?.today ? "secondary" : "outline"} className="sm:flex-1">
          <Link href={isNew ? "/home?welcome=1" : "/home"}>
            <Home aria-hidden /> Go to Home
          </Link>
        </Button>
      </div>
    </div>
  );
}
