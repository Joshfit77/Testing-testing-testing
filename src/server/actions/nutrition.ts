"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServerSupabase } from "@/lib/supabase/server";
import { actionError, actionInvalid, actionOk, type ActionState } from "@/lib/action-state";
import { DIET_TYPES, DIETS } from "@/lib/domain/diets";
import { rateTowardGoal, type WeeklyRateKg } from "@/lib/domain/calorie-budget";
import { budgetSettingsSchema, customFoodSchema, mealTypeSchema, nutritionGoalsSchema, savedMealSchema, waterSchema } from "@/lib/validation/schemas";
import { assertFeature, AuthUnavailableError, DataUnavailableError, EntitlementError, requireUser } from "@/server/auth";
import { OffUnavailableError } from "@/server/services/open-food-facts";
import { basisFromLegacyItem, correctedEntry, sanitizeBasis, typedEntryBasis } from "@/lib/domain/food-basis";
import { amountFields, pickedFoodSchema, resolvePickedFood } from "@/server/services/food-resolve";
import { amountColumns, derivedClientId, findOrCreateMeal, ITEM_COLUMNS, LIMITS_ERROR, scaleItem, withinLimits, type MealItemRow } from "@/server/services/diary-write";
import { isRepeatOf } from "@/server/services/idempotency";
import { logError } from "@/server/log";
import { estimateAndSaveTargets } from "@/server/services/nutrition-targets";
import { FAVORITE_KEY_PATTERN } from "@/lib/domain/food-favorites";
import { loggedMessage, type LogResult } from "@/lib/domain/diary";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuid = z.string().uuid();

async function nutritionCtx() {
  const user = await requireUser();
  await assertFeature(user.id, "nutrition_tracking");
  return { user, supabase: await getServerSupabase() };
}

function guard(err: unknown, scope: string): ActionState {
  // The member's data couldn't be read (checked before the sign-in case, which it extends): nothing was saved.
  if (err instanceof DataUnavailableError) return actionError("Couldn't load your account just now (you're still signed in). Nothing was saved. Please try again in a moment.");
  // Supabase Auth couldn't be reached: the member is still signed in, and nothing was saved.
  if (err instanceof AuthUnavailableError) return actionError("Couldn't check your sign-in just now (you're still signed in). Nothing was saved. Please try again in a moment.");
  if (err instanceof EntitlementError) return actionError("Food logging isn't available on your account right now.");
  if (err instanceof OffUnavailableError) return actionError("Open Food Facts isn't responding right now. Try again in a moment.");
  logError(scope, err);
  return actionError("Something went wrong. Please try again.");
}

const amount = amountFields;

/** The diary rows an earlier send of the same attempt already added (looked up by the client ids it was given). */
async function alreadyLogged(supabase: Awaited<ReturnType<typeof getServerSupabase>>, userId: string, clientIds: string[]): Promise<string[]> {
  const { data } = await supabase.from("meal_items").select("id").eq("user_id", userId).in("client_id", clientIds);
  return ((data ?? []) as { id: string }[]).map((r) => r.id);
}

const logFoodInput = z.union([
  pickedFoodSchema,
  z.object({
    source: z.literal("manual"),
    name: z.string().trim().min(1).max(160),
    calories: z.number().min(0).max(10000),
    protein_g: z.number().min(0).max(1000),
    carbs_g: z.number().min(0).max(2000),
    fat_g: z.number().min(0).max(1000),
    isEstimate: z.boolean(),
    /** Macros the member left blank: stored as "not listed" so totals say "at least", never as a real zero. */
    missing: z.array(z.enum(["protein_g", "carbs_g", "fat_g"])).max(3).optional(),
  }),
]);

const logFoodSchema = z.object({
  date: isoDate,
  mealType: mealTypeSchema,
  status: z.enum(["logged", "planned"]),
  /** Generated on the device per attempt, so a retried or double-sent request can't log the item twice. */
  clientId: z.string().uuid().optional(),
  item: logFoodInput,
});

/**
 * Every log returns the ids of the diary rows it added (`itemIds`), so "Undo" next to the confirmation removes
 * exactly those rows and nothing else (`undoLoggedItemsAction`).
 */
