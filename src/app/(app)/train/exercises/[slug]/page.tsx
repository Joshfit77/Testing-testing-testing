import Link from "next/link";
import { EXERCISE_DRAWING_LIMITS } from "@/data/exercise-drawing-limits";
import { EXERCISE_REVIEW_NOTES } from "@/data/exercise-review-notes";
import { notFound } from "next/navigation";
import { AlertTriangle, BarChart3, CheckCircle2, ChevronRight, ExternalLink, Lightbulb, Search, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EQUIPMENT_LABELS, type Equipment } from "@/lib/domain/types";
import type { ExerciseRow } from "@/lib/types/db";
import { cn, titleCase } from "@/lib/utils";
import { getServerSupabase } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { formVideoSearchUrl } from "@/lib/media";
import { builtInReviewLabel, mediaFromRow, mediaKindLabel, mediaLicenceLine, mediaReviewLabel, planDemonstration, MEDIA_ANGLE_LABELS, type ExerciseMediaItem } from "@/lib/exercise-media-model";
import { isoDateInTz } from "@/lib/domain/dates";
import { DemoVideo } from "@/components/train/demo-video";
import { EmbeddedVideo } from "@/components/train/embedded-video";
import { ExerciseDemo } from "@/components/train/exercise-demo";
import { MuscleKey } from "@/components/train/muscle-key";
import { musclesHeading } from "@/lib/exercise-muscles";
import { shownDemoAsset } from "@/lib/exercise-demos";
import { demoCaption, demoReadiness } from "@/lib/exercise-demo-readiness";
import { requireOnboardedUser } from "@/server/auth";
import { getNativePlatform } from "@/server/native";
import { activityKindFor, exerciseMilestone } from "@/lib/domain/exercise-milestones";
import { ExerciseMilestoneCard } from "@/components/train/exercise-milestone";
import { loadExerciseHistory, loadMilestoneActivities } from "@/server/services/exercise-history";
import { BackLink } from "@/components/platform/back-link";
import { exerciseDetails, LIBRARY_GROUP_LABELS } from "@/data/exercise-details";

export const metadata = { title: "Exercise" };

