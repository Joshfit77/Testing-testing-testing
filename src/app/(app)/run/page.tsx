import Link from "next/link";
import { ChevronRight, Footprints, LocateFixed, Medal, PenLine, Route } from "lucide-react";
import { EmptyState } from "@/components/common/states";
import { ActivityForm } from "@/components/run/activity-form";
import { BarSeriesChart, LineSeriesChart } from "@/components/charts/charts";
import { RunningGoals, type GoalView } from "@/components/run/running-goals";
import { distanceGoalProgress, isRunDay, raceGoalProgress, weeklyDistanceSeries, type RunGoalKind } from "@/lib/domain/run-session";
import { getActiveProgramRef } from "@/server/coach/snapshot";
import { ActivityListItem, WeekTotalsLine } from "@/components/run/activity-summary-ui";
import { parseRunTab, RunTabs } from "@/components/run/run-tabs";
import { MainHeader } from "@/components/shell/main-header";
import { BackLink } from "@/components/platform/back-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  distanceUnitFor,
  formatDistance,
  formatPace,
  fromMeters,
  isEligibleForDistance,
  localToUtcIso,
  paceSecondsPer,
  personalBests,
  totalsForWeek,
  utcToLocalParts,
  weeklyTotals,
  type DistanceUnit,
} from "@/lib/domain/activities";
import { averageRunPace, longestRun, runDashboard, type PeriodSummary } from "@/lib/domain/run-dashboard";
import { addDays, isoDateInTz, startOfWeek } from "@/lib/domain/dates";
import { formatDuration } from "@/lib/domain/units";
import { getServerSupabase } from "@/lib/supabase/server";
import { hasFeature } from "@/lib/domain/plans";
import { getUserPlan, requireOnboardedUser } from "@/server/auth";
import { getNativePlatform } from "@/server/native";
import { listActivities, listRunsForRecords } from "@/server/services/activities";
import { loadMilestoneActivities } from "@/server/services/exercise-history";
import { activityMilestone } from "@/lib/domain/exercise-milestones";
import { ExerciseMilestoneCard } from "@/components/train/exercise-milestone";
import { programDays } from "@/server/services/training";

export const metadata = { title: "Run" };

/** Running programs in the library (linked, never duplicated). Start one, then record its runs with GPS from here. */
const RUN_PROGRAMS = [
  { slug: "walk-to-run-beginner", blurb: "Brisk walking with short jogs, to a 20-minute jog in 6 weeks." },
  { slug: "beginner-run-walk-5k-10-week", blurb: "Run/walk intervals for beginners, to 30 minutes of running in 10 weeks." },
  { slug: "5k-training", blurb: "8 weeks to your best 5K: easy runs, one quality session, a taper." },
  { slug: "10k-training", blurb: "10 weeks, four runs a week, threshold work and a taper." },
  { slug: "half-marathon-base-80-20", blurb: "12 weeks of mostly easy running with one quality session." },
];

/** History pages cover this many weeks, so every week's totals are complete. */
const HISTORY_WEEKS = 12;
/** How many activities the dashboard lists before the link to the full history. */
const RECENT_COUNT = 5;

export default async function RunPage({ searchParams }: { searchParams: Promise<{ tab?: string; before?: string }> }) {
  const { tab: tabParam, before } = await searchParams;
  const tab = parseRunTab(tabParam);
  const { user, profile } = await requireOnboardedUser();
  const supabase = await getServerSupabase();
  const tz = profile.timezone || "UTC";
  const unit = distanceUnitFor(profile.unit_system);
  const today = isoDateInTz(new Date(), tz);
  const thisWeek = startOfWeek(today);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <BackLink href="/train">Train</BackLink>
      <MainHeader title="Run" subtitle="Runs and walks, outdoors or on the treadmill." />
      <RunTabs active={tab} />
      {tab === "outdoor" && <OutdoorTab userId={user.id} supabase={supabase} />}
      {tab === "log" && <LogTab today={today} unit={unit} tz={tz} />}
      {tab === "history" && <HistoryTab userId={user.id} tz={tz} unit={unit} thisWeek={thisWeek} before={before} supabase={supabase} />}
      {tab !== "history" && <Overview userId={user.id} tz={tz} unit={unit} thisWeek={thisWeek} today={today} supabase={supabase} />}
    </div>
  );
}

