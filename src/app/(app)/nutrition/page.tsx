import Link from "next/link";
import { NotificationTodaySync } from "@/components/notifications/notification-sync";
import { BarChart3, BookMarked, Camera, ScanBarcode, CalendarClock, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Coffee, Cookie, Moon, Pill, Salad, Scale, ShoppingCart, Sun, Trash2, TrendingUp, type LucideIcon, Star, ChefHat, ShieldCheck } from "lucide-react";
import { ProTag } from "@/components/nutrition/pro-tag";
import { BarSeriesChart } from "@/components/charts/charts";
import { MainHeader } from "@/components/shell/main-header";
import { BudgetForm, CopyMealButton, QuickAddDialog } from "@/components/nutrition/diary-client";
import {
  AddFoodDialog,
  CustomFoodForm,
  GoalsForm,
    SaveMealForm,
  WaterCard,
  type MyFood,
} from "@/components/nutrition/nutrition-client";
import { ActionButton } from "@/components/common/action-button";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress-bar";
import { ProgressRing } from "@/components/ui/progress-ring";
import { addDays, isoDateInTz, isValidIsoDate } from "@/lib/domain/dates";
import { NUTRITION_SCORE_LABEL } from "@/lib/food-iq";
import { progressPct, sumMacros } from "@/lib/domain/nutrition";
import { hasFeature } from "@/lib/domain/plans";
import { getServerSupabase } from "@/lib/supabase/server";
import { dataUnavailable, getUserPlan, outageOnReadError, requireOnboardedUser } from "@/server/auth";
import { isReadOutage } from "@/lib/supabase/read-error";
import { getAiAllowance } from "@/server/services/ai-coach";
import { isFoodSearchConfigured } from "@/server/env";
import { isFlagEnabled } from "@/server/flags";
import { mealPhotoFlagOn } from "@/server/meal-photo";
import { BudgetBasisNotice } from "@/components/nutrition/budget-basis-notice";
import { deleteCustomFoodAction, deleteMealItemAction, markPlannedEatenAction } from "@/server/actions/nutrition";
import { getNutritionDaily } from "@/server/services/progress";
import { loadBudgetContext } from "@/server/services/nutrition-targets";
import { projectWeightKg, remainingCalories, weeksToGoal } from "@/lib/domain/calorie-budget";
import { dayLogged, diaryDayLabel, entryAmount, entryEditNote, formatLongDate, goalDate, monthDay, paceLabel, recentAndFrequent, weeklySummary, weightGoalProgress, workoutMinutes, type DiaryItem } from "@/lib/domain/diary";
import { formatWeight } from "@/lib/domain/units";
import { COMMON_FOODS } from "@/data/foods";
import { EditableMealItem, type EditableItem } from "@/components/nutrition/food-amount";
import { FavoriteStar } from "@/components/nutrition/favorite-star";
import { choiceFromFavorite, isFavoritableKey, type FavoriteRow } from "@/lib/domain/food-favorites";
import { basisFromLegacyItem, defaultUnit, incompleteMacros, sanitizeBasis, unitIdForLabel, type MacroKey } from "@/lib/domain/food-basis";
import { nutrientTotals } from "@/lib/domain/nutrition";
import { usdaCategories } from "@/server/services/usda-local";
import { DIETS, fitsDiet, isDietType } from "@/lib/domain/diets";
import { MEAL_TYPES } from "@/lib/domain/meals";
import { exerciseForDay } from "@/lib/domain/exercise-energy";
import { DayMarkControls } from "@/components/nutrition/day-mark";
import { QuickRelog } from "@/components/nutrition/quick-relog";
import { historyRowText, incompleteByDate, mealHeaderText } from "@/components/nutrition/macro-text";
import { isMinor, NUTRITION_SECTIONS, parseLayoutPrefs, sectionLayout, type NutritionSection } from "@/lib/layout-prefs";

export const metadata = { title: "Nutrition" };

/** A collapsed group of the page's deeper tools: open on demand, nothing removed. */
function Group({ id, title, hint, children, open = false }: { id: string; title: string; hint?: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details id={id} className="group rounded-2xl border border-border bg-card" open={open} data-testid={`group-${id}`}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-lg font-semibold">{title}</span>
          {hint && <span className="block truncate text-sm text-muted-foreground">{hint}</span>}
        </span>
        <ChevronDown className="size-5 shrink-0 text-tone-text transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-4 border-t border-border p-4">{children}</div>
    </details>
  );
}

interface MealRow {
  id: string;
  meal_type: string;
  status: "logged" | "planned";
  name: string | null;
  meal_items: {
    id: string;
    name: string;
    servings: number;
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    is_estimate: boolean;
    fiber_g: number | null;
    sugar_g: number | null;
    sodium_mg: number | null;
    grams: number | null;
    quantity: number | null;
    unit_label: string | null;
    amount_label: string | null;
    source: string | null;
    basis: unknown;
  }[];
}

function fmt(n: number) {
  return Math.round(n * 10) / 10;
}

/** Diary row data for the edit dialog: the stored basis (or one rebuilt from an older entry). */
function editableItem(i: MealRow["meal_items"][number], mealType: string, favoriteKeys: Set<string>): EditableItem {
  const stored = sanitizeBasis(i.basis);
  const basis = stored ?? basisFromLegacyItem(i);
  const savedUnit = stored ? unitIdForLabel(stored, i.unit_label) : null;
  let unitId = "serving";
  let quantity = Number(i.servings);
  if (stored && savedUnit && Number(i.quantity) > 0) {
    unitId = savedUnit;
    quantity = Number(i.quantity);
  } else if (stored && !stored.servingOnly && Number(i.grams) > 0) {
    unitId = stored.liquid ? "ml" : "g";
    quantity = Number(i.grams);
  } else if (stored) {
    ({ unitId, quantity } = defaultUnit(stored));
  }
  const amount = i.amount_label ?? (Number(i.servings) !== 1 ? `${Number(i.servings)} ×` : null);
  // A macro the source didn't list is stored as 0 for the sums; show it as unknown rather than as a real zero.
  const missing = new Set<MacroKey>(stored?.missing ?? []);
  const macro = (k: MacroKey, v: number) => (missing.has(k) ? "—" : String(fmt(v)));
  return {
    id: i.id,
    name: i.name,
    mealType,
    basis,
    quantity,
    unitId,
    isEstimate: i.is_estimate,
    note: entryEditNote(i.source, Boolean(stored)),
    sourceKey: isFavoritableKey(i.source) ? i.source : null,
    source: i.source,
    corrected: Boolean(stored?.corrected),
    values: {
      calories: Number(i.calories),
      protein_g: missing.has("protein_g") ? null : Number(i.protein_g),
      carbs_g: missing.has("carbs_g") ? null : Number(i.carbs_g),
      fat_g: missing.has("fat_g") ? null : Number(i.fat_g),
    },
    favorite: Boolean(i.source && favoriteKeys.has(i.source)),
    summary: `${amount ? `${amount} · ` : ""}${Math.round(Number(i.calories))} kcal · P ${macro("protein_g", Number(i.protein_g))} · C ${macro("carbs_g", Number(i.carbs_g))} · F ${macro("fat_g", Number(i.fat_g))}`,
  };
}