export async function logFoodAction(input: unknown): Promise<LogResult> {
  try {
    const { user, supabase } = await nutritionCtx();
    const parsed = logFoodSchema.safeParse(input);
    if (!parsed.success) return actionInvalid(parsed.error);
    const { date, mealType, status, item, clientId } = parsed.data;

    let row: MealItemRow;
    if (item.source === "manual") {
      row = {
        food_id: null,
        name: item.name,
        servings: 1,
        is_estimate: item.isEstimate,
        // Whole kcal, as every diary row is shown: the day's total then always equals the sum of the rows on screen.
        calories: Math.round(item.calories),
        protein_g: item.protein_g,
        carbs_g: item.carbs_g,
        fat_g: item.fat_g,
        fiber_g: null,
        sugar_g: null,
        sodium_mg: null,
        grams: null,
        quantity: null,
        unit_label: null,
        amount_label: null,
        source: "custom",
        basis: typedEntryBasis(item),
      };
    } else {
      // Nutrition values are always re-read server-side — never trusted from the client.
      const resolved = await resolvePickedFood(supabase, user.id, item);
      if (!resolved.ok) return actionError(resolved.error);
      const { basis, quantity, unitId, ...rest } = resolved.food;
      const meta = { food_id: rest.food_id, name: rest.name, is_estimate: rest.is_estimate, source: rest.source };
      const cols = amountColumns(basis, quantity, unitId);
      if (!cols) return actionError("Choose one of the units listed for this food.");
      if (!withinLimits(cols)) return actionError(LIMITS_ERROR);
      row = { ...meta, name: meta.name.slice(0, 160), ...cols };
    }
    const mealId = await findOrCreateMeal(supabase, user.id, date, mealType, status);
    const { data: inserted, error } = await supabase
      .from("meal_items")
      .insert({ meal_id: mealId, user_id: user.id, client_id: clientId ?? null, ...row })
      .select("id")
      .single();
    const message = loggedMessage({ name: row.name, amount: row.amount_label, mealType, planned: status === "planned" });
    // The same attempt arriving twice: the first insert won, so this one is already done (and Undo removes that row).
    if (isRepeatOf(error, clientId)) {
      const { data: first } = await supabase.from("meal_items").select("id").eq("user_id", user.id).eq("client_id", clientId).maybeSingle();
      return { ...actionOk(message), itemIds: first ? [first.id as string] : [] };
    }
    if (error) throw error;
    revalidatePath("/nutrition");
    revalidatePath("/home");
    return { ...actionOk(message), itemIds: inserted ? [inserted.id as string] : [] };
  } catch (err) {
    return guard(err, "nutrition.log");
  }
}

/**
 * Correct a logged entry's values (for the amount logged) when the source is wrong: a mislabelled product, a
 * database entry that doesn't match the pack. The member's numbers replace the source's for this one entry, which
 * is then marked "Corrected by you"; later changes to its amount scale from the corrected values. A macro left
 * blank becomes "not listed". Fibre, sugar and sodium from the old source are dropped rather than kept beside
 * numbers they no longer belong to.
 */
export async function correctMealItemAction(input: unknown): Promise<ActionState> {
  try {
    const { user, supabase } = await nutritionCtx();
    const macro = z.number().min(0).max(9_999).nullable();
    const parsed = z.object({ id: uuid, calories: z.number().min(0).max(99_999), protein_g: macro, carbs_g: macro, fat_g: macro }).safeParse(input);
    if (!parsed.success) return actionError("Enter calories, and macros as numbers of grams or left blank.");
    const { id, calories, ...macros } = parsed.data;
    const { data: item } = await supabase
      .from("meal_items")
      .select("id, name, servings, quantity, grams, calories, protein_g, carbs_g, fat_g, basis, meal:meals!inner(is_template)")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!item) return actionError("That entry couldn't be found. It may have been deleted.");
    if ((item.meal as unknown as { is_template: boolean }).is_template) return actionError("Saved meals can't be edited here.");
    const existing = sanitizeBasis(item.basis) ?? basisFromLegacyItem(item as unknown as Parameters<typeof basisFromLegacyItem>[0]);
    const corrected = correctedEntry(existing, { grams: item.grams == null ? null : Number(item.grams), servings: Number(item.servings), quantity: item.quantity == null ? null : Number(item.quantity) }, { calories, ...macros });
    const { error } = await supabase
      .from("meal_items")
      .update({ ...corrected.columns, fiber_g: null, sugar_g: null, sodium_mg: null, is_estimate: false, basis: corrected.basis })
      .eq("id", id)
      .eq("user_id", user.id);
    if (error) throw error;
    revalidatePath("/nutrition");
    revalidatePath("/home");
    return actionOk(`Corrected ${item.name as string}.`);
  } catch (err) {
    return guard(err, "nutrition.correct_item");
  }
}