/** Today's day of the member's active program, when it's a running day they can record as a guided run. */
async function todaysGuidedRun(supabase: Supa, userId: string): Promise<{ href: string; dayName: string; programName: string } | null> {
  const ref = await getActiveProgramRef(supabase, userId);
  if (!ref) return null;
  const today = (await programDays(supabase, ref.programId, { week: ref.currentWeek })).find((d) => d.dayNumber === ref.currentDay);
  if (!today) return null;
  const { data: day } = await supabase.from("program_days").select("id, name, program_exercises(sets, duration_seconds, exercise:exercises(slug))").eq("id", today.id).maybeSingle();
  if (!day) return null;
  const ex = ((day.program_exercises ?? []) as unknown as { duration_seconds: number | null; exercise: { slug: string } | null }[]).map((e) => ({ slug: e.exercise?.slug ?? "", seconds: e.duration_seconds }));
  if (!isRunDay(ex)) return null;
  return { href: `/run/record?day=${day.id as string}&up=${ref.userProgramId}`, dayName: day.name as string, programName: ref.name };
}

async function OutdoorTab({ userId, supabase }: { userId: string; supabase: Supa }) {
  const [guided, plan, native] = await Promise.all([todaysGuidedRun(supabase, userId).catch(() => null), getUserPlan(userId), getNativePlatform()]);
  // Live GPS recording is Pro All Access; manual logging stays free.
  const gps = hasFeature(plan, "live_gps");
  const proTag = gps ? null : <span className="ml-auto rounded-full bg-black/25 px-2 py-0.5 text-[0.65rem] font-bold tracking-wider">PRO</span>;
  return (
    <div className="space-y-3" data-testid="run-start">
      {guided && (
        <Link href={guided.href} className="flex items-center gap-3 rounded-2xl border border-steel/60 bg-card-gradient p-4 hover:border-steel" data-testid="guided-run-card">
          <LocateFixed className="size-6 shrink-0 text-steel-foreground" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Today: {guided.dayName}</span>
            <span className="block text-sm text-muted-foreground">{guided.programName} · guided with GPS, run/walk cues and splits</span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-steel-foreground" aria-hidden />
        </Link>
      )}
      {/* The labels wrap (buttons default to one line): "Outdoor walk" with the PRO tag is wider than half a phone. */}
      <div className="grid grid-cols-2 gap-2">
        <Button asChild size="lg" className="h-auto min-w-0 flex-col items-start gap-0.5 whitespace-normal py-4 text-left">
          <Link href="/run/record?kind=run">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-display text-lg uppercase">
              <LocateFixed aria-hidden /> Outdoor run {proTag}
            </span>
            <span className="text-xs font-normal opacity-80">GPS distance, pace, splits</span>
          </Link>
        </Button>
        <Button asChild size="lg" variant="secondary" className="h-auto min-w-0 flex-col items-start gap-0.5 whitespace-normal py-4 text-left">
          <Link href="/run/record?kind=walk">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-display text-lg uppercase">
              <Footprints aria-hidden /> Outdoor walk {proTag}
            </span>
            <span className="text-xs font-normal opacity-80">GPS distance and route</span>
          </Link>
        </Button>
      </div>
      {/* The third way to start, free on every plan: a treadmill session or a run timed by hand. */}
      <Link
        href="/run?tab=log"
        className="flex min-h-14 items-center gap-3 rounded-2xl border border-border bg-card px-4 py-2 hover:border-gold-muted"
        data-testid="run-start-manual"
      >
        <PenLine className="size-5 shrink-0 text-steel-foreground" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Treadmill or manual entry</span>
          <span className="block text-xs text-muted-foreground">Log a run or walk manually{gps ? "" : ": free on every plan"}</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-steel-foreground" aria-hidden />
      </Link>
      <p className="text-xs text-muted-foreground" data-testid="run-privacy-note">
        {gps ? null : "Live GPS recording is included with Pro All Access. "}
        Location is used only while you record, and your routes are private to you.{" "}
        {native
          ? "The app is built to keep recording with the screen locked."
          : "In a browser, keep the screen open while you record: browsers stop sharing location when the screen locks."}
      </p>
    </div>
  );
}

