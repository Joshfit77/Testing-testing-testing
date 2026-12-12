import Link from "next/link";
import { Award, CheckCircle2, Lock, Target, Trash2, TrendingDown, TrendingUp, Trophy } from "lucide-react";
import { BarSeriesChart, CATEGORICAL, LineSeriesChart } from "@/components/charts/charts";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState, Notice } from "@/components/common/states";
import { EntryList } from "@/components/progress/entry-list";
import { GoalForm, MeasurementForm, WeightForm } from "@/components/progress/progress-forms";
import { ProgressPhotos } from "@/components/progress/progress-photos";
import { ActionButton } from "@/components/common/action-button";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress-bar";
import { addDays, isoDateInTz, parseRange, RANGES, rangeStart, type RangeKey } from "@/lib/domain/dates";
import { hasFeature } from "@/lib/domain/plans";
import { displayLength, displayWeight, formatDuration, formatWeight, kgToLb, lengthUnit, weightUnit, formatVolume } from "@/lib/domain/units";
import { strengthTrend } from "@/lib/domain/strength";
import { cn, titleCase } from "@/lib/utils";
import { getServerSupabase } from "@/lib/supabase/server";
import { getUserPlan, requireOnboardedUser } from "@/server/auth";
import { deleteMeasurementAction, deleteWeightAction, setGoalStatusAction } from "@/server/actions/progress";
import { BIG_THREE, getNutritionDaily, getPersonalBests, getStrengthSeries, getTrainingBuckets } from "@/server/services/progress";
import { listProgressPhotos, parsePhotoCursor, PHOTO_PAGE_SIZE, photoShowCount } from "@/server/services/progress-photos";
import { logError } from "@/server/log";
import type { ProgressPhotoView } from "@/lib/domain/progress-photos";
import { DEFAULT_STEP_GOAL, formatSteps, stepAverage } from "@/lib/domain/steps";
import { formatPrDate } from "./format";
import { loadGoalInputs } from "./goal-inputs";
import { getStepsDaily, type StepsSummary } from "@/server/services/steps";

export const metadata = { title: "Progress overview" };

function Locked({ title }: { title: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-tone/35 bg-card/60 p-6 text-center">
      <Lock className="size-5 text-gold" aria-hidden />
      <p className="font-semibold">{title}</p>
      <p className="text-xs text-muted-foreground">Advanced analytics are included with Pro All Access.</p>
      <Button asChild size="sm" variant="outline">
        <Link href="/profile/billing">See plans</Link>
      </Button>
    </div>
  );
}