/**
 * Edit a logged item MyFitnessPal-style: change the amount, unit or meal. Nutrition is recomputed on the
 * server from the item's stored basis (entries from before amounts were stored scale by servings).
 */
export async function updateMealItemAction(input: unknown): Promise<ActionState> {
  try {
    const { user, supabase } = await nutritionCtx();
    const parsed = z.object({ id: uuid, mealType: mealTypeSchema, ...amount }).safeParse(input);
    if (!parsed.success) return actionError("Enter an amount greater than zero.");
    const { id, mealType, quantity, unitId } = parsed.data;
    const { data: item } = await supabase
      .from("meal_items")
      .select("id, meal_id, name, servings, calories, protein_g, carbs_g, fat_g, basis, meal:meals!inner(id, eaten_on, meal_type, status, is_template)")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!item) return actionError("That entry couldn't be found. It may have been deleted.");
    const meal = item.meal as unknown as { id: string; eaten_on: string; meal_type: string; status: "logged" | "planned"; is_template: boolean };
    if (meal.is_template) return actionError("Saved meals can't be edited here.");
    const basis = sanitizeBasis(item.basis) ?? basisFromLegacyItem(item as unknown as Parameters<typeof basisFromLegacyItem>[0]);
    const cols = amountColumns(basis, quantity, unitId);
    if (!cols) return actionError("Choose one of the units listed for this food.");
    if (!withinLimits(cols)) return actionError(LIMITS_ERROR);
    const mealId = mealType === meal.meal_type ? meal.id : await findOrCreateMeal(supabase, user.id, meal.eaten_on, mealType, meal.status);
    const { error } = await supabase.from("meal_items").update({ ...cols, meal_id: mealId }).eq("id", id).eq("user_id", user.id);
    if (error) throw error;
    if (mealId !== meal.id) {
      const { count } = await supabase.from("meal_items").select("id", { count: "exact", head: true }).eq("meal_id", meal.id);
      if (!count) await supabase.from("meals").delete().eq("id", meal.id).eq("user_id", user.id).eq("is_template", false);
    }
    revalidatePath("/nutrition");
    revalidatePath("/home");
    return actionOk(`Updated ${item.name as string} (${cols.amount_label}).`);
  } catch (err) {
    return guard(err, "nutrition.update_item");
  }
}

/** Removes a diary meal (never a saved meal) once its last item is gone. */
async function removeEmptyMeals(supabase: Awaited<ReturnType<typeof getServerSupabase>>, userId: string, mealIds: string[]) {
  for (const mealId of new Set(mealIds)) {
    const { count } = await supabase.from("meal_items").select("id", { count: "exact", head: true }).eq("meal_id", mealId);
    if (!count) await supabase.from("meals").delete().eq("id", mealId).eq("user_id", userId).eq("is_template", false);
  }
}

export async function deleteMealItemAction(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return { ok: false, error: "That item wasn't found." };
  const supabase = await getServerSupabase();
  const { data: item } = await supabase.from("meal_items").select("meal_id").eq("id", id.data).eq("user_id", user.id).maybeSingle();
  // A failed delete must say so (the delete button shows the error instead of quietly refreshing).
  const { error } = await supabase.from("meal_items").delete().eq("id", id.data).eq("user_id", user.id);
  if (error) {
    logError("nutrition.delete_item", error);
    return { ok: false, error: "Couldn't remove that item. Please try again." };
  }
  if (item) await removeEmptyMeals(supabase, user.id, [item.meal_id as string]);
  revalidatePath("/nutrition");
  revalidatePath("/home");
  return { ok: true };
}

/**
 * "Undo" right after logging: removes exactly the diary rows that log returned (`itemIds`), only the signed-in
 * member's (scoped by user id here, and by row-level security in the database), never a saved meal's items.
 */