export default async function ExerciseDetailPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ from?: string }> }) {
  const { slug } = await params;
  // Opened from the workout logger: Back returns to the workout (its draft is kept), not to the library.
  const fromWorkout = (await searchParams).from === "workout";
  const { user, profile } = await requireOnboardedUser();
  const supabase = await getServerSupabase();
  const { data } = await supabase.from("exercises").select("*").eq("slug", slug).maybeSingle();
  if (!data) notFound();
  const ex = data as ExerciseRow;
  const actKind = activityKindFor(ex.slug);
  const native = (await getNativePlatform()) !== null;
  const [altsRes, mediaRes, history, activities] = await Promise.all([
    supabase.from("exercise_alternatives").select("alt:exercises!exercise_alternatives_alternative_id_fkey(slug, name, difficulty)").eq("exercise_id", ex.id),
    // Every column the table has: rows read the same before and after the media-metadata migration (106).
    supabase.from("exercise_media").select("*").eq("exercise_id", ex.id),
    loadExerciseHistory(supabase, user.id, ex.id),
    // Runs and walks: every saved activity on the Run tab counts too (GPS, treadmill or by hand).
    actKind ? loadMilestoneActivities(supabase, user.id, actKind) : Promise.resolve([]),
  ]);
  const milestone = exerciseMilestone(history.sessions, { slug: ex.slug, name: ex.name }, profile.unit_system, { activities });
  const alts = (altsRes.data ?? []).map((a) => a.alt as unknown as { slug: string; name: string; difficulty: string }).filter(Boolean);
  const demo = shownDemoAsset(ex.slug);
  const readiness = demoReadiness(ex.slug);
  // What leads the page and what sits beside it (src/lib/exercise-media-model.ts): a published, in-licence primary video
  // if there is one, otherwise what the app has built in. The built-in demonstration is always the fallback.
  const media = ((mediaRes.data ?? []) as Record<string, unknown>[]).map((row) => mediaFromRow(row, publicEnv.supabaseUrl)).filter((m): m is ExerciseMediaItem => m !== null);
  const plan = planDemonstration({ media, today: isoDateInTz(new Date(), profile.timezone ?? "UTC"), readiness, approvedRender: Boolean(demo) });
  const lead = plan.primary.kind === "media" ? plan.primary.item : null;
  const hasVideo = lead !== null;
  const builtInReview = builtInReviewLabel(ex.slug);
  const demoMeta = { name: ex.name, pattern: ex.movement_pattern, category: ex.category, equipment: ex.equipment, timed: ex.is_timed };
  const muscles = { primary: ex.primary_muscles ?? [], secondary: ex.secondary_muscles ?? [], category: ex.category };
  const details = exerciseDetails(ex.slug);
  const builtInDemo = (className: string) => <ExerciseDemo slug={ex.slug} name={ex.name} meta={demoMeta} muscles={muscles} className={className} />;
  const builtInClass = demo ? "w-full" : "aspect-[5/6] w-full sm:aspect-[4/3]";
  // One piece of media with what a member needs to judge it: what it is, whether anyone qualified reviewed it, its licence.
  const mediaFigure = (m: ExerciseMediaItem) => {
    const label = m.altText || `${ex.name} demonstration`;
    const review = mediaReviewLabel(m.review);
    return (
      <figure key={m.id} data-testid="exercise-media" data-media-source={m.source ?? "unspecified"} data-media-reviewed={String(review.reviewed)}>
        {m.embedUrl ? (
          // Inside the phone app another site's player is never drawn: a link opens it in the phone's browser.
          <EmbeddedVideo embedUrl={m.embedUrl} label={label} native={native} />
        ) : m.mediaType === "video" ? (
          // If the clip cannot be played, the built-in demonstration takes its place.
          <DemoVideo src={m.url} label={label} poster={m.posterUrl} captionsSrc={m.captionsUrl} loop={m.hosted} fallback={builtInDemo(cn(builtInClass, "rounded-xl"))} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={m.url} alt={label} className="w-full rounded-xl" loading="lazy" width={m.width ?? undefined} height={m.height ?? undefined} />
        )}
        <figcaption className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
          <span className="block font-semibold text-foreground">
            {mediaKindLabel(m)}
            {m.angle ? ` · ${MEDIA_ANGLE_LABELS[m.angle]} view` : ""}
            {m.version > 1 ? ` · version ${m.version}` : ""}
          </span>
          <span className={cn("flex items-start gap-1", review.reviewed && "text-success")} data-testid="media-review">
            {review.reviewed && <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
            {review.text}
          </span>
          <span className="block">
            {mediaLicenceLine(m)}
            {m.licenseUrl && (
              <>
                {" · "}
                <a href={m.licenseUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">
                  Licence terms
                </a>
              </>
            )}
          </span>
        </figcaption>
      </figure>
    );
  };

  return (
    <div className="space-y-6">
      <BackLink href={fromWorkout ? "/train/workout" : "/train/exercises"}>{fromWorkout ? "Back to workout" : "Exercise library"}</BackLink>

      <header>
        <p className="t-eyebrow text-tone-text">{titleCase(ex.category)}</p>
        <h1 className="mt-1 font-display text-4xl font-bold uppercase md:text-5xl">{ex.name}</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">{ex.description}</p>
        {!ex.is_published && (
          <p className="mt-3 max-w-2xl rounded-xl border border-border bg-elevated px-3 py-2 text-sm" role="status" data-testid="exercise-retired">
            This exercise is no longer in the library or in any program. Your past workouts with it are kept.
          </p>
        )}
        {details && details.aliases.length > 0 && (
          <p className="mt-1 text-sm text-muted-foreground" data-testid="exercise-aliases">
            Also called: {details.aliases.join(", ")}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Badge variant="secondary">{titleCase(ex.difficulty)}</Badge>
          {ex.mechanics && <Badge variant="outline">{titleCase(ex.mechanics)}</Badge>}
          {ex.is_timed && <Badge variant="outline">Timed</Badge>}
          {ex.low_impact && <Badge variant="success">Low impact</Badge>}
          {details && <Badge variant="outline">{LIBRARY_GROUP_LABELS[details.group]}</Badge>}
          {details?.home && <Badge variant="outline">Home-friendly</Badge>}
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <section aria-label="Demonstration media" className="overflow-hidden rounded-2xl border border-border bg-card">
          {lead ? (
            // A primary video leads; the built-in demonstration stays one tap away beneath it.
            <div className="space-y-3 p-3">
              {mediaFigure(lead)}
              <details className="rounded-xl border border-border">
                <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-semibold text-tone-text">
                  {demo ? "Rendered demo" : readiness === "animated" ? "Animated demo" : "Demonstration"}
                </summary>
                {builtInDemo(cn(builtInClass, "rounded-b-xl"))}
                <p className="px-3 py-2 text-xs text-muted-foreground" data-testid="demo-review">
                  {demoCaption(readiness, Boolean(demo))} {builtInReview.text}
                </p>
              </details>
            </div>
          ) : (
            <figure>
              {builtInDemo(builtInClass)}
              <figcaption className="px-3 pt-2 text-xs text-muted-foreground" data-testid="demo-caption">
                {demoCaption(readiness, Boolean(demo))} Not a substitute for coaching.{readiness === "animated" || demo ? " Use 0.5× to study each phase." : ""}
                <span className={cn("mt-1 flex items-start gap-1", builtInReview.reviewed && "text-success")} data-testid="demo-review">
                  {builtInReview.reviewed && <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
                  {builtInReview.text}
                </span>
                {EXERCISE_REVIEW_NOTES[ex.slug] && <span className="mt-1 block text-tone-text">{EXERCISE_REVIEW_NOTES[ex.slug]}</span>}
                {EXERCISE_DRAWING_LIMITS[ex.slug] && (
                  <span className="mt-1 block text-foreground" data-testid="demo-limit">
                    <span className="font-semibold">What this drawing cannot show: </span>
                    {EXERCISE_DRAWING_LIMITS[ex.slug]}
                  </span>
                )}
              </figcaption>
            </figure>
          )}
          {plan.supplements.length > 0 && (
            <div className="space-y-3 px-3 pt-3" data-testid="exercise-media-more">
              <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">More views</h2>
              {plan.supplements.map(mediaFigure)}
            </div>
          )}
          {/* Outside the app: a search on another site. Kept apart from our own media and labelled as not reviewed. */}
          <div className="mt-3 border-t border-border px-3 py-2" data-testid="external-video-search">
            <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Outside the app · not reviewed</p>
            <a
              href={formVideoSearchUrl(ex.name)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-11 w-fit items-center gap-1.5 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              <Search className="size-3.5" aria-hidden /> Search YouTube for more <ExternalLink className="size-3" aria-hidden />
            </a>
            {/* On its own line: beside the link (a 44px touch target) it wrapped with a gap under its first words. */}
            <p className="-mt-1.5 pb-1 text-xs text-muted-foreground">Other creators&apos; videos, not reviewed by us.</p>
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5" aria-label="Muscles and equipment">
          <h2 className="font-display text-lg font-semibold uppercase">{musclesHeading(ex.category)}</h2>
          {/* Keyed to the athlete's glow when the 2D athlete is what the page shows (not a filmed or rendered clip). */}
          <MuscleKey className="mt-3" primary={ex.primary_muscles} secondary={ex.secondary_muscles} category={ex.category} showColours={!hasVideo && !demo && readiness !== "placeholder"} />
          <h2 className="mt-5 font-display text-lg font-semibold uppercase">Equipment</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {ex.equipment.map((e) => (
              <Badge key={e} variant="secondary">
                {EQUIPMENT_LABELS[e as Equipment] ?? titleCase(e)}
              </Badge>
            ))}
          </div>
          {alts.length > 0 && (
            <>
              <h2 className="mt-5 font-display text-lg font-semibold uppercase">Alternatives</h2>
              <ul className="mt-2 space-y-1.5">
                {alts.map((a) => (
                  <li key={a.slug}>
                    <Link href={`/train/exercises/${a.slug}`} className="inline-flex min-h-11 items-center text-sm text-tone-text hover:underline">
                      {a.name}
                    </Link>{" "}
                    <span className="text-xs text-muted-foreground">· {titleCase(a.difficulty)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <ExerciseMilestoneCard milestone={milestone} name={ex.name} timeZone={profile.timezone ?? "UTC"} compact />

      <Link
        href={`/train/exercises/${ex.slug}/history`}
        className="flex min-h-14 items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 hover:border-tone/60"
      >
        <BarChart3 className="size-5 shrink-0 text-tone-text" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Your history</span>
          <span className="block text-xs text-muted-foreground">Heaviest lift, estimated 1RM trend and your last sessions</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-tone-text" aria-hidden />
      </Link>

      <section className="rounded-2xl border border-border bg-card p-5" aria-labelledby="how-title">
        <h2 id="how-title" className="font-display text-xl font-bold uppercase">
          How to do it
        </h2>
        {details && (
          <p className="mt-3 text-sm" data-testid="exercise-start">
            <span className="font-semibold">Starting position: </span>
            {details.start}
          </p>
        )}
        {ex.instructions.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground" data-testid="exercise-no-steps">
            Written steps have not been added for this exercise yet. Ask a coach to show you before loading it.
          </p>
        )}
        <ol className="mt-3 space-y-3">
          {ex.instructions.map((step, i) => (
            <li key={i} className="flex gap-3 text-sm">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-tone/15 font-display font-semibold text-tone-text">{i + 1}</span>
              <span className="pt-1">{step}</span>
            </li>
          ))}
        </ol>
      </section>

      {details && (
        <section className="rounded-2xl border border-border bg-card p-5" aria-labelledby="technique-title" data-testid="exercise-technique">
          <h2 id="technique-title" className="font-display text-lg font-semibold uppercase">
            Breathing, range & setup
          </h2>
          <dl className="mt-3 space-y-3 text-sm">
            <div>
              <dt className="font-semibold">Breathing</dt>
              <dd className="text-muted-foreground">{details.breathing}</dd>
            </div>
            <div>
              <dt className="font-semibold">Range of motion</dt>
              <dd className="text-muted-foreground">{details.rangeOfMotion}</dd>
            </div>
            <div>
              <dt className="font-semibold">Setup & equipment</dt>
              <dd>
                <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                  {details.setup.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </dd>
            </div>
          </dl>
        </section>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-5" aria-labelledby="cues-title" hidden={ex.form_cues.length === 0}>
          <h2 id="cues-title" className="flex items-center gap-2 font-display text-lg font-semibold uppercase">
            <Lightbulb className="size-4 text-tone-text" aria-hidden /> Form cues
          </h2>
          <ul className="mt-3 space-y-2">
            {ex.form_cues.map((c) => (
              <li key={c} className="flex gap-2 text-sm">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> {c}
              </li>
            ))}
          </ul>
        </section>
        <section className="rounded-2xl border border-border bg-card p-5" aria-labelledby="mistakes-title" hidden={ex.common_mistakes.length === 0}>
          <h2 id="mistakes-title" className="flex items-center gap-2 font-display text-lg font-semibold uppercase">
            <AlertTriangle className="size-4 text-tone-text" aria-hidden /> Common mistakes
          </h2>
          <ul className="mt-3 space-y-2">
            {ex.common_mistakes.map((c) => (
              <li key={c} className="flex gap-2 text-sm">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden /> {c}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <p className="text-xs text-muted-foreground">
        General fitness information, not medical advice. Stop if an exercise causes pain and choose an alternative or consult a qualified
        professional.
      </p>
    </div>
  );
}