export default async function NutritionPage({ searchParams }: { searchParams: Promise<{ date?: string; add?: string; tab?: string }> }) {
  const sp = await searchParams;
  const { user, profile } = await requireOnboardedUser();
  // The food diary, search, barcode scanning and macros are free on every plan.
  const today = isoDateInTz(new Date(), profile.timezone);
  // A malformed ?date= (e.g. 2026-13-45 from an edited link) falls back to today instead of crashing the page.
  const date = isValidIsoDate(sp.date) ? sp.date : today;
  const supabase = await getServerSupabase();
  const prevDate = addDays(date, -1);
  const [mealsRes, goalsRes, waterRes, foodsRes, templatesRes, plannedRes, history, flag, commonRes, dietRes, prevRes, recentRes, workoutsRes, ctx, categories, favoritesRes, stepsRes, activitiesRes, markRes, planRes, historyMissingRes] = await Promise.all([
    supabase
      .from("meals")
      .select("id, meal_type, status, name, meal_items(id, name, servings, calories, protein_g, carbs_g, fat_g, is_estimate, fiber_g, sugar_g, sodium_mg, grams, quantity, unit_label, amount_label, source, basis)")
      .eq("user_id", user.id)
      .eq("eaten_on", date)
      .eq("is_template", false)
      .order("created_at"),
    supabase.from("nutrition_goals").select("*").eq("user_id", user.id).maybeSingle(),
    supabase.from("water_entries").select("amount_ml").eq("user_id", user.id).eq("recorded_on", date),
    supabase.from("foods").select("id, name, brand, serving_size, serving_unit, calories, protein_g, carbs_g, fat_g, is_estimate, source, basis").eq("owner_id", user.id).order("name"),
    supabase.from("meals").select("id, name, yield_servings, meal_items(calories, protein_g)").eq("user_id", user.id).eq("is_template", true).order("name"),
    supabase
      .from("meals")
      .select("id, eaten_on, meal_type, meal_items(name)")
      .eq("user_id", user.id)
      .eq("status", "planned")
      .eq("is_template", false)
      .gte("eaten_on", today)
      .order("eaten_on")
      .limit(14),
    getNutritionDaily(supabase, user.id, addDays(today, -13), today),
    isFlagEnabled("food_search"),
    supabase.from("foods").select("id, name, brand, serving_size, serving_unit, calories, protein_g, carbs_g, fat_g, is_estimate, source, source_ref").is("owner_id", null).order("name"),
    supabase.from("onboarding_answers").select("diet_type").eq("user_id", user.id).maybeSingle(),
    supabase.from("meals").select("meal_type, meal_items(id)").eq("user_id", user.id).eq("eaten_on", prevDate).eq("status", "logged").eq("is_template", false),
    supabase
      .from("meal_items")
      .select("id, name, calories, protein_g, carbs_g, fat_g, servings, amount_label, created_at, meal:meals!inner(eaten_on, status, is_template)")
      .eq("user_id", user.id)
      .eq("meal.is_template", false)
      .eq("meal.status", "logged")
      .gte("meal.eaten_on", addDays(today, -30))
      .order("created_at", { ascending: false })
      .limit(300),
    supabase
      .from("workout_sessions")
      .select("started_at, ended_at, paused_seconds")
      .eq("user_id", user.id)
      .eq("status", "completed")
      .gte("started_at", `${addDays(date, -1)}T00:00:00Z`)
      .lt("started_at", `${addDays(date, 2)}T00:00:00Z`),
    loadBudgetContext(supabase, user.id),
    usdaCategories(),
    supabase.from("food_favorites").select("food_key, name, detail, basis, is_estimate").eq("user_id", user.id).order("created_at", { ascending: false }).limit(200),
    supabase.from("daily_steps").select("steps").eq("user_id", user.id).eq("day", date).maybeSingle(),
    supabase
      .from("activities")
      .select("kind, distance_m, moving_s, started_at")
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .gte("started_at", `${addDays(date, -1)}T00:00:00Z`)
      .lt("started_at", `${addDays(date, 2)}T00:00:00Z`),
    supabase.from("nutrition_day_marks").select("status").eq("user_id", user.id).eq("day", date).maybeSingle(),
    getUserPlan(user.id),
    // Logged items in the history's 14 days whose source didn't list a macro, so those days' totals read "at least".
    supabase
      .from("meal_items")
      .select("basis, meal:meals!inner(eaten_on, status, is_template)")
      .eq("user_id", user.id)
      .eq("meal.is_template", false)
      .eq("meal.status", "logged")
      .gte("meal.eaten_on", addDays(today, -13))
      .lte("meal.eaten_on", today)
      .not("basis->missing", "is", null)
      .limit(1000),
  ]).catch(outageOnReadError);
  // A loader above that threw for an outage (the 14-day history, the budget) has gone to "try again", not the error page.
  // The day's meals, the goals and the water are the diary itself: a failed read is "try again", never "nothing eaten
  // yet" (which invites logging the same food twice) or "no goal set". The other reads only fill helpers and lists.
  if ([mealsRes, goalsRes, waterRes].some(isReadOutage)) await dataUnavailable();
  // Only to label Pro tools ("Pro" tag) before the tap; each tool still enforces its own plan on the server.
  const planningIncluded = hasFeature(planRes, "meal_planning");
  // Meal photo is behind its own feature flag, off by default (src/server/meal-photo.ts): while it is off nothing on
  // this screen leads to it. When on, it is gated by the AI allowance (as on /nutrition/photo); if that can't be
  // read, show no tag.
  const mealPhoto = await mealPhotoFlagOn();
  const photoAllowance = mealPhoto ? await getAiAllowance(user.id, planRes).catch(() => null) : null;
  const photoIncluded = photoAllowance ? photoAllowance.chatLimit > 0 : true;
  const favorites = ((favoritesRes.data ?? []) as FavoriteRow[]).map(choiceFromFavorite).filter((f): f is NonNullable<typeof f> => f != null);
  const favoriteKeys = new Set(favorites.map((f) => f.key));

  const meals = (mealsRes.data ?? []) as unknown as MealRow[];
  const logged = meals.filter((m) => m.status === "logged");
  const planned = meals.filter((m) => m.status === "planned");
  const totals = sumMacros(logged.flatMap((m) => m.meal_items.map((i) => ({ ...i, calories: Number(i.calories), protein_g: Number(i.protein_g), carbs_g: Number(i.carbs_g), fat_g: Number(i.fat_g) }))));
  const anyEstimate = logged.some((m) => m.meal_items.some((i) => i.is_estimate));
  const nutrients = nutrientTotals(logged.flatMap((m) => m.meal_items));
  // Macros some logged item's source didn't list: their totals are minimums, not complete values.
  const incomplete = incompleteMacros(logged.flatMap((m) => m.meal_items));
  const historyIncomplete = incompleteByDate((historyMissingRes.data ?? []) as unknown as { basis: unknown; meal: { eaten_on: string } }[]);
  const goals = goalsRes.data as { calories: number; protein_g: number; carbs_g: number; fat_g: number; water_ml: number; is_estimate: boolean } | null;
  const water = (waterRes.data ?? []).reduce((s, w) => s + (w.amount_ml as number), 0);
  const myFoods = (foodsRes.data ?? []) as MyFood[];
  const diet = DIETS[isDietType(dietRes.data?.diet_type) ? dietRes.data.diet_type : "balanced"];
  const foodBySlug = new Map(COMMON_FOODS.map((f) => [f.slug, f]));
  const commonFoods = ((commonRes.data ?? []) as (MyFood & { source_ref: string | null })[]).map(({ source_ref, ...f }) => {
    const known = source_ref ? foodBySlug.get(source_ref) : undefined;
    return { ...f, fitsDiet: known ? fitsDiet(known, diet.id) : false };
  });
  const templates = (templatesRes.data ?? []) as unknown as { id: string; name: string; yield_servings: number; meal_items: { calories: number; protein_g: number }[] }[];
  // One serving of each saved meal, for the Add food sheet's "Saved meals" tab.
  const savedMeals = templates.map((t) => {
    const per = Math.max(0.01, Number(t.yield_servings) || 1);
    return {
      id: t.id,
      name: t.name,
      calories: t.meal_items.reduce((s, i) => s + Number(i.calories), 0) / per,
      protein_g: t.meal_items.reduce((s, i) => s + Number(i.protein_g), 0) / per,
    };
  });
  const upcoming = (plannedRes.data ?? []) as unknown as { id: string; eaten_on: string; meal_type: string; meal_items: { name: string }[] }[];
  const label = date === today ? "Today" : new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
  const remoteSearch = isFoodSearchConfigured() && flag;
  const units = profile.unit_system;

  // Previous day's logged meals, for "copy from yesterday".
  const prevCounts = new Map<string, number>();
  for (const m of (prevRes.data ?? []) as unknown as { meal_type: string; meal_items: { id: string }[] }[])
    prevCounts.set(m.meal_type, (prevCounts.get(m.meal_type) ?? 0) + m.meal_items.length);
  const prevTotal = [...prevCounts.values()].reduce((a, b) => a + b, 0);
  const prevLabel = date === today ? "yesterday" : new Date(`${prevDate}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

  // Recent and frequent foods (last 30 days) for one-tap re-logging.
  const { recent, frequent } = recentAndFrequent(
    (
      (recentRes.data ?? []) as unknown as {
        id: string;
        name: string;
        calories: number;
        protein_g: number;
        carbs_g: number;
        fat_g: number;
        servings: number | null;
        amount_label: string | null;
        created_at: string;
      }[]
    ).map(
      (i): DiaryItem => ({
        id: i.id,
        name: i.name,
        calories: Number(i.calories),
        protein_g: Number(i.protein_g),
        carbs_g: Number(i.carbs_g),
        fat_g: Number(i.fat_g),
        loggedAt: i.created_at,
        amount: entryAmount(i.amount_label, i.servings),
      }),
    ),
  );

  // Exercise: estimated calories from this day's finished workouts (strength ≈ 5 MET) at the latest bodyweight.
  const workouts = ((workoutsRes.data ?? []) as { started_at: string; ended_at: string | null; paused_seconds: number }[]).filter(
    (w) => isoDateInTz(new Date(w.started_at), profile.timezone) === date,
  );
  const workoutMins = workouts.reduce((s, w) => s + workoutMinutes(w.started_at, w.ended_at, w.paused_seconds), 0);
  // Runs and walks that day, and the step count: combined without double counting (exercise-energy.ts).
  const dayActivities = ((activitiesRes.data ?? []) as { kind: "run" | "walk"; distance_m: number | null; moving_s: number; started_at: string }[])
    .filter((a) => isoDateInTz(new Date(a.started_at), profile.timezone) === date)
    .map((a) => ({ kind: a.kind, distance_m: a.distance_m == null ? null : Number(a.distance_m), moving_s: Number(a.moving_s) }));
  const steps = stepsRes.data ? Number(stepsRes.data.steps) : null;
  const ex = ctx ? exerciseForDay({ weightKg: ctx.weightKg, activity: ctx.activity, workoutMinutes: workoutMins, activities: dayActivities, steps }) : null;
  const exercise = ex?.total ?? 0;
  const dayMark = (markRes.data?.status as "complete" | "fasted" | undefined) ?? null;
  const food = Math.round(totals.calories);
  const remaining = goals ? remainingCalories(goals.calories, food, exercise) : null;
  const projected = date === today && ctx?.budget ? projectWeightKg(ctx.weightKg, ctx.budget.maintenance, food, exercise, 5) : null;

  // Weekly summary: the last 7 days ending today.
  const week = history.slice(-7);
  const summary = weeklySummary(week, goals?.calories ?? null);

  // Weight goal.
  const weeksLeft = ctx?.budget && ctx.goalWeightKg ? weeksToGoal(ctx.weightKg, ctx.goalWeightKg, ctx.budget.effectiveWeeklyChangeKg) : null;
  // Members under 18 keep the whole food log, macros and water; the weight projection and pace framing are not shown
  // to them (an age-appropriate safeguard, not a limit on anything they can log or do).
  const minor = isMinor(profile.birth_year);
  const h2 = "text-lg font-semibold";

  /** The deeper groups in the member's order (You → Customize); hidden ones are still reachable from Search and their own screens. */
  const nutritionSections = sectionLayout(NUTRITION_SECTIONS, parseLayoutPrefs(profile.layout_prefs).nutrition);
  const groups: Partial<Record<NutritionSection, React.ReactNode>> = {
    budget: (
      <Group key="budget" id="budget" title="Calories remaining & today's estimate" hint={goals && remaining != null ? `${goals.calories} goal · ${food} food · ${exercise} exercise (est.)` : "Set daily targets to see this"}>
        <section aria-labelledby="budget-strip-title" className="rounded-xl border border-tone/40 bg-card-gradient p-4">
          <h3 id="budget-strip-title" className="text-sm font-semibold text-tone-text">
            Calories remaining
          </h3>
          {goals && remaining != null ? (
            <>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-2 text-center [&>div]:min-w-[3.5rem] [&>div]:flex-1" data-testid="budget-equation">
                <div>
                  <p className="font-display text-xl font-bold tabular-nums sm:text-2xl" data-testid="budget-goal">{goals.calories}</p>
                  <p className="text-xs text-muted-foreground">Goal</p>
                </div>
                <span className="text-muted-foreground" aria-hidden>−</span>
                <div>
                  <p className="font-display text-xl font-bold tabular-nums sm:text-2xl" data-testid="budget-food">{food}</p>
                  <p className="text-xs text-muted-foreground">Food</p>
                </div>
                <span className="text-muted-foreground" aria-hidden>+</span>
                <div>
                  <p className="font-display text-xl font-bold tabular-nums sm:text-2xl" data-testid="budget-exercise">{exercise}</p>
                  <p className="text-xs text-muted-foreground">Exercise (est.)</p>
                </div>
                <span className="text-muted-foreground" aria-hidden>=</span>
                <div>
                  <p className={`font-display text-xl font-bold tabular-nums sm:text-2xl ${remaining < 0 ? "text-destructive-foreground" : "text-tone-text"}`} data-testid="budget-remaining">
                    {remaining}
                  </p>
                  <p className="text-xs text-muted-foreground">Remaining</p>
                </div>
              </div>
              <p className="sr-only">
                Goal {goals.calories} minus food {food} plus exercise {exercise} equals {remaining} calories remaining.
              </p>
              <p className="mt-2 text-xs text-muted-foreground">{goals.is_estimate ? "Goal is an estimate." : "Goal is your custom target."}</p>
              {ex ? (
                <div className="mt-2 text-xs text-muted-foreground" data-testid="exercise-breakdown">
                  <p>
                    Exercise (estimate): workouts {ex.workouts}
                    {workouts.length ? ` (${workoutMins} min)` : ""} + runs and walks {ex.activities} + extra steps {ex.steps}.
                  </p>
                  <p className="mt-0.5">
                    {ex.baseline == null
                      ? "Steps aren't added until your daily activity level is set, because we can't tell which steps your budget already covers."
                      : `Your activity level already covers about ${ex.baseline.toLocaleString()} steps a day${ex.stepsFromActivities ? `, and about ${ex.stepsFromActivities.toLocaleString()} steps belong to the runs and walks counted above` : ""}; only steps beyond that add calories (${ex.extraSteps.toLocaleString()} of ${ex.stepCount.toLocaleString()} today), so nothing is counted twice.`}
                  </p>
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">Log your bodyweight to estimate exercise calories.</p>
              )}
              {projected != null && !minor && (
                <p className="mt-2 flex items-start gap-2 rounded-xl border border-border bg-card/60 px-3 py-2 text-sm" data-testid="projection">
                  <TrendingUp className="mt-0.5 size-4 shrink-0 text-tone-text" aria-hidden />
                  <span>
                    If every day were like today, you&apos;d weigh about <span className="font-semibold">{formatWeight(projected, units)}</span> in 5 weeks.
                    <span className="block text-xs text-muted-foreground">An estimate from today&apos;s food and exercise, not a prediction.</span>
                  </span>
                </p>
              )}
            </>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">Set your daily targets below to see your calories remaining.</p>
          )}
        </section>
      </Group>
    ),
    nutrients: (
      <Group key="nutrients" id="nutrients" title="Nutrients" hint="Fiber, sugar and sodium from today's foods">
        <div data-testid="nutrient-totals">
          <h3 id="nutrients-title" className="sr-only">Nutrients</h3>
          {!(nutrients.fiber.count || nutrients.sugar.count || nutrients.sodium.count) ? (
            <p className="text-xs text-muted-foreground">Fiber, sugar and sodium appear here for foods logged from the food database or a barcode.</p>
          ) : (
            <dl className="grid grid-cols-3 gap-2 text-center">
              {(
                [
                  ["Fiber", nutrients.fiber, "g", "nutrient-fiber"],
                  ["Sugar", nutrients.sugar, "g", "nutrient-sugar"],
                  ["Sodium", nutrients.sodium, "mg", "nutrient-sodium"],
                ] as const
              ).map(([l, t, u, id]) => (
                <div key={l} className="rounded-xl border border-border bg-card/60 p-2">
                  <dt className="text-xs text-muted-foreground">{l}</dt>
                  <dd className="font-semibold tabular-nums" data-testid={id}>
                    {t.count ? `${u === "mg" ? Math.round(t.total) : Math.round(t.total * 10) / 10} ${u}` : "—"}
                  </dd>
                  <dd className="text-xs text-muted-foreground">
                    {t.count === nutrients.items ? "all foods" : `from ${t.count} of ${nutrients.items} foods with data`}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </Group>
    ),
    week: (
      <Group key="week" id="week" title="This week & history" hint={summary.daysLogged ? `${summary.average} kcal a day on average` : "Charts and your daily history"}>
        <div className="space-y-2">
          <BarSeriesChart
            title="This week"
            description={goals ? `Calories per day vs your ${goals.calories} kcal goal (before exercise)` : "Calories per day"}
            data={week.map((d) => ({ date: d.date, calories: d.calories }))}
            xKey="date"
            xFormat="weekday"
            decimals={0}
            valueSuffix=" kcal"
            series={[{ key: "calories", label: "Calories" }]}
            referenceLine={goals ? { value: goals.calories, label: "Goal" } : undefined}
            emptyMessage={summary.daysLogged ? "Everything logged this week adds up to 0 kcal." : "Log food this week to see your summary."}
          />
          <dl className="grid grid-cols-3 gap-2 text-center" data-testid="weekly-summary">
            <div className="rounded-xl border border-border bg-card p-2">
              <dt className="text-xs uppercase tracking-widest text-muted-foreground">Daily average</dt>
              <dd className="font-display text-lg font-bold tabular-nums">{summary.daysLogged ? `${summary.average} kcal` : "—"}</dd>
            </div>
            <div className="rounded-xl border border-border bg-card p-2">
              <dt className="text-xs uppercase tracking-widest text-muted-foreground">Under goal</dt>
              <dd className="font-display text-lg font-bold tabular-nums">{goals ? `${summary.under} of ${summary.daysLogged}` : "—"}</dd>
            </div>
            <div className="rounded-xl border border-border bg-card p-2">
              <dt className="text-xs uppercase tracking-widest text-muted-foreground">Over goal</dt>
              <dd className="font-display text-lg font-bold tabular-nums">{goals ? `${summary.over} of ${summary.daysLogged}` : "—"}</dd>
            </div>
          </dl>
          <p className="text-xs text-muted-foreground">
            Averages count only days with food logged ({summary.daysLogged} of the last 7).{" "}
            <Link href="/nutrition/insights" className="font-semibold text-tone-text underline">
              Full weekly insights
            </Link>
          </p>
        </div>
        <BarSeriesChart
          title="Last 14 days"
          description="Calories logged per day"
          data={history.map((d) => ({ date: d.date, calories: d.calories }))}
          xKey="date"
          xFormat="date"
          decimals={0}
          valueSuffix=" kcal"
          series={[{ key: "calories", label: "Calories" }]}
          emptyMessage={history.some(dayLogged) ? "Everything logged in these 14 days adds up to 0 kcal." : "Your daily history will appear here."}
        />
        <section aria-labelledby="history-title">
          <h3 id="history-title" className="mb-2 font-semibold">
            Daily history
          </h3>
          <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
            {[...history].reverse().map((d) => (
              <li key={d.date}>
                <Link href={`/nutrition?date=${d.date}`} className="flex min-h-11 items-center justify-between rounded-lg px-2 hover:bg-elevated">
                  <span className="text-muted-foreground">{diaryDayLabel(d.date, today)}</span>
                  <span className="tabular-nums">
                    {dayLogged(d) ? historyRowText(d, historyIncomplete.get(d.date) ?? []) : "—"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </Group>
    ),
    weight: (
      <Group key="weight" id="weight" title="Weight goal" hint={ctx?.goalWeightKg ? `${formatWeight(ctx.weightKg, units)} now · goal ${formatWeight(ctx.goalWeightKg, units)}` : ctx ? `${formatWeight(ctx.weightKg, units)} now` : "Log your bodyweight to start"}>
        <section aria-labelledby="weight-goal-title">
          <h3 id="weight-goal-title" className="mb-3 flex items-center gap-2 font-semibold">
            <Scale className="size-4 text-tone-text" aria-hidden /> Weight goal
          </h3>
          {ctx ? (
            ctx.goalWeightKg ? (
              <div className="space-y-3">
                <dl className="grid grid-cols-3 gap-2 text-center">
                  {(
                    [
                      ["Start", ctx.startWeightKg],
                      ["Current", ctx.weightKg],
                      ["Goal", ctx.goalWeightKg],
                    ] as const
                  ).map(([l, v]) => (
                    <div key={l} className="rounded-xl border border-border bg-elevated/40 p-2">
                      <dt className="text-xs uppercase tracking-widest text-muted-foreground">{l}</dt>
                      <dd className="font-display text-lg font-bold tabular-nums">{formatWeight(v, units)}</dd>
                    </div>
                  ))}
                </dl>
                <ProgressBar value={weightGoalProgress(ctx.startWeightKg, ctx.weightKg, ctx.goalWeightKg)} label="Progress toward goal weight" />
                <p className="text-sm text-muted-foreground">
                  {weightGoalProgress(ctx.startWeightKg, ctx.weightKg, ctx.goalWeightKg)}% of the way.{" "}
                  {minor
                    ? null
                    : weeksLeft === 0
                      ? "You've reached your goal weight."
                      : weeksLeft != null
                        ? `At ${paceLabel(ctx.budget!.effectiveWeeklyChangeKg, units).toLowerCase()}, estimated goal date ${formatLongDate(goalDate(today, weeksLeft))}.`
                        : "Choose a pace toward your goal below to see an estimated goal date."}
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Current weight {formatWeight(ctx.weightKg, units)}. Set a goal weight under Targets to track progress toward it.
              </p>
            )
          ) : (
            <p className="text-sm text-muted-foreground">Log your bodyweight to start tracking a weight goal.</p>
          )}
          <Button asChild variant="secondary" size="sm" className="mt-3 min-h-11">
            <Link href="/progress/overview#log-weight">Log weight</Link>
          </Button>
        </section>
      </Group>
    ),
    targets: (
      <Group key="targets" id="targets" title="Targets & calorie budget" hint={goals ? `${goals.calories} kcal · P ${goals.protein_g} · C ${goals.carbs_g} · F ${goals.fat_g}${goals.is_estimate ? " (estimate)" : ""}` : "Optional: an estimate from your goal, or your own numbers"}>
        <section aria-labelledby="targets-title">
          <h3 id="targets-title" className="sr-only">
            Daily targets
          </h3>
          <div className="mb-5 space-y-2 rounded-xl border border-border bg-elevated/40 p-4">
            <h4 className="text-sm font-semibold">Calorie budget</h4>
            <p className="text-xs text-muted-foreground">
              Change your goal weight, weekly pace or daily activity and we&apos;ll recalculate your calories and macros (an estimate).
              {ctx?.budget ? ` Maintenance is about ${ctx.budget.maintenance} kcal/day before workouts.` : ""}
            </p>
            <BudgetBasisNotice budget={ctx?.budget} />
            <BudgetForm units={units} goalWeightKg={ctx?.goalWeightKg ?? null} weeklyChangeKg={ctx?.weeklyChangeKg ?? null} activity={ctx?.activity ?? null} />
          </div>
          <h4 className="mb-2 text-sm font-semibold">Custom targets</h4>
          <p className="mb-3 text-xs text-muted-foreground">Prefer your own numbers? Enter them here; they replace the estimate until you recalculate.</p>
          <GoalsForm goals={goals} />
        </section>
      </Group>
    ),
    saved: (
      <Group key="saved" id="saved" title="Saved meals, recipes & my foods" hint={`${templates.length} saved ${templates.length === 1 ? "meal" : "meals"} · ${myFoods.length} of my foods`}>
        <section aria-labelledby="saved-title">
          <h3 id="saved-title" className="mb-1 flex items-center gap-2 font-semibold">
            <BookMarked className="size-5 text-tone-text" aria-hidden /> Saved meals
          </h3>
          <p className="mb-3 text-xs text-muted-foreground">Save any logged meal above with “Save as meal”, then log or plan it for any date.</p>
          <Link href="/nutrition/saved-meals" className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-border bg-elevated/40 px-3 py-2 text-body hover:border-tone/60">
            <span>
              {templates.length ? `${templates.length} saved ${templates.length === 1 ? "meal" : "meals"}` : "No saved meals yet"}
            </span>
            <ChevronRight className="size-4 text-tone-text" aria-hidden />
          </Link>
          <Link href="/nutrition/recipes" className="mt-2 flex min-h-11 items-center justify-between gap-2 rounded-xl border border-border bg-elevated/40 px-3 py-2 text-body hover:border-tone/60">
            <span className="min-w-0 flex-1">Recipes: build from ingredients with servings</span>
            {!planningIncluded && <ProTag />}
            <ChevronRight className="size-4 shrink-0 text-tone-text" aria-hidden />
          </Link>
          {upcoming.length > 0 && (
            <div className="mt-5">
              <h4 className="mb-2 text-sm font-semibold">Meal plan · upcoming</h4>
              <ul className="space-y-1 text-sm">
                {upcoming.map((m) => (
                  <li key={m.id}>
                    <Link href={`/nutrition?date=${m.eaten_on}`} className="flex min-h-11 items-center justify-between rounded-lg px-2 hover:bg-elevated">
                      <span className="text-muted-foreground">
                        {diaryDayLabel(m.eaten_on, today)} · <span className="capitalize">{m.meal_type}</span>
                      </span>
                      <span className="truncate pl-3">{m.meal_items.map((i) => i.name).join(", ")}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
        <section aria-labelledby="foods-title" className="border-t border-border pt-4">
          <h3 id="foods-title" className="mb-3 flex items-center gap-2 font-semibold">
            <Salad className="size-5 text-tone-text" aria-hidden /> My foods
          </h3>
          <CustomFoodForm />
          {myFoods.length > 0 && (
            <ul className="mt-5 divide-y divide-border">
              {myFoods.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{f.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {f.serving_size} {f.serving_unit} · {f.calories} kcal{f.is_estimate ? " · estimate" : ""}
                      {f.source === "usda" ? " · USDA" : ""}
                    </span>
                  </span>
                  <ActionButton action={deleteCustomFoodAction} fields={{ id: f.id }} size="icon" variant="ghost" aria-label={`Delete ${f.name}`} confirmMessage={`Delete ${f.name} from My foods?`} confirmDetail="Entries you already logged stay in your diary." confirmLabel="Delete">
                    <Trash2 aria-hidden />
                  </ActionButton>
                </li>
              ))}
            </ul>
          )}
        </section>
      </Group>
    ),
    tools: (
      <Group key="tools" id="tools" title="More tools" hint={`${NUTRITION_SCORE_LABEL}, ${mealPhoto ? "meal photo, " : ""}planner, grocery list, insights, supplements, your diet`}>
        <nav aria-label="Food tools" className="grid grid-cols-2 gap-2">
          {/* The Nutrition Score analyser: one row. Logging a barcode is the Scan barcode tile at the top. */}
          <Link
            href="/nutrition/scanner"
            className="col-span-2 flex min-h-14 items-center gap-3 rounded-xl border border-tone/40 bg-elevated/40 px-3 py-2 hover:border-tone/60"
            data-testid="food-iq-cta"
          >
            <ScanBarcode className="size-5 shrink-0 text-tone-text" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block text-body font-semibold">{NUTRITION_SCORE_LABEL}</span>
              <span className="block text-sm text-muted-foreground">Check a packaged food&apos;s label and ingredients. It reads the label; it doesn&apos;t test the food.</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-tone-text" aria-hidden />
          </Link>
          {(
            [
              ...(mealPhoto ? ([[`/nutrition/photo?date=${date}`, "Meal photo", Camera, !photoIncluded]] as const) : []),
              ["/nutrition/planner", "Meal planner", CalendarDays, !planningIncluded],
              ["/nutrition/grocery", "Grocery list", ShoppingCart, !planningIncluded],
              ["/nutrition/insights", "Insights", BarChart3, false],
              ["/nutrition/supplements", "Supplements", Pill, false],
            ] as const
          ).map(([href, text, Icon, pro]) => (
            <Link key={href} href={href} className="flex min-h-12 items-center gap-2 rounded-xl border border-border bg-elevated/40 px-3 text-body font-medium hover:border-tone/60">
              <Icon className="size-4 shrink-0 text-tone-text" aria-hidden />
              <span className="min-w-0 flex-1">{text}</span>
              {pro && <ProTag />}
            </Link>
          ))}
        </nav>
        <Link href="/nutrition/diets" className="lift flex min-h-14 items-center justify-between gap-3 rounded-xl border border-tone/40 bg-card-gradient p-4">
          <span>
            <span className="text-sm font-semibold text-tone-text">Your diet</span>
            <span className="mt-1 block text-lg font-semibold">{diet.name}</span>
            <span className="block text-sm text-muted-foreground">{diet.eatingWindow ?? diet.tagline}</span>
          </span>
          <span className="shrink-0 text-sm font-semibold text-tone-text">Change</span>
        </Link>
      </Group>
    ),
  };

  return (
    <div className="space-y-4">
      <MainHeader title="Nutrition" />
      {date === today && (
        <NotificationTodaySync
          today={today}
          done={{
            breakfast: logged.some((m) => m.meal_type === "breakfast"),
            lunch: logged.some((m) => m.meal_type === "lunch"),
            dinner: logged.some((m) => m.meal_type === "dinner"),
            snack: logged.some((m) => m.meal_type === "snack"),
            water: Boolean(goals?.water_ml) && water >= (goals?.water_ml ?? 0),
          }}
        />
      )}
      <nav className="-mt-3 flex items-center justify-center gap-3" aria-label="Choose day">
        <Button asChild variant="secondary" size="icon" className="rounded-full" aria-label="Previous day">
          <Link href={`/nutrition?date=${addDays(date, -1)}`}>
            <ChevronLeft aria-hidden />
          </Link>
        </Button>
        <div className="min-w-32 text-center">
          <p className="font-display text-xl font-bold">{label}</p>
          {date !== today && (
            <Link href="/nutrition" className="inline-flex min-h-11 items-center text-sm text-tone-text hover:underline">
              Back to today
            </Link>
          )}
        </div>
        <Button asChild variant="secondary" size="icon" className="rounded-full" aria-label="Next day">
          <Link href={`/nutrition?date=${addDays(date, 1)}`}>
            <ChevronRight aria-hidden />
          </Link>
        </Button>
      </nav>

      {/* The day at a glance comes first: calories eaten, the goal and what is left, the three macros and water.
          Logging sits directly beneath it, then the meals. */}
      <section id="totals" className="rounded-2xl border border-border bg-card p-4" aria-labelledby="totals-title" data-testid="nutrition-summary">
        <h2 id="totals-title" className="sr-only">
          Daily totals
        </h2>
        <div className="flex items-center gap-4" data-tone="energy">
          <ProgressRing
            size={132}
            stroke={11}
            ariaLabel="Calories eaten of daily goal"
            value={progressPct(totals.calories, goals?.calories ?? 0)}
            label={
              <span className={`font-display text-[1.75rem] font-bold leading-none tabular-nums ${remaining != null && remaining < 0 ? "text-destructive-foreground" : ""}`} data-testid="summary-ring-value">
                {(remaining != null ? Math.abs(remaining) : food).toLocaleString()}
              </span>
            }
            sublabel={<span className="mt-1 block text-xs text-foreground/90">{remaining == null ? "kcal eaten" : remaining < 0 ? "kcal over" : "kcal left"}</span>}
          />
          <dl className="min-w-0 flex-1 divide-y divide-border text-body" data-testid="summary-calories">
            <div className="flex items-baseline justify-between gap-2 pb-2">
              <dt className="text-muted-foreground">Eaten</dt>
              <dd className="font-display text-xl font-bold tabular-nums" data-testid="summary-eaten">
                {food.toLocaleString()} <span className="text-xs font-medium text-muted-foreground">kcal</span>
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-2 py-2">
              <dt className="text-muted-foreground">Goal</dt>
              <dd className="font-display text-xl font-bold tabular-nums" data-testid="summary-goal">
                {goals ? goals.calories.toLocaleString() : "—"} {goals && <span className="text-xs font-medium text-muted-foreground">kcal</span>}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-2 pt-2">
              <dt className="text-muted-foreground">{exercise ? "Exercise (est.)" : "Remaining"}</dt>
              <dd className={`font-display text-xl font-bold tabular-nums ${exercise ? "" : remaining != null && remaining < 0 ? "text-destructive-foreground" : "text-tone-text"}`} data-testid="summary-third">
                {exercise ? `+${exercise.toLocaleString()}` : remaining != null ? remaining.toLocaleString() : "—"}{" "}
                {(exercise || remaining != null) && <span className="text-xs font-medium text-muted-foreground">kcal</span>}
              </dd>
            </div>
          </dl>
        </div>
        {goals && remaining != null && (
          <p className="mt-3 text-sm text-muted-foreground">
            {exercise ? (
              <>
                <span className={`font-semibold tabular-nums ${remaining < 0 ? "text-destructive-foreground" : "text-tone-text"}`}>{Math.abs(remaining).toLocaleString()}</span> kcal{" "}
                {remaining < 0 ? "over" : "left"} after {exercise.toLocaleString()} from exercise.{" "}
              </>
            ) : null}
            <a href="#budget" className="font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-tone-text">
              How this is worked out
            </a>
          </p>
        )}
        <dl className="mt-4 grid grid-cols-3 gap-3" data-testid="summary-macros">
          {(
            [
              ["Protein", totals.protein_g, goals?.protein_g, "protein_g", "bg-ice"],
              ["Carbs", totals.carbs_g, goals?.carbs_g, "carbs_g", "bg-amber"],
              ["Fat", totals.fat_g, goals?.fat_g, "fat_g", "bg-purple"],
            ] as const
          ).map(([l, v, g, key, bar]) => (
            <div key={l} className="min-w-0">
              <dt className="text-sm font-semibold">{l}</dt>
              <dd className="mt-0.5 text-sm tabular-nums text-muted-foreground" data-incomplete={incomplete.includes(key) ? "true" : undefined}>
                {incomplete.includes(key) ? <span title="At least: some entries don't list this macro">≥ </span> : null}
                <span className="font-semibold text-foreground">{Math.round(v)}</span>
                {g ? ` / ${g}` : ""} g
              </dd>
              <dd className="mt-1.5">
                <ProgressBar value={g ? progressPct(v, g) : 0} label={`${l} progress`} barClassName={bar} />
              </dd>
            </div>
          ))}
        </dl>
        {anyEstimate && <p className="mt-3 text-sm text-muted-foreground">Includes estimated entries (marked “estimate”).</p>}
        {incomplete.length > 0 && (
          <p className="mt-2 text-sm text-muted-foreground" data-testid="incomplete-macros">
            {incomplete.map((k) => ({ protein_g: "Protein", carbs_g: "Carbs", fat_g: "Fat" })[k]).join(", ")} {incomplete.length === 1 ? "is" : "are"} a minimum: some entries don&apos;t list{" "}
            {incomplete.length === 1 ? "it" : "them"} (shown as “—”).
          </p>
        )}
        {!goals && (
          <p className="mt-2 text-sm text-muted-foreground">
            No daily target set: log food without counting, or set one under{" "}
            <a href="#targets" className="font-semibold text-tone-text underline">
              Targets &amp; calorie budget
            </a>
            .
          </p>
        )}
        {nutritionSections.includes("water") && (
          <div className="mt-4 border-t border-border pt-4" aria-labelledby="water-title" role="group" data-tone="hydration">
            <h3 id="water-title" className="sr-only">
              Water
            </h3>
            <WaterCard date={date} totalMl={water} goalMl={goals?.water_ml ?? null} />
          </div>
        )}
      </section>

      {/* Logging: the ways to add food, each a full-height button, directly under the day's summary. Meal photo is
          the third only while its feature flag is on; without it the two share the row. */}
      <div className={mealPhoto ? "grid grid-cols-3 gap-3" : "grid grid-cols-2 gap-3"} data-testid="log-actions">
        {/* Add food, and Scan barcode (the same sheet, on its Scan tab: logging, not the Nutrition Score analyser,
            which stays under More tools). */}
        <AddFoodDialog
          date={date}
          dayLabel={label}
          myFoods={myFoods}
          commonFoods={commonFoods}
          remoteSearch={remoteSearch}
          categories={categories}
          dietName={diet.name}
          recent={recent}
          frequent={frequent}
          favorites={favorites}
          savedMeals={savedMeals}
          autoOpen={sp.add === "1"}
          initialTab={sp.tab}
          scanTile
        />
        {mealPhoto && (
          <Button asChild variant="secondary" className="relative h-auto min-h-[4.75rem] flex-col gap-1.5 whitespace-normal rounded-2xl border-border bg-card px-1 py-3 text-center text-sm hover:border-tone/60 [&_svg]:size-6 [&_svg]:text-tone-text">
            <Link href={`/nutrition/photo?date=${date}`} data-testid="meal-photo-tile">
              <Camera aria-hidden /> Meal photo
              {!photoIncluded && <ProTag className="absolute right-1.5 top-1.5" />}
            </Link>
          </Button>
        )}
      </div>


      {/* The places members go next, one tap from the dashboard instead of inside a folded group. */}
      <nav aria-label="Nutrition shortcuts" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]" data-testid="nutrition-shortcuts">
        {(
          [
            [`/nutrition?date=${date}&add=1&tab=favorites`, "Favorites", Star, false],
            ["/nutrition/recipes", "Recipes", ChefHat, !planningIncluded],
            ["/nutrition/planner", "Meal planner", CalendarDays, !planningIncluded],
            ["/nutrition/saved-meals", "Saved meals", BookMarked, false],
            ["/nutrition/scanner", "Food quality", ShieldCheck, false],
            ["/nutrition/grocery", "Grocery list", ShoppingCart, !planningIncluded],
          ] as const
        ).map(([href, text, Icon, pro]) => (
          <Link
            key={href}
            href={href}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-border bg-card px-3.5 text-sm font-medium hover:border-tone/60"
          >
            <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            {text}
            {pro && <ProTag />}
          </Link>
        ))}
      </nav>

      {nutritionSections.includes("relog") && <QuickRelog date={date} recent={recent} frequent={frequent} max={4} />}

      <section aria-labelledby="meals-title" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="meals-title" className={h2}>
            Meals
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <QuickAddDialog date={date} dayLabel={label} />
            {prevTotal > 0 && <CopyMealButton fromDate={prevDate} toDate={date} label={date === today ? "Copy yesterday" : `Copy all from ${prevLabel}`} />}
          </div>
        </div>
        {logged.length === 0 && planned.length === 0 && (
          <p className="text-sm text-muted-foreground">Nothing logged yet. Use &ldquo;Add food&rdquo; to search, pick a recent or saved food, or quick add calories.</p>
        )}
        {MEAL_TYPES.map(([type, title]) => {
          const MealIcon: LucideIcon = { breakfast: Coffee, lunch: Sun, dinner: Moon, snack: Cookie }[type];
          const ms = logged.filter((m) => m.meal_type === type);
          const items = ms.flatMap((m) => m.meal_items);
          const prevCount = prevCounts.get(type) ?? 0;
          return (
            <div key={type} className={`rounded-2xl border border-border bg-card ${items.length ? "p-4" : "px-4 py-3"}`} data-testid={`meal-${type}`}>
              <div className={`flex items-center gap-3 ${items.length ? "mb-2" : ""}`}>
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-tone/10 text-tone-text" aria-hidden>
                  <MealIcon className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold">{title}</h3>
                  <p className="text-sm tabular-nums text-muted-foreground">
                    {items.length > 0 ? mealHeaderText(items) : "Nothing logged"}
                  </p>
                </div>
              </div>
              {items.length > 0 && (
                <ul className="divide-y divide-border">
                  {items.map((i) => (
                    <li key={i.id} className="flex items-center justify-between gap-3 py-1">
                      <EditableMealItem item={editableItem(i, type, favoriteKeys)} />
                      {isFavoritableKey(i.source) && (
                        <FavoriteStar
                          food={{ key: i.source, name: i.name, basis: sanitizeBasis(i.basis) ?? basisFromLegacyItem(i), isEstimate: i.is_estimate }}
                          initial={favoriteKeys.has(i.source)}
                        />
                      )}
                      <ActionButton
                        action={deleteMealItemAction}
                        fields={{ id: i.id }}
                        size="icon"
                        variant="ghost"
                        aria-label={`Remove ${i.name}`}
                        confirmMessage={`Remove ${i.name} from ${title.toLowerCase()}?`}
                        confirmDetail="Your totals for the day update right away."
                        confirmLabel="Remove"
                      >
                        <Trash2 aria-hidden />
                      </ActionButton>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-1">
                <QuickAddDialog date={date} dayLabel={label} mealType={type} compact />
                {prevCount > 0 && (
                  <CopyMealButton fromDate={prevDate} toDate={date} mealType={type} label={`Copy ${prevLabel} (${prevCount}) for ${title.toLowerCase()}`} shortLabel={`Copy ${prevLabel} (${prevCount})`} />
                )}
              </div>
              {ms[0] && items.length > 0 && (
                <details className="mt-2 border-t border-border pt-1">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm font-semibold text-tone-text [&::-webkit-details-marker]:hidden">Save as meal</summary>
                  <div className="pb-2">
                    <SaveMealForm mealIds={ms.map((m) => m.id)} defaultName={`${title}, ${monthDay(date)}`} />
                  </div>
                </details>
              )}
            </div>
          );
        })}
        {planned.length > 0 && (
          <div className="rounded-2xl border border-dashed border-tone/40 bg-card/60 p-4">
            <h3 className="mb-2 flex items-center gap-2 font-semibold">
              <CalendarClock className="size-4 text-tone-text" aria-hidden /> Planned for this day
            </h3>
            <ul className="space-y-2">
              {planned.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3">
                  <span className="text-sm">
                    <span className="font-semibold capitalize">{m.meal_type}</span>: {m.meal_items.map((i) => i.name).join(", ")}
                  </span>
                  <ActionButton action={markPlannedEatenAction} fields={{ mealId: m.id }} size="sm" variant="secondary" className="min-h-11">
                    Mark eaten
                  </ActionButton>
                </li>
              ))}
            </ul>
          </div>
        )}
        {/* Below the meals: "Mark day complete" once food is logged. On an empty day only "I ate nothing this day",
            and not at all for a member who hasn't logged any food yet. */}
        {(food > 0 || dayMark || recent.length > 0) && <DayMarkControls date={date} mark={dayMark} hasFood={food > 0} />}
      </section>

      {nutritionSections.some((x) => x in groups) && (
        <>
          {/* The deeper tools, each a group that opens on demand, in the order the member chose. Nothing here is new or removed. */}
          <h2 className="pt-2 text-sm font-semibold uppercase tracking-[0.14em] text-muted-foreground">More</h2>
          {nutritionSections.filter((x) => x in groups).map((x) => groups[x])}
        </>
      )}
    </div>
  );
}