export async function undoLoggedItemsAction(input: unknown): Promise<ActionState> {
  try {
    const user = await requireUser();
    const parsed = z.object({ ids: z.array(uuid).min(1).max(200) }).safeParse(input);
    if (!parsed.success) return actionError("There's nothing to undo.");
    const supabase = await getServerSupabase();
    const { data: rows } = await supabase
      .from("meal_items")
      .select("id, meal_id, meal:meals!inner(is_template)")
      .eq("user_id", user.id)
      .eq("meal.is_template", false)
      .in("id", parsed.data.ids);
    const ids = ((rows ?? []) as { id: string; meal_id: string }[]).map((r) => r.id);
    if (!ids.length) return actionOk("Already removed.");
    const { error } = await supabase.from("meal_items").delete().eq("user_id", user.id).in("id", ids);
    if (error) throw error;
    await removeEmptyMeals(supabase, user.id, ((rows ?? []) as { meal_id: string }[]).map((r) => r.meal_id));
    revalidatePath("/nutrition");
    revalidatePath("/home");
    return actionOk(ids.length === 1 ? "Undone: removed from your diary." : `Undone: ${ids.length} items removed from your diary.`);
  } catch (err) {
    return guard(err, "nutrition.undo_log");
  }
}

/**
 * "Mark eaten" on a planned diary meal. When that date already has a logged meal of the same type, the planned items
 * move into it (one update, so they all move or none do) and the emptied planned meal is removed; otherwise the
 * planned meal itself becomes the logged one. Either way the day has one logged meal of that type, so its card and
 * "Save as meal" cover everything in it.
 */
export async function markPlannedEatenAction(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const id = uuid.safeParse(formData.get("mealId"));
  if (!id.success) return { ok: false, error: "That meal wasn't found." };
  const supabase = await getServerSupabase();
  const failed = (err: unknown) => {
    logError("nutrition.mark_eaten", err);
    return { ok: false, error: "Couldn't mark that meal as eaten. Please try again." };
  };
  const { data: planned, error: readErr } = await supabase
    .from("meals")
    .select("id, eaten_on, meal_type")
    .eq("id", id.data)
    .eq("user_id", user.id)
    .eq("status", "planned")
    .eq("is_template", false)
    .maybeSingle();
  if (readErr) return failed(readErr);
  if (planned) {
    // The first logged meal of the type: the one the diary card's "Save as meal" starts from.
    const { data: target, error: findErr } = await supabase
      .from("meals")
      .select("id")
      .eq("user_id", user.id)
      .eq("eaten_on", planned.eaten_on)
      .eq("meal_type", planned.meal_type)
      .eq("status", "logged")
      .eq("is_template", false)
      .order("created_at")
      .limit(1)
      .maybeSingle();
    if (findErr) return failed(findErr);
    if (target) {
      const { error: moveErr } = await supabase.from("meal_items").update({ meal_id: target.id }).eq("meal_id", planned.id).eq("user_id", user.id);
      if (moveErr) return failed(moveErr);
      // Removed only once nothing is left in it, so a failed move never takes items with it.
      await removeEmptyMeals(supabase, user.id, [planned.id as string]);
    } else {
      const { error } = await supabase.from("meals").update({ status: "logged" }).eq("id", planned.id).eq("user_id", user.id).eq("status", "planned");
      if (error) return failed(error);
    }
  }
  revalidatePath("/nutrition");
  revalidatePath("/home");
  return { ok: true };
}

export async function createCustomFoodAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { user, supabase } = await nutritionCtx();
    const parsed = customFoodSchema.safeParse({ ...Object.fromEntries(formData), isEstimate: formData.get("isEstimate") === "on" });
    if (!parsed.success) return actionInvalid(parsed.error);
    const v = parsed.data;
    const { error } = await supabase.from("foods").insert({
      owner_id: user.id,
      name: v.name,
      brand: v.brand || null,
      serving_size: v.servingSize,
      serving_unit: v.servingUnit,
      calories: v.calories,
      protein_g: v.protein_g,
      carbs_g: v.carbs_g,
      fat_g: v.fat_g,
      source: "custom",
      is_estimate: v.isEstimate,
    });
    if (error) throw error;
    revalidatePath("/nutrition");
    return actionOk(`Saved ${v.name} to My foods.`);
  } catch (err) {
    return guard(err, "nutrition.custom_food");
  }
}

export async function deleteCustomFoodAction(formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return actionError("That food couldn't be found.");
  const supabase = await getServerSupabase();
  const { error } = await supabase.from("foods").delete().eq("id", id.data).eq("owner_id", user.id);
  if (error) {
    logError("nutrition.custom_food.delete", error);
    return actionError("Couldn't delete this food. Please try again.");
  }
  // A favorite of a deleted saved food can no longer be logged.
  const { error: favErr } = await supabase.from("food_favorites").delete().eq("user_id", user.id).eq("food_key", `food:${id.data}`);
  if (favErr) logError("nutrition.custom_food.delete_favorite", favErr);
  revalidatePath("/nutrition");
  return actionOk();
}