function LogTab({ today, unit, tz }: { today: string; unit: DistanceUnit; tz: string }) {
  const now = utcToLocalParts(new Date().toISOString(), tz);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Log a run or walk</CardTitle>
        <p className="text-sm text-muted-foreground">For treadmill sessions or runs you timed yourself. Manual entries never show a map or route.</p>
      </CardHeader>
      <CardContent>
        <ActivityForm
          mode="create"
          today={today}
          initial={{
            // A fresh stable id per form render: a repeated submit saves the activity once.
            id: crypto.randomUUID(),
            kind: "run",
            source: "manual",
            date: now.date,
            time: now.time,
            distance: "",
            unit,
            duration: "",
            moving: "",
            effort: "",
            notes: "",
          }}
        />
      </CardContent>
    </Card>
  );
}

type Supa = Awaited<ReturnType<typeof getServerSupabase>>;

async function Overview({ userId, tz, unit, thisWeek, today, supabase }: { userId: string; tz: string; unit: DistanceUnit; thisWeek: string; today: string; supabase: Supa }) {
  const since = localToUtcIso(addDays(thisWeek, -1), "00:00", tz) ?? `${addDays(thisWeek, -1)}T00:00:00Z`;
  const chartStart = addDays(thisWeek, -7 * 11);
  const chartSince = localToUtcIso(chartStart, "00:00", tz) ?? `${chartStart}T00:00:00Z`;
  const [recent, runs, { data: programs }, twelveWeeks, { data: goalRows }, distanceActs, latest] = await Promise.all([
    listActivities(supabase, userId, { since }),
    listRunsForRecords(supabase, userId),
    supabase.from("training_programs").select("slug, name, tier").eq("is_published", true).in("slug", RUN_PROGRAMS.map((p) => p.slug)),
    listActivities(supabase, userId, { since: chartSince, limit: 1000 }),
    supabase.from("running_goals").select("id, kind, distance_m, target_s, created_at").eq("user_id", userId).is("archived_at", null).order("created_at"),
    // Every run and walk with a distance, GPS, treadmill or by hand, Free and Pro alike: the distance milestones.
    loadMilestoneActivities(supabase, userId),
    // The last few activities, whenever they were (a member back after three months still sees their last run).
    listActivities(supabase, userId, { limit: RECENT_COUNT }),
  ]);
  const units = unit === "mi" ? "imperial" : "metric";
  const runMilestone = activityMilestone(distanceActs, "run", units);
  const walkMilestone = activityMilestone(distanceActs, "walk", units);
  const week = totalsForWeek(recent, tz, thisWeek);
  const bests = personalBests(runs);
  const longest = longestRun(runs);
  // This week and this month: distance, number of activities, time and average running pace (run-dashboard.ts). The
  // twelve weeks loaded for the charts always reach back past the 1st of the month.
  const summary = runDashboard(twelveWeeks, tz, today);
  // Weekly distance and average run pace over the last 12 weeks (empty weeks included).
  const weekStarts = Array.from({ length: 12 }, (_, i) => addDays(chartStart, i * 7));
  const totals = weeklyTotals(twelveWeeks, tz);
  const distanceSeries = weeklyDistanceSeries(
    totals.map((w) => ({ weekStart: w.weekStart, distanceM: w.run.distanceM + w.walk.distanceM })),
    weekStarts,
  ).map((w) => ({ date: w.weekStart, distance: Math.round(fromMeters(w.distanceM, unit) * 10) / 10 }));
  const paceSeries = weekStarts.map((w) => {
    const t = totals.find((x) => x.weekStart === w)?.run;
    const pace = t && t.distanceM > 0 ? paceSecondsPer(t.distanceM, t.movingS, unit) : null;
    return { date: w, pace: pace ? Math.round((pace / 60) * 100) / 100 : null };
  });
  // Goals: this week's / month's distance, or the best qualifying time for a target-time goal.
  const monthDistance = summary.month.distanceM;
  const weekDistance = week.run.distanceM + week.walk.distanceM;
  const goals: GoalView[] = ((goalRows ?? []) as { id: string; kind: RunGoalKind; distance_m: number | string; target_s: number | null }[]).map((g) => {
    const meters = Number(g.distance_m);
    if (g.kind === "race_time") {
      const eligible = runs.filter((r) => isEligibleForDistance(r, meters));
      const best = eligible.length ? Math.min(...eligible.map((r) => r.moving_s)) : null;
      const prog = raceGoalProgress({ target_s: g.target_s, distance_m: meters }, best, unit);
      const label = meters === 5000 ? "5K" : meters === 10000 ? "10K" : meters > 21000 && meters < 21200 ? "Half marathon" : formatDistance(meters, unit);
      return {
        id: g.id,
        title: `${label} in ${formatDuration(g.target_s ?? 0)}`,
        detail: best == null ? `No ${label} run yet. Target pace ${formatPace(prog.targetPace, unit)}.` : prog.met ? `Done: your best is ${formatDuration(best)}.` : `Best ${formatDuration(best)} · ${formatDuration(prog.gapS ?? 0)} to go · target pace ${formatPace(prog.targetPace, unit)}`,
        pct: null,
        met: prog.met,
      };
    }
    const covered = g.kind === "weekly_distance" ? weekDistance : monthDistance;
    const prog = distanceGoalProgress({ distance_m: meters }, covered);
    return {
      id: g.id,
      title: `${formatDistance(meters, unit)} ${g.kind === "weekly_distance" ? "a week" : "a month"}`,
      detail: `${formatDistance(covered, unit)} so far this ${g.kind === "weekly_distance" ? "week" : "month"}${prog.met ? " — goal met" : ` · ${formatDistance(prog.remainingM, unit)} to go`}`,
      pct: prog.pct,
      met: prog.met,
    };
  });
  const programBySlug = new Map((programs ?? []).map((p) => [p.slug as string, p as { slug: string; name: string; tier: string }]));

  const heading = "t-eyebrow text-steel-foreground";
  const plans = (
    <section aria-labelledby="run-plans" className="space-y-2">
      <h2 id="run-plans" className={heading}>
        Plans
      </h2>
      <ul className="space-y-2">
        {RUN_PROGRAMS.filter((p) => programBySlug.has(p.slug)).map((p) => {
          const prog = programBySlug.get(p.slug)!;
          return (
            <li key={p.slug}>
              <Link href={`/train/programs/${p.slug}`} className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 hover:border-gold-muted">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {prog.name} {prog.tier !== "free" && <Badge variant="secondary">Pro</Badge>}
                  </p>
                  <p className="text-xs text-muted-foreground">{p.blurb}</p>
                </div>
                <ChevronRight className="size-4 shrink-0 text-steel-foreground" aria-hidden />
              </Link>
            </li>
          );
        })}
        <li>
          <Link href="/train/build?type=cardio" className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 hover:border-gold-muted">
            <div className="min-w-0">
              <p className="font-semibold">Build a cardio plan around your goal</p>
              <p className="text-xs text-muted-foreground">Pick a goal such as your first 5K or 10K and your schedule.</p>
            </div>
            <ChevronRight className="size-4 shrink-0 text-steel-foreground" aria-hidden />
          </Link>
        </li>
      </ul>
    </section>
  );

  return (
    <>
      <section aria-labelledby="run-summary" className="space-y-2">
        <h2 id="run-summary" className="sr-only">
          This week and this month
        </h2>
        <Card>
          <CardContent className="space-y-3 pt-4">
            <PeriodTable week={summary.week} month={summary.month} unit={unit} />
            <WeekTotalsLine totals={week} unit={unit} testId="run-this-week" />
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="run-records-title" className="space-y-2">
        <h2 id="run-records-title" className={heading}>
          Personal records
        </h2>
        <Card>
          <CardContent className="space-y-3 pt-4">
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="run-records">
              {bests.map((b) => (
                <li key={b.distance} className="rounded-xl bg-elevated px-3 py-2 text-center">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">{b.label}</p>
                  {b.best ? (
                    <Link href={`/run/activities/${b.best.activityId}`} className="flex min-h-11 items-center justify-center font-display text-lg font-bold tabular-nums hover:text-gold-highlight">
                      {formatDuration(b.best.movingS)}
                    </Link>
                  ) : (
                    <p className="flex min-h-11 items-center justify-center font-display text-lg font-bold text-muted-foreground">
                      <span aria-hidden>—</span>
                      <span className="sr-only">No run of this distance yet</span>
                    </p>
                  )}
                  {b.best && <p className="text-xs text-muted-foreground">{b.best.selfReported ? "Self-reported" : "GPS"}</p>}
                </li>
              ))}
              <li className="rounded-xl bg-elevated px-3 py-2 text-center" data-testid="run-record-longest">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">Longest run</p>
                {longest ? (
                  <Link href={`/run/activities/${longest.activityId}`} className="flex min-h-11 items-center justify-center font-display text-lg font-bold tabular-nums hover:text-gold-highlight">
                    {formatDistance(longest.distanceM, unit)}
                  </Link>
                ) : (
                  <p className="flex min-h-11 items-center justify-center font-display text-lg font-bold text-muted-foreground">
                    <span aria-hidden>—</span>
                    <span className="sr-only">No run with a distance yet</span>
                  </p>
                )}
                {longest && <p className="text-xs text-muted-foreground">{longest.selfReported ? "Self-reported" : "GPS"}</p>}
              </li>
            </ul>
            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <Medal className="mt-0.5 size-3.5 shrink-0 text-steel-foreground" aria-hidden />
              Best moving time from a run of that distance (up to 3% longer). Manual and treadmill times are self-reported, not measured by the app.
            </p>
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="run-recent" className="space-y-2" data-testid="run-recent">
        <div className="flex items-center justify-between gap-2">
          <h2 id="run-recent" className={heading}>
            Recent activities
          </h2>
          <Link href="/run?tab=history" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-gold-highlight underline-offset-4 hover:underline">
            Full history <ChevronRight className="size-4" aria-hidden />
          </Link>
        </div>
        {latest.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-card/50 px-4 py-5 text-sm text-muted-foreground">
            No runs or walks yet. Start one above, or log one by hand, and it will appear here.
          </p>
        ) : (
          <ul className="space-y-2">
            {latest.map((a) => (
              <li key={a.id}>
                <ActivityListItem a={a} unit={unit} timeZone={tz} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="run-goal-list" className="space-y-2">
        <h2 id="run-goal-list" className={heading}>
          Goals
        </h2>
        <Card>
          <CardContent className="pt-5">
            <RunningGoals goals={goals} unit={unit} />
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="run-progress" className="space-y-2">
        <h2 id="run-progress" className={heading}>
          Progress
        </h2>
        <BarSeriesChart
          title="Weekly distance"
          description={`Runs and walks, last 12 weeks (${unit})`}
          data={distanceSeries}
          xKey="date"
          xFormat="date"
          decimals={1}
          valueSuffix={` ${unit}`}
          series={[{ key: "distance", label: "Distance" }]}
          emptyMessage="Record or log a run or walk to start the chart."
        />
        <LineSeriesChart
          title="Average run pace"
          description={`Minutes per ${unit}, by week (lower is faster)`}
          data={paceSeries}
          xKey="date"
          xFormat="date"
          decimals={2}
          valueSuffix={` min/${unit}`}
          series={[{ key: "pace", label: "Pace" }]}
          connectNulls={false}
          emptyMessage="Pace shows once you have runs with a distance."
        />
      </section>

      <section aria-labelledby="run-milestones" className="space-y-2" data-testid="run-milestones">
        <h2 id="run-milestones" className={heading}>
          Milestones
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <ExerciseMilestoneCard milestone={runMilestone} name="Run" timeZone={tz} title="Next run milestone" testId="run-milestone" />
          <ExerciseMilestoneCard milestone={walkMilestone} name="Walk" timeZone={tz} title="Next walk milestone" testId="walk-milestone" />
        </div>
      </section>

      {plans}
    </>
  );
}

/**
 * This week beside this month: distance, how many activities, time and average running pace. A real table, so a
 * screen reader hears "This week, distance, 12.40 miles". Pace is runs only (walks would make it meaningless).
 */
function PeriodTable({ week, month, unit }: { week: PeriodSummary; month: PeriodSummary; unit: DistanceUnit }) {
  const breakdown = (p: PeriodSummary) => (p.count === 0 ? null : `${p.runs} ${p.runs === 1 ? "run" : "runs"}, ${p.walks} ${p.walks === 1 ? "walk" : "walks"}`);
  const rows: { key: string; label: string; cell: (p: PeriodSummary) => { value: string; note?: string | null } }[] = [
    { key: "distance", label: "Distance", cell: (p) => ({ value: formatDistance(p.distanceM, unit) }) },
    { key: "count", label: "Activities", cell: (p) => ({ value: String(p.count), note: breakdown(p) }) },
    { key: "time", label: "Time", cell: (p) => ({ value: p.movingS > 0 ? formatDuration(p.movingS) : "0:00" }) },
    { key: "pace", label: "Avg run pace", cell: (p) => ({ value: formatPace(averageRunPace(p, unit), unit) }) },
  ];
  return (
    <table className="w-full table-fixed border-collapse text-left" data-testid="run-periods">
      <caption className="sr-only">Runs and walks this week (from Monday) and this month. Time is moving time. Average pace is for runs only.</caption>
      <thead>
        <tr className="text-xs uppercase tracking-wider text-muted-foreground">
          <td className="w-[34%] pb-1" />
          <th scope="col" className="pb-1 font-semibold text-steel-foreground">
            This week
          </th>
          <th scope="col" className="pb-1 font-semibold">
            This month
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className="border-t border-border/60 align-top">
            <th scope="row" className="py-2 pr-2 text-sm font-medium text-muted-foreground">
              {r.label}
            </th>
            {([["week", week], ["month", month]] as const).map(([id, p]) => {
              const c = r.cell(p);
              return (
                <td key={id} className="py-2 pr-1">
                  <span className={`block font-display text-lg font-bold leading-tight tabular-nums ${id === "week" ? "text-foreground" : "text-foreground/85"}`} data-testid={`run-${id}-${r.key}`}>
                    {c.value === "—" ? (
                      <>
                        <span aria-hidden>—</span>
                        <span className="sr-only">None yet</span>
                      </>
                    ) : (
                      c.value
                    )}
                  </span>
                  {c.note && <span className="block text-xs text-muted-foreground">{c.note}</span>}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

async function HistoryTab({
  userId,
  tz,
  unit,
  thisWeek,
  before,
  supabase,
}: {
  userId: string;
  tz: string;
  unit: DistanceUnit;
  thisWeek: string;
  before?: string;
  supabase: Supa;
}) {
  // Page by whole weeks: `before` is a Monday (ISO date) in the user's time zone.
  const endWeek = before && /^\d{4}-\d{2}-\d{2}$/.test(before) ? startOfWeek(before) : addDays(thisWeek, 7);
  const startWeek = addDays(endWeek, -7 * HISTORY_WEEKS);
  const since = localToUtcIso(startWeek, "00:00", tz) ?? `${startWeek}T00:00:00Z`;
  const until = localToUtcIso(endWeek, "00:00", tz) ?? `${endWeek}T00:00:00Z`;
  const [items, older] = await Promise.all([
    listActivities(supabase, userId, { since, before: until, limit: 1000 }),
    listActivities(supabase, userId, { before: since, limit: 1 }),
  ]);
  const weeks = weeklyTotals(items, tz);
  const byWeek = new Map<string, typeof items>();
  for (const a of items) {
    const w = startOfWeek(isoDateInTz(new Date(a.started_at), tz));
    byWeek.set(w, [...(byWeek.get(w) ?? []), a]);
  }
  const weekLabel = (w: string) =>
    w === thisWeek
      ? "This week"
      : `Week of ${new Date(`${w}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: w.slice(0, 4) === thisWeek.slice(0, 4) ? undefined : "numeric", timeZone: "UTC" })}`;

  if (items.length === 0 && !before) {
    return (
      <EmptyState
        icon={Footprints}
        title="No runs or walks yet"
        description="Log one by hand and it will appear here with your weekly mileage."
        action={
          <Button asChild>
            <Link href="/run?tab=log">Log a run or walk</Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      {weeks.length === 0 && <p className="text-sm text-muted-foreground">No activities in these weeks.</p>}
      {weeks.map((w) => (
        <section key={w.weekStart} aria-labelledby={`wk-${w.weekStart}`} className="space-y-2" data-testid={`week-${w.weekStart}`}>
          <h2 id={`wk-${w.weekStart}`} className="t-eyebrow text-steel-foreground">
            {weekLabel(w.weekStart)}
          </h2>
          <WeekTotalsLine totals={w} unit={unit} testId={w.weekStart === thisWeek ? "history-this-week" : undefined} />
          <ul className="space-y-2">
            {(byWeek.get(w.weekStart) ?? []).map((a) => (
              <li key={a.id}>
                <ActivityListItem a={a} unit={unit} timeZone={tz} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {before && (
        <Button asChild variant="ghost" className="w-full">
          <Link href="/run?tab=history">Back to recent weeks</Link>
        </Button>
      )}
      {older.length > 0 && (
        <Button asChild variant="secondary" className="w-full">
          <Link href={`/run?tab=history&before=${startWeek}`}>
            <Route aria-hidden /> Show older weeks
          </Link>
        </Button>
      )}
    </div>
  );
}