export default async function ProgressPage({ searchParams }: { searchParams: Promise<{ range?: string; ex?: string; photos?: string; photosBefore?: string }> }) {
  const sp = await searchParams;
  const range: RangeKey = parseRange(sp.range);
  const { user, profile } = await requireOnboardedUser();
  const supabase = await getServerSupabase();
  const plan = await getUserPlan(user.id);
  const advanced = hasFeature(plan, "advanced_analytics");
  const nutrition = hasFeature(plan, "nutrition_tracking");
  const units = profile.unit_system;
  const tz = profile.timezone;
  const today = isoDateInTz(new Date(), tz);
  const start = rangeStart(range, today);
  const byMonth = range === "1y";

  // Photos are available on every plan. A failure here shouldn't take down the whole page.
  // The newest page first; "Show older" asks for more (?photos=), up to the 500-photo quota.
  // Past the quota (members who kept more photos from before it), "Show older" pages by position (?photosBefore=).
  const photoCursor = parsePhotoCursor(sp.photosBefore);
  const photoCount = photoCursor ? PHOTO_PAGE_SIZE : photoShowCount(sp.photos);
  const photosPromise: Promise<{ photos: ProgressPhotoView[]; hasMore: boolean; olderCursor: string | null } | null> = listProgressPhotos(supabase, user.id, photoCount, photoCursor).catch((err: unknown) => {
    logError("progress.photos", err);
    return null;
  });
  // Steps (free on every plan): always the last 30 days. A failure here shouldn't take down the page either.
  const stepsPromise: Promise<StepsSummary | null> = getStepsDaily(supabase, user.id, addDays(today, -29), today).catch((err: unknown) => {
    logError("progress.steps", err);
    return null;
  });
  const [weightsRes, training, bests, goalsRes, exercisesRes, measurementsRes, photos, steps, goalInputs] = await Promise.all([
    supabase.from("weight_entries").select("id, recorded_on, weight_kg").eq("user_id", user.id).gte("recorded_on", start).order("recorded_on"),
    getTrainingBuckets(supabase, user.id, start, today, tz, byMonth),
    getPersonalBests(supabase, user.id),
    supabase.from("fitness_goals").select("*").eq("user_id", user.id).neq("status", "archived").order("created_at", { ascending: false }),
    supabase.from("exercises").select("id, slug, name").eq("is_published", true).eq("is_timed", false).order("name"),
    // Every plan can log measurements, so every plan can see and delete its own entries; only the trends are Pro.
    supabase.from("measurement_entries").select("id, recorded_on, waist_cm, chest_cm, hips_cm, arm_cm, thigh_cm, body_fat_pct").eq("user_id", user.id).gte("recorded_on", start).order("recorded_on").order("created_at"),
    photosPromise,
    stepsPromise,
    // Goals are measured the same way whatever range is selected.
    loadGoalInputs(supabase, user.id, { today, tz, joinedOn: isoDateInTz(new Date(user.created_at), tz) }),
  ]);
  const exercises = exercisesRes.data ?? [];
  const exBySlug = new Map(exercises.map((e) => [e.slug as string, e]));
  const bigThreeIds = BIG_THREE.map((b) => exBySlug.get(b.slug)?.id as string | undefined).filter(Boolean) as string[];
  const selected = sp.ex ? exBySlug.get(sp.ex) : undefined;

  // Advanced data is only queried for entitled users (server-side gate).
  const [strength, nutritionDaily] = await Promise.all([
    advanced ? getStrengthSeries(supabase, user.id, [...bigThreeIds, ...(selected ? [selected.id as string] : [])], start, tz) : Promise.resolve(new Map()),
    advanced && nutrition ? getNutritionDaily(supabase, user.id, start, today) : Promise.resolve([]),
  ]);

  // Averaged over the days that have a count: a day with nothing recorded is unknown, not zero steps.
  const stepsAvg = steps ? stepAverage(steps.days, steps.recordedDays) : null;
  const weights = (weightsRes.data ?? []).map((w) => ({ id: w.id as string, date: w.recorded_on as string, weight: displayWeight(Number(w.weight_kg), units) }));
  const { latestWeightKg } = goalInputs;

  const bigThreeDates = [...new Set([...strength.values()].flatMap((m: Map<string, number>) => [...m.keys()]))].sort();
  const bigThreeData = bigThreeDates.map((date) => {
    const row: Record<string, string | number | null> = { date };
    BIG_THREE.forEach((b) => {
      const id = exBySlug.get(b.slug)?.id as string | undefined;
      const v = id ? strength.get(id)?.get(date) : undefined;
      row[b.slug] = v == null ? null : displayWeight(v, units);
    });
    return row;
  });
  const selectedSeries = selected ? [...(strength.get(selected.id as string)?.entries() ?? [])].sort(([a], [b]) => a.localeCompare(b)).map(([date, v]) => ({ date, e1rm: displayWeight(v as number, units) })) : [];

  const lengthLabel = lengthUnit(units);
  const measurementEntries = [...(measurementsRes.data ?? [])].reverse().map((m) => {
    const parts = (
      [
        ["Waist", m.waist_cm],
        ["Chest", m.chest_cm],
        ["Hips", m.hips_cm],
        ["Arm", m.arm_cm],
        ["Thigh", m.thigh_cm],
      ] as const
    )
      .filter(([, v]) => v != null)
      .map(([label, v]) => `${label} ${displayLength(Number(v), units)} ${lengthLabel}`);
    if (m.body_fat_pct != null) parts.push(`Body fat ${Number(m.body_fat_pct)}%`);
    return { id: m.id as string, date: m.recorded_on as string, value: parts.join(" · ") || "Notes only" };
  });
  const measurements = (advanced ? (measurementsRes.data ?? []) : []).map((m) => ({
    date: m.recorded_on as string,
    waist: m.waist_cm == null ? null : displayLength(Number(m.waist_cm), units),
    chest: m.chest_cm == null ? null : displayLength(Number(m.chest_cm), units),
    hips: m.hips_cm == null ? null : displayLength(Number(m.hips_cm), units),
    bodyFat: m.body_fat_pct == null ? null : Number(m.body_fat_pct),
  }));

  const goals = goalsRes.data ?? [];
  const weeksInRange = Math.max(1, RANGES[range].days / 7);
  const recentWorkoutsPerWeek = training.total / weeksInRange;
  const goalProgress = (g: Record<string, unknown>): { current: number | null; pct: number } => {
    const target = g.target_value == null ? null : Number(g.target_value);
    let current: number | null = null;
    if (g.goal_type === "bodyweight" && latestWeightKg != null) current = g.unit === "lb" ? kgToLb(latestWeightKg) : latestWeightKg;
    if (g.goal_type === "strength") {
      const b = bests.find((x) => x.exerciseId === g.exercise_id);
      if (b?.e1rm) current = g.unit === "lb" ? kgToLb(b.e1rm) : b.e1rm;
    }
    if (g.goal_type === "frequency") current = goalInputs.workoutsPerWeek;
    if (current == null || target == null) return { current, pct: g.status === "completed" ? 100 : 0 };
    const startV = g.start_value == null ? null : Number(g.start_value);
    let pct: number;
    if (startV != null && startV !== target) pct = ((current - startV) / (target - startV)) * 100;
    else pct = target > 0 ? (g.goal_type === "bodyweight" && latestWeightKg != null && current > target ? (target / current) * 100 : (current / target) * 100) : 0;
    return { current: Math.round(current * 10) / 10, pct: Math.max(0, Math.min(100, Math.round(pct))) };
  };

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/progress", label: "My Progress" }}
        title="Overview"
        description="Every rep you log adds up. Here's the trend."
        actions={
          <Button asChild variant="outline">
            <Link href="/progress/badges">
              <Award aria-hidden /> Badges
            </Link>
          </Button>
        }
      />

      <nav aria-label="Time range" className="flex gap-1 rounded-full border border-border bg-[#101010] p-1">
        {(Object.keys(RANGES) as RangeKey[]).map((r) => (
          <Link
            key={r}
            href={`/progress/overview?range=${r}${sp.ex ? `&ex=${sp.ex}` : ""}`}
            aria-current={r === range ? "page" : undefined}
            className={cn(
              "flex min-h-11 flex-1 items-center justify-center rounded-full px-3 text-sm font-semibold transition-colors",
              r === range ? "bg-tone-gradient text-black shadow-[0_8px_20px_-14px_var(--tone-lo)]" : "text-foreground/85 hover:text-foreground",
            )}
          >
            {RANGES[r].label}
          </Link>
        ))}
      </nav>

      {(() => {
        // The headline strength trend: the chosen exercise, else the first of the big three with data in this range.
        const pick = selected ? { id: selected.id as string, name: selected.name as string } : BIG_THREE.map((b) => ({ id: exBySlug.get(b.slug)?.id as string | undefined, name: b.label })).find((b) => b.id && (strength.get(b.id)?.size ?? 0) > 0);
        const pts = pick?.id ? [...(strength.get(pick.id)?.entries() ?? [])].sort(([a], [b]) => a.localeCompare(b)) : [];
        if (!pick || pts.length === 0) return null;
        // One session in the range has a value but no change to report (it isn't "0 lb of progress").
        const trend = strengthTrend(pts.map(([, v]) => displayWeight(v as number, units)));
        if (!trend) return null;
        const last = trend.latest;
        const delta = trend.change ?? 0;
        const unit = weightUnit(units);
        return (
          <section className="card-tone rounded-2xl p-4" aria-label="Strength trend" data-testid="strength-trend">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-semibold">{pick.name} (estimated 1RM)</p>
                <p className={cn("mt-0.5 flex items-center gap-1 text-sm font-semibold", delta > 0 ? "text-[#58d68d]" : delta < 0 ? "text-[#f0a35a]" : "text-muted-foreground")}>
                  {delta > 0 ? <TrendingUp className="size-4" aria-hidden /> : delta < 0 ? <TrendingDown className="size-4" aria-hidden /> : null}
                  {trend.change == null ? (
                    <span data-testid="strength-trend-single">1 session in this range. Log it again to see a change.</span>
                  ) : (
                    <>
                      {delta > 0 ? "+" : ""}
                      {delta} {unit} over {RANGES[range].label}
                    </>
                  )}
                </p>
              </div>
              <p className="shrink-0 font-display text-[1.75rem] font-bold leading-none text-gold-gradient tabular-nums">
                {Math.round(last)} {unit}
              </p>
            </div>
            <div className="mt-3">
              <LineSeriesChart
                title={`${pick.name} · estimated 1RM`}
                description={RANGES[range].label}
                data={pts.map(([date, v]) => ({ date, e1rm: displayWeight(v as number, units) }))}
                xKey="date"
                xFormat="date"
                valueSuffix={` ${unit}`}
                series={[{ key: "e1rm", label: "Est. 1RM" }]}
                emptyMessage=""
              />
            </div>
          </section>
        );
      })()}

      {(() => {
        // Body metrics with the change across the range: weight, body fat and waist (only what the member logged).
        const row = (label: string, first: number | null, last: number | null, unit: string, decimals = 1) => {
          if (last == null) return null;
          const d = first == null ? null : Math.round((last - first) * 10) / 10;
          return (
            <li key={label} className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3">
              <span className="font-medium">{label}</span>
              <span className="flex items-center gap-3">
                {d != null && d !== 0 && (
                  <span className={cn("flex items-center gap-0.5 text-sm font-semibold tabular-nums", d < 0 ? "text-[#58d68d]" : "text-tone-text")}>
                    {d < 0 ? "▼" : "▲"} {Math.abs(d).toFixed(decimals)} {unit}
                  </span>
                )}
                <span className="font-display text-xl font-bold tabular-nums">
                  {last.toFixed(decimals)} {unit}
                </span>
              </span>
            </li>
          );
        };
        const bf = measurements.filter((m) => m.bodyFat != null);
        const waist = measurements.filter((m) => m.waist != null);
        const rows = [
          row("Body weight", weights[0]?.weight ?? null, weights[weights.length - 1]?.weight ?? null, weightUnit(units)),
          row("Body fat", bf[0]?.bodyFat ?? null, bf[bf.length - 1]?.bodyFat ?? null, "%"),
          row("Waist", waist[0]?.waist ?? null, waist[waist.length - 1]?.waist ?? null, lengthUnit(units)),
        ].filter(Boolean);
        return rows.length ? (
          <ul className="space-y-2" aria-label="Body metrics" data-testid="body-metrics">
            {rows}
          </ul>
        ) : null;
      })()}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Summary">
        {[
          { label: "Workouts", value: String(training.total) },
          { label: "Per week", value: recentWorkoutsPerWeek.toFixed(1) },
          { label: "Training days", value: String(training.sessionDays) },
          { label: "Volume", value: formatVolume(training.buckets.reduce((s, b) => s + b.volumeKg, 0), units) },
        ].map((s) => (
          <div key={s.label} className="min-w-0 rounded-2xl border border-border bg-card p-4">
            <p className="break-words text-xs uppercase tracking-wider text-muted-foreground">{s.label}</p>
            <p className="mt-1 break-words font-display text-2xl font-bold md:text-3xl">{s.value}</p>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
        <LineSeriesChart
          title="Bodyweight"
          description={RANGES[range].label}
          data={weights.map(({ date, weight }) => ({ date, weight }))}
          xKey="date"
          xFormat="date"
          valueSuffix={` ${weightUnit(units)}`}
          series={[{ key: "weight", label: "Bodyweight" }]}
          emptyMessage="No bodyweight entries in this period."
        />
        <section className="rounded-2xl border border-border bg-card p-5" aria-labelledby="log-weight">
          <h2 id="log-weight" className="mb-3 font-display text-lg font-semibold uppercase">
            Log bodyweight
          </h2>
          <WeightForm units={units} today={today} />
          <EntryList
            entries={[...weights].reverse().map((w) => ({ id: w.id, date: w.date, value: `${w.weight} ${weightUnit(units)}` }))}
            action={deleteWeightAction}
            noun="weight entry"
          />
        </section>
      </div>

      {steps && (
        <BarSeriesChart
          title="Steps"
          description={`Last 30 days · ${stepsAvg?.average == null ? "no steps recorded yet" : `${formatSteps(stepsAvg.average)} a day on average over the ${stepsAvg.days} ${stepsAvg.days === 1 ? "day" : "days"} with steps`} · goal ${formatSteps(profile.step_goal ?? DEFAULT_STEP_GOAL)}`}
          data={steps.days.map((d) => ({ date: d.day, steps: d.steps }))}
          xKey="date"
          xFormat="date"
          decimals={0}
          valueSuffix=" steps"
          series={[{ key: "steps", label: "Steps" }]}
          emptyMessage="Log your steps on My Progress, or sync them in the phone app."
        />
      )}

      {photos ? (
        <ProgressPhotos
          photos={photos.photos}
          olderHref={
            photos.hasMore
              ? `/progress/overview?${new URLSearchParams({ range, ...(sp.ex ? { ex: sp.ex } : {}), photos: String(photoCount + PHOTO_PAGE_SIZE) })}`
              : photos.olderCursor
                ? `/progress/overview?${new URLSearchParams({ range, ...(sp.ex ? { ex: sp.ex } : {}), photosBefore: photos.olderCursor })}`
                : null
          }
          newerHref={photoCursor ? `/progress/overview?${new URLSearchParams({ range, ...(sp.ex ? { ex: sp.ex } : {}) })}#photos` : null}
          userId={user.id}
          units={units}
          today={today}
          canCompare={advanced}
        />
      ) : (
        <Notice tone="error">We couldn&apos;t load your progress photos right now. Please refresh to try again.</Notice>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <BarSeriesChart
          title={byMonth ? "Monthly activity" : "Weekly activity"}
          description="Completed workouts"
          data={training.buckets.map((b) => ({ date: b.week, workouts: b.workouts }))}
          xKey="date"
          xFormat="date"
          decimals={0}
          series={[{ key: "workouts", label: "Workouts" }]}
        />
        {advanced ? (
          <BarSeriesChart
            title="Training volume"
            description={`Weight × reps of completed working sets, per ${byMonth ? "month" : "week"}`}
            data={training.buckets.map((b) => ({ date: b.week, volume: displayWeight(b.volumeKg, units, 0) }))}
            xKey="date"
            xFormat="date"
            decimals={0}
            valueSuffix={` ${weightUnit(units)}`}
            series={[{ key: "volume", label: "Volume" }]}
          />
        ) : (
          <Locked title="Training volume" />
        )}
      </div>

      {advanced ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <LineSeriesChart
            title="Squat · Bench · Deadlift"
            description="Best estimated 1RM per session (Epley)"
            data={bigThreeData}
            xKey="date"
            xFormat="date"
            valueSuffix={` ${weightUnit(units)}`}
            series={BIG_THREE.map((b, i) => ({ key: b.slug, label: b.label, color: CATEGORICAL[i] }))}
            emptyMessage="Log back squats, bench press or deadlifts to see your big-three trend."
          />
          <div className="space-y-3">
            <form className="flex gap-2" action="/progress/overview">
              <input type="hidden" name="range" value={range} />
              <label htmlFor="ex-select" className="sr-only">
                Exercise
              </label>
              <select id="ex-select" name="ex" defaultValue={sp.ex ?? ""} className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-elevated px-3 text-sm">
                <option value="">Choose an exercise…</option>
                {exercises.map((e) => (
                  <option key={e.slug as string} value={e.slug as string}>
                    {e.name as string}
                  </option>
                ))}
              </select>
              <Button type="submit" variant="secondary">
                Show
              </Button>
            </form>
            <LineSeriesChart
              title={selected ? `${selected.name as string}` : "Strength improvements"}
              description="Best estimated 1RM per session"
              data={selectedSeries}
              xKey="date"
              xFormat="date"
              valueSuffix={` ${weightUnit(units)}`}
              series={[{ key: "e1rm", label: "Est. 1RM" }]}
              emptyMessage={selected ? "No logged sets for this exercise in this period." : "Pick an exercise to chart its progress."}
            />
          </div>
        </div>
      ) : (
        <Locked title="Strength trends for squat, bench, deadlift and any exercise" />
      )}

      {advanced && nutrition && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <BarSeriesChart
            title="Calories"
            description="Logged per day"
            data={nutritionDaily.map((d) => ({ date: d.date, calories: d.calories }))}
            xKey="date"
            xFormat="date"
            decimals={0}
            valueSuffix=" kcal"
            series={[{ key: "calories", label: "Calories" }]}
            emptyMessage="No food logged in this period."
          />
          <LineSeriesChart
            title="Macros"
            description="Grams per day"
            data={nutritionDaily.map((d) => ({ date: d.date, protein: d.protein || null, carbs: d.carbs || null, fat: d.fat || null }))}
            xKey="date"
            xFormat="date"
            decimals={0}
            valueSuffix=" g"
            connectNulls={false}
            series={[
              { key: "protein", label: "Protein", color: CATEGORICAL[0] },
              { key: "carbs", label: "Carbs", color: CATEGORICAL[1] },
              { key: "fat", label: "Fat", color: CATEGORICAL[2] },
            ]}
            emptyMessage="No food logged in this period."
          />
        </div>
      )}

      <section id="goals" className="scroll-mt-24" aria-labelledby="goals-title">
        <h2 id="goals-title" className="mb-3 flex items-center gap-2 font-display text-2xl font-bold uppercase">
          <Target className="size-5 text-tone-text" aria-hidden /> Goals
        </h2>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
          {goals.length ? (
            <ul className="space-y-3">
              {goals.map((g) => {
                const p = goalProgress(g);
                const done = g.status === "completed";
                return (
                  <li key={g.id as string} className={cn("rounded-2xl border bg-card p-4", done ? "border-success/50" : "border-border")}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold">{g.title as string}</p>
                        <p className="text-xs text-muted-foreground">
                          {titleCase(g.goal_type as string)}
                          {g.target_value != null && ` · target ${g.target_value} ${(g.unit as string) ?? ""}`}
                          {p.current != null && ` · now ${p.current}`}
                          {g.target_date ? ` · by ${g.target_date}` : ""}
                        </p>
                      </div>
                      <div className="flex gap-1">
                        {done ? (
                          <ActionButton action={setGoalStatusAction} fields={{ id: g.id as string, status: "archived" }} size="sm" variant="ghost">
                            Archive
                          </ActionButton>
                        ) : (
                          <>
                            <ActionButton action={setGoalStatusAction} fields={{ id: g.id as string, status: "completed" }} size="sm" variant="secondary" aria-label={`Done: mark ${g.title} complete`}>
                              <CheckCircle2 aria-hidden /> Done
                            </ActionButton>
                            <ActionButton action={setGoalStatusAction} fields={{ id: g.id as string, status: "archived" }} size="icon-sm" variant="ghost" aria-label={`Archive ${g.title}`}>
                              <Trash2 aria-hidden />
                            </ActionButton>
                          </>
                        )}
                      </div>
                    </div>
                    <ProgressBar className="mt-3" value={done ? 100 : p.pct} label={`${g.title} progress`} />
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState icon={Target} title="No goals yet" description="Set a realistic, measurable goal to track your progress." />
          )}
          <section className="rounded-2xl border border-border bg-card p-5" aria-labelledby="new-goal">
            <h3 id="new-goal" className="mb-3 font-display text-lg font-semibold uppercase">
              New goal
            </h3>
            <GoalForm exercises={exercises.map((e) => ({ id: e.id as string, name: e.name as string }))} units={units} />
          </section>
        </div>
      </section>

      <section id="records" className="scroll-mt-24" aria-labelledby="records-title">
        <h2 id="records-title" className="mb-3 flex items-center gap-2 font-display text-2xl font-bold uppercase">
          <Trophy className="size-5 text-tone-text" aria-hidden /> Personal bests
        </h2>
        {bests.length ? (
          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="bg-elevated text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-semibold">Exercise</th>
                  <th className="px-4 py-3 font-semibold">Est. 1RM</th>
                  <th className="px-4 py-3 font-semibold">Heaviest lift</th>
                  <th className="px-4 py-3 font-semibold">Reps / Time</th>
                  <th className="px-4 py-3 font-semibold">Last PR</th>
                </tr>
              </thead>
              <tbody>
                {bests.map((b) => (
                  <tr key={b.exerciseId} className="border-t border-border">
                    <td className="px-4 py-2.5 font-semibold">
                      <Link href={`/train/exercises/${b.slug}`} className="inline-flex min-h-11 items-center hover:text-tone-text">
                        {b.exercise}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-tone-text">{b.e1rm ? formatWeight(b.e1rm, units) : "—"}</td>
                    <td className="px-4 py-2.5 tabular-nums">{b.maxWeight ? formatWeight(b.maxWeight, units) : "—"}</td>
                    <td className="px-4 py-2.5 tabular-nums">{b.maxDuration ? formatDuration(b.maxDuration) : b.maxReps ? `${b.maxReps} reps` : "—"}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{formatPrDate(b.lastAchieved, tz)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Trophy} title="No personal bests yet" description="Complete sets in a workout and your records will appear here." />
        )}
      </section>

      <section aria-labelledby="measure-title">
        <h2 id="measure-title" className="mb-3 font-display text-2xl font-bold uppercase">
          Body measurements <span className="text-sm font-normal normal-case text-muted-foreground">(optional)</span>
        </h2>
        {/* Logging measurements is basic progress (every plan); the trend chart is advanced analytics (Pro). */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
          {advanced ? (
            <LineSeriesChart
              title="Measurements"
              description={`Waist, chest and hips (${lengthUnit(units)})`}
              data={measurements}
              xKey="date"
              xFormat="date"
              valueSuffix={` ${lengthUnit(units)}`}
              series={[
                { key: "waist", label: "Waist", color: CATEGORICAL[0] },
                { key: "chest", label: "Chest", color: CATEGORICAL[1] },
                { key: "hips", label: "Hips", color: CATEGORICAL[2] },
              ]}
              emptyMessage="No measurements logged in this period."
            />
          ) : (
            <Locked title="Measurement trends" />
          )}
          <section className="rounded-2xl border border-border bg-card p-5">
            <MeasurementForm units={units} today={today} />
            <EntryList entries={measurementEntries} action={deleteMeasurementAction} noun="measurements" />
          </section>
        </div>
      </section>
      <p className="text-xs text-muted-foreground">
        Showing {start} to {today}.
      </p>
    </div>
  );
}