const favoriteSchema = z.object({
  key: z.string().regex(FAVORITE_KEY_PATTERN),
  favorite: z.boolean(),
  name: z.string().trim().min(1).max(160).optional(),
  detail: z.string().max(200).optional(),
  basis: z.unknown().optional(),
  isEstimate: z.boolean().optional(),
});

/**
 * Star or un-star a food. The name/detail/basis are kept only as a display snapshot for the Favorites
 * tab; logging a favorite re-reads nutrition from the source on the server (logFoodAction).
 */
export async function setFoodFavoriteAction(input: unknown): Promise<ActionState> {
  try {
    const { user, supabase } = await nutritionCtx();
    const parsed = favoriteSchema.safeParse(input);
    if (!parsed.success) return actionError("That food can't be added to favorites.");
    const { key, favorite, name, detail, isEstimate } = parsed.data;
    if (!favorite) {
      const { error } = await supabase.from("food_favorites").delete().eq("user_id", user.id).eq("food_key", key);
      if (error) throw error;
      revalidatePath("/nutrition");
      return actionOk(`Removed ${name ?? "food"} from favorites.`);
    }
    const basis = sanitizeBasis(parsed.data.basis);
    if (!basis || !name) return actionError("That food can't be added to favorites.");
    if (key.startsWith("food:")) {
      // Saved foods must be visible to this user (built-in, or their own).
      const { data: food } = await supabase.from("foods").select("id").eq("id", key.slice(5)).maybeSingle();
      if (!food) return actionError("Food not found.");
    }
    const { error } = await supabase
      .from("food_favorites")
      .upsert(
        { user_id: user.id, food_key: key, name: name.slice(0, 160), detail: detail?.slice(0, 200) || null, basis, is_estimate: Boolean(isEstimate) },
        { onConflict: "user_id,food_key" },
      );
    if (error) throw error;
    revalidatePath("/nutrition");
    return actionOk(`Added ${name} to favorites.`);
  } catch (err) {
    return guard(err, "nutrition.favorite");
  }
}

/** Save a day's meal as a reusable template (saved meal or recipe with yield servings). */
export async function saveMealTemplateAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { user, supabase } = await nutritionCtx();
    const parsed = savedMealSchema.safeParse(Object.fromEntries(formData));
    // Every diary meal on the card (a day can hold more than one logged meal of a type), so the saved meal is all of it.
    const mealIds = z.array(uuid).min(1).max(20).safeParse(formData.getAll("mealId"));
    if (!parsed.success) return actionInvalid(parsed.error);
    if (!mealIds.success) return actionError("Choose a meal to save.");
    const { data: items } = await supabase.from("meal_items").select(ITEM_COLUMNS).in("meal_id", mealIds.data).eq("user_id", user.id);
    if (!items?.length) return actionError("That meal has no items.");
    const { data: tpl, error } = await supabase
      .from("meals")
      .insert({ user_id: user.id, is_template: true, name: parsed.data.name, yield_servings: parsed.data.yieldServings, notes: parsed.data.notes || null, meal_type: "snack" })
      .select("id")
      .single();
    if (error || !tpl) throw error;
    const { error: iErr } = await supabase.from("meal_items").insert(items.map((i) => ({ ...i, meal_id: tpl.id, user_id: user.id })));
    if (iErr) throw iErr;
    revalidatePath("/nutrition");
    return actionOk(`Saved “${parsed.data.name}”.`);
  } catch (err) {
    return guard(err, "nutrition.save_template");
  }
}

