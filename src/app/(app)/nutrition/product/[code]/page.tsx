import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/common/page-header";
import { Notice } from "@/components/common/states";
import { BackLink } from "@/components/platform/back-link";
import { AddProductToDiary, CompareWith, ExplainProduct, ProductImage } from "@/components/nutrition/quality-client";
import { AllergensSection, AlternativesList, FilterResults, Indicators, IngredientsSection, NutritionTable, OffDataNotice } from "@/components/nutrition/quality-sections";
import { ContentsAllergens, ContentsEmpty, ContentsGroups, ContentsNotes, CONTENTS_SOURCE_NOTE, ProductEnergy } from "@/components/nutrition/contents-sections";
import { FitsYourGoals, FoodIqBreakdown, FoodIqSummary, IngredientAlertsSection, MacroAnalysis } from "@/components/nutrition/food-iq-sections";
import { ingredientAlerts } from "@/lib/additive-evidence";
import { DIET_TYPES, type DietType } from "@/lib/domain/diets";
import { fitsYourGoals, foodIqScoreEnabled, keyPoints, nutrientClasses, NUTRITION_FEATURE_TITLE, NUTRITION_SCORE_LABEL, scoreFoodIq, type FoodIqScore } from "@/lib/food-iq";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isoDateInTz, isValidIsoDate } from "@/lib/domain/dates";
import { productContents, withListedAdditives } from "@/lib/food-contents";
import type { FoodChoice } from "@/lib/domain/food-basis";
import { mealForTime } from "@/lib/domain/meal-time";
import { hasFeature } from "@/lib/domain/plans";
import { checkFilters, dataIssues, pickAlternatives, sanitizeFilters, tagLabel } from "@/lib/food-quality";
import { basisFromOffProduct, OFF_ATTRIBUTION } from "@/lib/open-food-facts";
import { getServerSupabase } from "@/lib/supabase/server";
import { getUserPlan, requireOnboardedUser } from "@/server/auth";
import { rateLimit } from "@/server/rate-limit";
import { getAiAllowance } from "@/server/services/ai-coach";
import { memberAiRelease } from "@/server/ai-release";
import { getQualityProduct, searchCategory, type QualityLookup } from "@/server/services/food-quality";
import { logError } from "@/server/log";

export const metadata = { title: "Product details" };

const FORMATS = ["ean13", "upca", "upce", "ean8"] as const;

/** What the scanner is called when the 0–100 rating is switched off: a title must not promise a score that isn't shown. */
const NO_SCORE_TITLE = "Food quality";

