import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * PostgREST returns at most this many rows for any one list (supabase/config.toml max_rows), and that includes the
 * foods embedded in each meal of a read of meals.
 */
export const API_ROW_LIMIT = 1000;

/**
 * Meals read with their foods embedded (`id, …, meal_items(columns)`), made complete. A meal whose embedded list
 * reached API_ROW_LIMIT may have been cut short (a meal of more than 1,000 foods), so that meal's foods are read again
 * directly, a page at a time, through the same client. Every other meal is left as it is, without a request.
 */
export async function withAllMealFoods<F, M extends { id: string; meal_items: F[] | null }>(supabase: SupabaseClient, meals: M[], columns: string): Promise<M[]> {
  for (const meal of meals) {
    if ((meal.meal_items?.length ?? 0) < API_ROW_LIMIT) continue;
    const foods: F[] = [];
    for (let from = 0; ; from += API_ROW_LIMIT) {
      const { data, error } = await supabase
        .from("meal_items")
        .select(columns)
        .eq("meal_id", meal.id)
        .order("id")
        .range(from, from + API_ROW_LIMIT - 1);
      if (error) throw error;
      foods.push(...((data ?? []) as unknown as F[]));
      if (!data || data.length < API_ROW_LIMIT) break;
    }
    meal.meal_items = foods;
  }
  return meals;
}