export async function logTemplateAction(_prev: ActionState, formData: FormData): Promise<LogResult> {
  try {
    const { user, supabase } = await nutritionCtx();
    const parsed = z
      .object({ templateId: uuid, date: isoDate, mealType: mealTypeSchema, servings: z.coerce.number().positive().max(50), status: z.enum(["logged", "planned"]), clientId: uuid.optional() })
      .safeParse(Object.fromEntries(formData));
    if (!parsed.success) return actionInvalid(parsed.error);
    const { templateId, date, mealType, servings, status, clientId } = parsed.data;
    const { data: tpl } = await supabase.from("meals").select("id, name, yield_servings").eq("id", templateId).eq("user_id", user.id).eq("is_template", true).maybeSingle();
    if (!tpl) return actionError("Saved meal not found.");
    const { data: items } = await supabase.from("meal_items").select(ITEM_COLUMNS).eq("meal_id", tpl.id);
    const factor = servings / Number(tpl.yield_servings);
    const mealId = await findOrCreateMeal(supabase, user.id, date, mealType, status);
    // One id per row, derived from the attempt's id: a retry of the same attempt can't add the meal twice.
    const clientIds = clientId ? (items ?? []).map((_, n) => derivedClientId(clientId, String(n))) : null;
    const { data: inserted, error } = await supabase
      .from("meal_items")
      .insert(((items ?? []) as Record<string, unknown>[]).map((i, n) => ({ ...scaleItem(i, factor), meal_id: mealId, user_id: user.id, client_id: clientIds?.[n] ?? null })))
      .select("id");
    const message = loggedMessage({ name: tpl.name as string, amount: `${servings} ${servings === 1 ? "serving" : "servings"}`, mealType, planned: status === "planned" });
    // The same attempt arriving twice: the first insert won (all rows go in together), so this one is already done.
    if (clientIds && isRepeatOf(error, clientIds[0])) return { ...actionOk(message), itemIds: await alreadyLogged(supabase, user.id, clientIds) };
    if (error) throw error;
    revalidatePath("/nutrition");
    revalidatePath("/home");
    return { ...actionOk(message), itemIds: ((inserted ?? []) as { id: string }[]).map((r) => r.id) };
  } catch (err) {
    return guard(err, "nutrition.log_template");
  }
}

export async function deleteTemplateAction(formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return actionError("That saved meal couldn't be found.");
  const supabase = await getServerSupabase();
  const { error } = await supabase.from("meals").delete().eq("id", id.data).eq("user_id", user.id).eq("is_template", true);
  if (error) {
    logError("nutrition.template.delete", error);
    return actionError("Couldn't delete this saved meal. Please try again.");
  }
  revalidatePath("/nutrition");
  return actionOk();
}

/** A water log's result: the entry that holds this tap and the day's total after it. */
export interface WaterResult extends ActionState {
  entryId?: string;
  totalMl?: number;
}

/**
 * Adds water to a day. The device sends `clientId` (one per tap, reused when that tap is retried), so a retry after
 * a lost response finds the entry the first send already added (unique on user_id + client_id) instead of adding
 * the water again. Calls without a client id (older clients) insert as before.
 */
export async function addWaterAction(_prev: ActionState, formData: FormData): Promise<WaterResult> {
  try {
    const { user, supabase } = await nutritionCtx();
    const parsed = waterSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return actionInvalid(parsed.error);
    const { date, amountMl, clientId } = parsed.data;
    const { data: inserted, error } = await supabase
      .from("water_entries")
      .insert({ user_id: user.id, recorded_on: date, amount_ml: amountMl, client_id: clientId ?? null })
      .select("id, recorded_on, amount_ml")
      .single();
    let entry = inserted as { id: string; recorded_on: string; amount_ml: number } | null;
    // The same tap arriving twice: the first insert won, so this one is already done.
    if (isRepeatOf(error, clientId)) {
      const { data: first, error: readErr } = await supabase.from("water_entries").select("id, recorded_on, amount_ml").eq("user_id", user.id).eq("client_id", clientId).maybeSingle();
      if (readErr) throw readErr;
      entry = first as typeof entry;
    } else if (error) throw error;
    const day = entry?.recorded_on ?? date;
    const { data: rows } = await supabase.from("water_entries").select("amount_ml").eq("user_id", user.id).eq("recorded_on", day);
    const totalMl = ((rows ?? []) as { amount_ml: number }[]).reduce((s, r) => s + Number(r.amount_ml), 0);
    revalidatePath("/nutrition");
    return { ...actionOk(`Added ${entry?.amount_ml ?? amountMl} ml.`), entryId: entry?.id, totalMl };
  } catch (err) {
    return guard(err, "nutrition.water");
  }
}