export default async function ProductQualityPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ format?: string; from?: string; date?: string }> }) {
  const { user, profile } = await requireOnboardedUser();
  const { code: raw } = await params;
  const sp = await searchParams;
  const code = decodeURIComponent(raw).replace(/\D/g, "").slice(0, 14);
  const scoreOn = foodIqScoreEnabled();
  // Opened from the amount step of the Add food sheet: the way back is to that step, which the diary reopens as it was.
  const back =
    sp.from === "diary" ? (
      <BackLink href={`/nutrition${isValidIsoDate(sp.date) ? `?date=${sp.date}` : ""}`}>Back to adding this food</BackLink>
    ) : (
      <BackLink href="/nutrition/scanner">{scoreOn ? NUTRITION_SCORE_LABEL : NO_SCORE_TITLE}</BackLink>
    );

  if (!(await rateLimit(`quality:${user.id}`, 40, 60_000)).ok) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        {back}
        <Notice tone="warning">Too many product lookups in a minute. Wait a moment and try again.</Notice>
      </div>
    );
  }
  let found: QualityLookup | null = null;
  let failed = false;
  try {
    found = await getQualityProduct(code, FORMATS.find((x) => x === sp.format));
  } catch (err) {
    logError("food_quality.product", err);
    failed = true;
  }
  if (!found) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        {back}
        <PageHeader eyebrow={scoreOn ? NUTRITION_FEATURE_TITLE : NO_SCORE_TITLE} title={failed ? "Couldn't look that up" : "Product not found"} />
        {failed ? (
          <Notice tone="error">Open Food Facts isn&apos;t responding right now. Try again in a moment.</Notice>
        ) : (
          <Notice>
            Barcode {code || raw} isn&apos;t in Open Food Facts yet, so there&apos;s nothing to show, and nothing is guessed. You can log it yourself from the food diary using the label.
          </Notice>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {failed && (
            <Button asChild variant="secondary" className="min-h-11">
              <Link href={`/nutrition/product/${code || raw}`} prefetch={false}>
                Try again
              </Link>
            </Button>
          )}
          <Link href="/nutrition/label" className="inline-flex min-h-11 items-center text-sm font-semibold text-gold-highlight underline">
            Check its ingredient label instead
          </Link>
          <Link href="/nutrition?add=1" className="inline-flex min-h-11 items-center text-sm font-semibold text-gold-highlight underline">
            Add it in the food diary
          </Link>
        </div>
      </div>
    );
  }

  const p = found.quality;
  const issues = dataIssues(p);
  const plan = await getUserPlan(user.id);
  const plus = hasFeature(plan, "food_comparisons");
  const goalAnalysis = hasFeature(plan, "food_goal_analysis");
  // "Ask AI about this food", its upsell and the pointer to it are shown only while the AI Coach is released to this
  // member (report 16, E-13a): hidden, not removed, so they come back unchanged.
  const aiRelease = await memberAiRelease(user.id);
  const ai = aiRelease.coach && (await getAiAllowance(user.id, plan)).chatLimit > 0;
  const supabase = await getServerSupabase();
  const [{ data: prof }, goalRes, answersRes] = await Promise.all([
    supabase.from("profiles").select("food_filters").eq("id", user.id).maybeSingle(),
    goalAnalysis ? supabase.from("nutrition_goals").select("calories, protein_g, carbs_g, fat_g").eq("user_id", user.id).maybeSingle() : Promise.resolve({ data: null }),
    goalAnalysis ? supabase.from("onboarding_answers").select("primary_goal, diet_type").eq("user_id", user.id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const filters = plus ? sanitizeFilters(prof?.food_filters) : null;
  const filterResults = filters ? checkFilters(p, filters) : [];

  // Nutrition Score: the experimental rating (behind the FOOD_IQ_SCORE flag), plain-language classes, ingredient evidence.
  const score = scoreFoodIq(p);
  const classes = nutrientClasses(p);
  const { positives, concerns } = keyPoints(classes);
  // What the product's data lists: its additive tags first, then anything else its ingredient text names.
  const listed = withListedAdditives(p);
  const contents = productContents(p);
  const alerts = ingredientAlerts(listed);
  const answers = answersRes.data as { primary_goal: string | null; diet_type: string | null } | null;
  const fit = goalAnalysis
    ? fitsYourGoals(p, {
        targets: (goalRes.data as { calories: number; protein_g: number; carbs_g: number; fat_g: number } | null) ?? null,
        goal: answers?.primary_goal ?? null,
        diet: answers?.diet_type && (DIET_TYPES as readonly string[]).includes(answers.diet_type) ? (answers.diet_type as DietType) : null,
        filters,
      })
    : null;

  const search = await searchCategory(p.category);
  let alternatives = search.status === "ok" ? pickAlternatives(p, search.candidates, filters, 8) : [];
  let altScores: Record<string, FoodIqScore> | undefined;
  if (scoreOn) {
    // With the rating on, never suggest something it rates lower, and say when it rates clearly higher.
    altScores = Object.fromEntries(alternatives.map((a) => [a.product.code, scoreFoodIq(a.product)]));
    const base = score.status === "scored" ? score.score : null;
    alternatives = alternatives
      .filter((a) => {
        const s = altScores![a.product.code]!;
        return base == null || s.status !== "scored" || s.score >= base;
      })
      .map((a) => {
        const s = altScores![a.product.code]!;
        return base != null && s.status === "scored" && s.score >= base + 5 ? { ...a, reasons: [`${NUTRITION_SCORE_LABEL} ${s.score} instead of ${base}`, ...a.reasons] } : a;
      });
  }
  alternatives = alternatives.slice(0, 5);

  const today = isoDateInTz(new Date(), profile.timezone);
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: profile.timezone || "UTC" }).format(new Date()));
  const choice: FoodChoice | null = found.diary
    ? {
        key: `off:${found.diary.code}`,
        kind: "off",
        ref: found.diary.code,
        name: found.diary.name,
        detail: [found.diary.brand, found.diary.quantity, `barcode ${found.diary.code}`].filter(Boolean).join(" · "),
        basis: basisFromOffProduct(found.diary),
        note: `${OFF_ATTRIBUTION}.`,
      }
    : null;

  return (
    <div className="mx-auto max-w-2xl space-y-5" data-testid="quality-product">
      {back}
      <div className="flex items-start gap-4">
        {p.imageUrl && <ProductImage src={p.imageUrl} alt={`Package of ${p.name}`} />}
        <PageHeader eyebrow={[p.brand, p.quantity].filter(Boolean).join(" · ") || "Product"} title={p.name} description={`Barcode ${p.code}${p.category ? ` · ${tagLabel(p.category)}` : ""}`} />
      </div>

      {/* Calories and macros first, per serving and per 100; then what is in it; then the rating, explained. */}
      <ProductEnergy p={p} />
      {choice ? (
        <AddProductToDiary choice={choice} date={today} defaultMeal={mealForTime(new Date(2000, 0, 1, hour))} />
      ) : (
        <Notice>This product has no nutrition values in Open Food Facts, so it can&apos;t be added with exact numbers. Log it from the label in the food diary.</Notice>
      )}

      <section aria-labelledby="contents-title" className="space-y-1 rounded-2xl border border-border bg-card p-4" data-testid="whats-in-it">
        <h2 id="contents-title" className="font-display text-lg">
          What&apos;s in it
        </h2>
        <ContentsEmpty contents={contents} />
        {contents.status !== "no_ingredient_list" && (
          <>
            <ContentsGroups contents={contents} />
            <div className="border-t border-border/60">
              <ContentsAllergens contents={contents} />
            </div>
            <ContentsNotes contents={contents} />
          </>
        )}
        <p className="pt-1 text-xs text-muted-foreground">{CONTENTS_SOURCE_NOTE}</p>
      </section>
      <IngredientAlertsSection alerts={alerts} hasIngredients={Boolean(p.ingredientsText)} ingredientsLang={p.ingredientsLang} incomplete={p.incomplete.includes("ingredients")} />
      {(!p.ingredientsText || p.incomplete.includes("ingredients")) && (
        <p className="text-sm text-muted-foreground" data-testid="label-check-link">
          Have the package?{" "}
          <Link href="/nutrition/label" className="font-semibold text-gold-highlight underline">
            Check its ingredient label
          </Link>{" "}
          for additives, added sugars and allergens.
        </p>
      )}

      <FoodIqSummary
        score={score}
        enabled={scoreOn}
        positives={positives}
        concerns={concerns}
        unknown={(
          [
            ["sugars", p.per100.sugars_g],
            ["salt", p.per100.salt_g],
            ["saturated fat", p.per100.sat_fat_g],
          ] as const
        )
          .filter(([, v]) => v == null)
          .map(([w]) => w)}
      />
      {scoreOn && <FoodIqBreakdown score={score} />}

      {p.incomplete.length > 0 && (
        <Notice tone="warning">Open Food Facts lists this product&apos;s {p.incomplete.join(", ")} as incomplete. What&apos;s shown may be missing details: check the package.</Notice>
      )}
      {issues.length > 0 && (
        <div data-testid="data-issues">
          <Notice tone="warning">
            <span className="font-semibold">Check this product&apos;s data against the package:</span>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {issues.map((i) => (
                <li key={i.key}>{i.text}</li>
              ))}
            </ul>
          </Notice>
        </div>
      )}
      {p.updatedAt && (
        <p className="text-xs text-muted-foreground" data-testid="data-updated">
          Open Food Facts record last updated {new Date(`${p.updatedAt}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}.
        </p>
      )}

      <FitsYourGoals fit={fit} allowed={goalAnalysis} hasAi={ai} scoreShown={scoreOn} />
      <MacroAnalysis p={p} classes={classes} />

      <section aria-labelledby="alternatives-title" className="space-y-2">
        <h2 id="alternatives-title" className="font-display text-lg">
          Comparable alternatives
        </h2>
        {alternatives.length ? (
          <AlternativesList base={p} items={alternatives} canCompare={plus} scores={altScores} />
        ) : (
          <p className="text-sm text-muted-foreground" data-testid="no-alternatives">
            {search.status === "busy" || search.status === "unavailable"
              ? "Alternatives can't be loaded right now. Try again in a minute."
              : search.status === "no_category"
                ? "This product has no category in Open Food Facts, so comparable products can't be found."
                : "No clearly better product in the same category was found in Open Food Facts."}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Alternatives are real products from the same Open Food Facts category, compared per 100 {p.unit}, suggested only when they do better on Nutri-Score or processing, or on several nutrients{scoreOn ? `, and never when their ${NUTRITION_SCORE_LABEL} is lower` : ""}. Prices and availability aren&apos;t compared.
        </p>
      </section>

      {plus ? (
        <Card data-testid="your-filters">
          <CardHeader>
            <CardTitle className="text-base">Your filters</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <FilterResults results={filterResults} />
            <Link href="/nutrition/scanner#my-filters" className="inline-flex min-h-11 items-center text-sm text-gold-highlight underline">
              Edit my filters
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <Indicators p={p} />
      <NutritionTable p={p} />
      <IngredientsSection p={listed} />
      <AllergensSection p={p} />


      <Card>
        <CardHeader>
          <CardTitle className="text-base">Compare with another product</CardTitle>
        </CardHeader>
        <CardContent>{plus ? <CompareWith base={p.code} /> : <p className="text-sm text-muted-foreground">Side-by-side product comparisons and personal filters are included with Pro All Access.</p>}</CardContent>
      </Card>

      {aiRelease.coach && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Ask AI about this food</CardTitle>
          </CardHeader>
          <CardContent>{ai ? <ExplainProduct code={p.code} /> : <p className="text-sm text-muted-foreground">Asking the AI about a product (how it fits your goals, how it compares, how to fit it into a meal plan) is included with Pro All Access.</p>}</CardContent>
        </Card>
      )}

      <OffDataNotice>
        <a href={`https://world.openfoodfacts.org/product/${p.code}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline">
          View or improve this product on Open Food Facts <ExternalLink className="size-3" aria-hidden />
        </a>
      </OffDataNotice>
    </div>
  );
}
