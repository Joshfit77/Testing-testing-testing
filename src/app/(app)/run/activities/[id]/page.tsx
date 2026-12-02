import { splitRows } from "@/lib/domain/run-splits";
import Link from "next/link";
import { BackLink } from "@/components/platform/back-link";
import { notFound } from "next/navigation";
import { Lock, MapPinOff, Pencil } from "lucide-react";
import { DeleteActivityButton } from "@/components/run/delete-activity-button";
import { ShareActivity } from "@/components/run/share-activity";
import { SourceBadge } from "@/components/run/activity-summary-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ACTIVITY_KIND_LABELS, distanceUnitFor, formatDistance, formatMovingPace, formatPace } from "@/lib/domain/activities";
import { activityShareText, estimatedCalories, formatElevation } from "@/lib/domain/run-summary";
import { formatDuration } from "@/lib/domain/units";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireOnboardedUser } from "@/server/auth";
import { getActivity, getActivityGpsDetail, latestWeightKg } from "@/server/services/activities";
import { RouteMap } from "@/components/run/route-map";
import { Notice } from "@/components/common/states";

export const metadata = { title: "Activity" };

const heading = "text-xs font-semibold uppercase tracking-[0.25em] text-gold";

export default async function ActivityDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { user, profile } = await requireOnboardedUser();
  const supabase = await getServerSupabase();
  const a = await getActivity(supabase, user.id, id);
  if (!a) notFound();
  const [gps, weightKg] = await Promise.all([a.source === "gps" ? getActivityGpsDetail(supabase, user.id, id) : null, latestWeightKg(supabase, user.id)]);
  const unit = distanceUnitFor(profile.unit_system);
  // Shown in the time zone where it was logged.
  const when = new Date(a.started_at).toLocaleString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: a.timezone,
  });
  const label = ACTIVITY_KIND_LABELS[a.kind];
  const notMoving = a.elapsed_s - a.moving_s;
  // An estimate from distance (or time) and body weight, only when the member has a weight on record.
  const calories = estimatedCalories(a, weightKg);
  // Elevation is stored with a recording only when its altitude readings were reliable enough to give a figure.
  const elevation = gps?.gps_quality?.elevation ?? null;
  const stats: { label: string; value: string; testId: string; note?: string }[] = [
    { label: "Distance", value: a.distance_m == null ? "Not recorded" : formatDistance(a.distance_m, unit), testId: "activity-distance" },
    { label: "Avg moving pace", value: formatMovingPace(a, unit), testId: "activity-pace" },
    { label: "Moving time", value: formatDuration(a.moving_s), testId: "activity-moving" },
    { label: "Total time", value: formatDuration(a.elapsed_s), testId: "activity-duration" },
    ...(calories != null ? [{ label: "Calories", value: `≈ ${calories.toLocaleString("en-US")} kcal`, testId: "activity-calories", note: "Estimate" }] : []),
    ...(elevation ? [{ label: "Elevation gain", value: formatElevation(elevation.gainM, unit), testId: "activity-elevation", note: "Estimate" }] : []),
  ];
  const splits = gps?.splits && gps.splits.length > 0 ? splitRows(gps.splits) : [];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <BackLink href="/run?tab=history">Run history</BackLink>
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-[1.625rem] font-bold leading-tight">{label}</h1>
          <SourceBadge source={a.source} />
        </div>
        <p className="text-sm text-muted-foreground">{when}</p>
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground" data-testid="activity-private">
          <Lock className="size-3.5 shrink-0 text-gold" aria-hidden /> Private to you
        </p>
      </header>

      {saved && (
        <Notice tone="success">
          {label} saved{gps?.workout_session_id ? " and marked done in your program" : ""}.
        </Notice>
      )}

      <Card>
        <CardContent className="pt-5">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {stats.map((s) => (
              <div key={s.label} className="rounded-xl bg-elevated px-3 py-2">
                <dt className="text-xs uppercase tracking-wider text-muted-foreground">
                  {s.label}
                  {s.note && <span className="ml-1 normal-case tracking-normal">({s.note.toLowerCase()})</span>}
                </dt>
                <dd className="font-display text-xl font-bold tabular-nums" data-testid={s.testId}>
                  {s.value}
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-3 space-y-1 text-sm text-muted-foreground">
            {notMoving > 0 &&
              (a.source === "gps" ? (
                <p data-testid="activity-not-moving">Not moving for {formatDuration(notMoving)} (pauses, standing still or no GPS signal). Pace uses moving time only.</p>
              ) : (
                <p>Stopped for {formatDuration(notMoving)}; pace uses moving time only.</p>
              ))}
            {a.perceived_effort != null && <p>Perceived effort: {a.perceived_effort}/10</p>}
            {a.source !== "gps" && <p>Self-reported: distance and time were entered by you, not measured by the app.</p>}
            {calories != null ? (
              <p data-testid="activity-calories-note">
                Calories are an estimate from the {a.distance_m ? "distance" : "time"} and your most recent logged weight, not a measurement.
              </p>
            ) : (
              <p data-testid="activity-calories-missing">
                No calorie estimate: it needs your weight.{" "}
                <Link href="/progress/overview" className="inline-flex min-h-11 items-center underline underline-offset-4">
                  Log your weight
                </Link>
              </p>
            )}
            {elevation && (
              <p data-testid="activity-elevation-note">
                Elevation is an estimate from your phone&apos;s own altitude readings (about ±{formatElevation(elevation.accuracyM, unit)}); rises smaller than that are not counted.
                {elevation.lossM > 0 ? ` Descent: ${formatElevation(elevation.lossM, unit)}.` : ""}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {gps?.route && (
        <Card>
          <CardContent className="space-y-2 pt-5">
            <h2 className={heading}>Route</h2>
            <RouteMap coordinates={gps.route.coordinates} className="w-full" unit={unit} label={`Route of this ${label.toLowerCase()}`} />
            <p className="text-xs text-muted-foreground" data-testid="route-private">
              Only you can see this route. Drawn from your own GPS points{gps.route.coordinates.length > 1 ? "; breaks are pauses or stretches without a usable signal" : ""}.
            </p>
          </CardContent>
        </Card>
      )}

      {splits.length > 0 && (
        <Card>
          <CardContent className="pt-5">
            <h2 className={`mb-1 ${heading}`}>Splits</h2>
            <table className="w-full border-collapse text-sm tabular-nums" data-testid="activity-splits">
              <caption className="sr-only">Moving time and pace for each {splits[0]!.unit === "mi" ? "mile" : "kilometre"}; the fastest whole split is marked.</caption>
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <th scope="col" className="py-1.5 font-medium">
                    Split
                  </th>
                  <th scope="col" className="py-1.5 text-right font-medium">
                    Time
                  </th>
                  <th scope="col" className="py-1.5 text-right font-medium">
                    Pace
                  </th>
                </tr>
              </thead>
              <tbody>
                {splits.map((row) => (
                  <tr key={row.key} className="border-t border-border" data-partial={row.partial || undefined} data-best={row.best || undefined}>
                    <th scope="row" className={`py-2 text-left font-normal ${row.partial ? "text-muted-foreground" : ""}`}>
                      <span className="inline-flex flex-wrap items-center gap-2">
                        {row.label}
                        {row.best && <Badge>Best</Badge>}
                      </span>
                    </th>
                    <td className={`py-2 text-right ${row.best ? "font-semibold text-gold-highlight" : ""}`}>{formatDuration(row.seconds)}</td>
                    <td className="py-2 text-right text-muted-foreground">{formatPace(row.paceSeconds, row.unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {gps?.gps_quality && (gps.gps_quality.gaps > 0 || gps.gps_quality.rejected > 0) && (
        <p className="text-sm text-muted-foreground" data-testid="gps-quality">
          GPS:{" "}
          {gps.gps_quality.gaps > 0
            ? `the signal dropped ${gps.gps_quality.gaps} time${gps.gps_quality.gaps === 1 ? "" : "s"} (no distance added for those stretches${gps.gps_quality.uncountedGapM ? `: about ${formatDistance(gps.gps_quality.uncountedGapM, unit)} in a straight line` : ""})`
            : "no signal drops"}
          {gps.gps_quality.rejected > 0 ? `; ${gps.gps_quality.rejected} imprecise or impossible readings were ignored` : ""}.
        </p>
      )}

      {a.notes && (
        <Card>
          <CardContent className="pt-5">
            <h2 className={`mb-1 ${heading}`}>Notes</h2>
            <p className="whitespace-pre-wrap text-sm" data-testid="activity-notes">
              {a.notes}
            </p>
          </CardContent>
        </Card>
      )}

      {a.source !== "gps" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <MapPinOff className="size-4 shrink-0" aria-hidden /> No route: {a.source === "treadmill" ? "treadmill" : "manual"} entries don&apos;t have GPS data.
        </p>
      )}

      <Card>
        <CardContent className="space-y-2 pt-5">
          <h2 className={heading}>Share</h2>
          <ShareActivity text={activityShareText(a, unit)} />
        </CardContent>
      </Card>

      <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
        <Button asChild variant="secondary" className="w-full sm:flex-1">
          <Link href={`/run/activities/${a.id}/edit`}>
            <Pencil aria-hidden /> {a.source === "gps" ? "Edit notes and effort" : "Edit"}
          </Link>
        </Button>
        <DeleteActivityButton id={a.id} label={label.toLowerCase()} />
      </div>
    </div>
  );
}