export async function undoWaterAction(formData: FormData): Promise<ActionState> {
  const failed = actionError("Couldn't undo the last water entry. Please try again.");
  const user = await requireUser();
  const date = isoDate.safeParse(formData.get("date"));
  if (!date.success) return failed;
  const supabase = await getServerSupabase();
  const { data, error } = await supabase.from("water_entries").select("id").eq("user_id", user.id).eq("recorded_on", date.data).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) {
    logError("nutrition.water.undo", error);
    return failed;
  }
  if (data) {
    const { error: delErr } = await supabase.from("water_entries").delete().eq("id", data.id).eq("user_id", user.id);
    if (delErr) {
      logError("nutrition.water.undo", delErr);
      return failed;
    }
  }
  revalidatePath("/nutrition");
  return actionOk();
}

/** Change the user's diet style. Estimated targets follow the new diet; custom targets are kept. */
export async function updateDietAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requireUser();
    const supabase = await getServerSupabase();
    const diet = z.enum(DIET_TYPES).safeParse(formData.get("diet"));
    if (!diet.success) return actionError("Choose a diet.");
    const { data: updated, error } = await supabase.from("onboarding_answers").update({ diet_type: diet.data }).eq("user_id", user.id).select("user_id");
    if (error) throw error;
    if (!updated?.length) return actionError("Finish setting up your profile first.");
    const { data: goals } = await supabase.from("nutrition_goals").select("is_estimate").eq("user_id", user.id).maybeSingle();
    let message = `Your diet is now ${DIETS[diet.data].name}.`;
    if (!goals || goals.is_estimate) {
      if (await estimateAndSaveTargets(supabase, user.id)) message += " Your targets were updated to match.";
    } else {
      message += " Your custom targets were kept; use Re-estimate to switch to this diet's split.";
    }
    revalidatePath("/nutrition");
    revalidatePath("/nutrition/diets");
    revalidatePath("/home");
    return actionOk(message);
  } catch (err) {
    return guard(err, "nutrition.diet");
  }
}

export async function updateGoalsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { user, supabase } = await nutritionCtx();
    if (formData.get("intent") === "estimate") {
      if (!(await estimateAndSaveTargets(supabase, user.id))) return actionError("Log your bodyweight first so we can estimate targets.");
      revalidatePath("/nutrition");
      return actionOk("Targets re-estimated from your latest bodyweight, goal and diet.");
    }
    const parsed = nutritionGoalsSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return actionInvalid(parsed.error);
    const { error } = await supabase.from("nutrition_goals").upsert({ user_id: user.id, ...parsed.data, is_estimate: false });
    if (error) throw error;
    revalidatePath("/nutrition");
    revalidatePath("/home");
    return actionOk("Targets saved.");
  } catch (err) {
    return guard(err, "nutrition.goals");
  }
}

/**
 * Copy logged food from one day to another (MyFitnessPal's "copy from yesterday"): one meal, or the whole
 * day when no meal type is given. Items are added to the target day's meals; nothing is removed.
 */
export async function copyMealsAction(input: unknown): Promise<LogResult> {
  try {
    const { user, supabase } = await nutritionCtx();
    const parsed = z.object({ fromDate: isoDate, toDate: isoDate, mealType: mealTypeSchema.optional(), clientId: uuid.optional() }).safeParse(input);
    if (!parsed.success) return actionError("Choose a day to copy from.");
    const { fromDate, toDate, mealType, clientId } = parsed.data;
    if (fromDate === toDate) return actionError("Choose a different day to copy from.");
    let q = supabase
      .from("meals")
      .select(`meal_type, meal_items(${ITEM_COLUMNS})`)
      .eq("user_id", user.id)
      .eq("eaten_on", fromDate)
      .eq("status", "logged")
      .eq("is_template", false);
    if (mealType) q = q.eq("meal_type", mealType);
    const { data: meals, error: mErr } = await q;
    if (mErr) throw mErr;
    const source = ((meals ?? []) as unknown as { meal_type: string; meal_items: Record<string, unknown>[] }[]).filter((m) => m.meal_items.length);
    if (!source.length) return actionError(mealType ? "There's nothing logged for that meal on the day before." : "There's nothing logged on the day before.");
    let copied = 0;
    const itemIds: string[] = [];
    for (const type of [...new Set(source.map((m) => m.meal_type))]) {
      const items = source.filter((m) => m.meal_type === type).flatMap((m) => m.meal_items);
      const mealId = await findOrCreateMeal(supabase, user.id, toDate, type, "logged");
      // One id per row, derived from the attempt's id: a retry of the same attempt can't copy a meal twice.
      const clientIds = clientId ? items.map((_, n) => derivedClientId(clientId, `${type}:${n}`)) : null;
      const { data: inserted, error } = await supabase
        .from("meal_items")
        .insert(items.map((i, n) => ({ ...i, meal_id: mealId, user_id: user.id, client_id: clientIds?.[n] ?? null })))
        .select("id");
      // This meal was already copied by an earlier send of the same attempt: count it as done and carry on.
      if (clientIds && isRepeatOf(error, clientIds[0])) itemIds.push(...(await alreadyLogged(supabase, user.id, clientIds)));
      else if (error) throw error;
      else itemIds.push(...((inserted ?? []) as { id: string }[]).map((r) => r.id));
      copied += items.length;
    }
    revalidatePath("/nutrition");
    revalidatePath("/home");
    return { ...actionOk(`Copied ${copied} ${copied === 1 ? "item" : "items"}.`), itemIds };
  } catch (err) {
    return guard(err, "nutrition.copy");
  }
}

/** One-tap re-log of a food the user logged before (recent / frequent foods). */
export async function relogItemAction(input: unknown): Promise<LogResult> {
  try {
    const { user, supabase } = await nutritionCtx();
    const parsed = z
      .object({ itemId: uuid, date: isoDate, mealType: mealTypeSchema, status: z.enum(["logged", "planned"]).default("logged"), clientId: uuid.optional() })
      .safeParse(input);
    if (!parsed.success) return actionError("Choose a food to add.");
    const { itemId, date, mealType, status, clientId } = parsed.data;
    const { data: item } = await supabase.from("meal_items").select(ITEM_COLUMNS).eq("id", itemId).eq("user_id", user.id).maybeSingle();
    if (!item) return actionError("That food couldn't be found. It may have been deleted.");
    const mealId = await findOrCreateMeal(supabase, user.id, date, mealType, status);
    const { data: inserted, error } = await supabase
      .from("meal_items")
      .insert({ ...item, meal_id: mealId, user_id: user.id, client_id: clientId ?? null })
      .select("id")
      .single();
    const message = loggedMessage({ name: item.name as string, amount: item.amount_label as string | null, mealType, planned: status === "planned" });
    // The same attempt arriving twice: the first insert won, so this one is already done (and Undo removes that row).
    if (clientId && isRepeatOf(error, clientId)) return { ...actionOk(message), itemIds: await alreadyLogged(supabase, user.id, [clientId]) };
    if (error) throw error;
    revalidatePath("/nutrition");
    revalidatePath("/home");
    return { ...actionOk(message), itemIds: inserted ? [inserted.id as string] : [] };
  } catch (err) {
    return guard(err, "nutrition.relog");
  }
}

/**
 * Change goal weight, weekly pace and activity level, then recalculate the calorie budget (saved as an
 * estimate). People who want their own numbers use "Save targets" instead.
 */
export async function updateBudgetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { user, supabase } = await nutritionCtx();
    const parsed = budgetSettingsSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return actionInvalid(parsed.error);
    const v = parsed.data;
    const [{ data: w }, { data: p }] = await Promise.all([
      supabase.from("weight_entries").select("weight_kg").eq("user_id", user.id).order("recorded_on", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("profiles").select("birth_year, height_cm").eq("id", user.id).maybeSingle(),
    ]);
    if (!w) return actionError("Log your bodyweight first so we can calculate your budget.");
    if (!p?.birth_year || !p.height_cm) return actionError("Add your age and height in Training preferences first.");
    const weeklyChangeKg = rateTowardGoal(Number(w.weight_kg), v.goalWeightKg, v.weeklyChangeKg as WeeklyRateKg);
    const { data: updated, error } = await supabase
      .from("onboarding_answers")
      .update({ goal_weight_kg: v.goalWeightKg, weekly_change_kg: weeklyChangeKg, activity_level: v.activityLevel })
      .eq("user_id", user.id)
      .select("user_id");
    if (error) throw error;
    if (!updated?.length) return actionError("Finish setting up your profile first.");
    if (!(await estimateAndSaveTargets(supabase, user.id))) return actionError("Log your bodyweight first so we can calculate your budget.");
    revalidatePath("/nutrition");
    revalidatePath("/home");
    revalidatePath("/plan");
    return actionOk(
      weeklyChangeKg !== v.weeklyChangeKg ? "Budget recalculated. We pointed your pace toward your goal weight." : "Budget recalculated from your goal, pace and activity.",
    );
  } catch (err) {
    return guard(err, "nutrition.budget");
  }
}
