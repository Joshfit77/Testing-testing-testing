import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { ActionButton } from "@/components/common/action-button";
import { PageHeader } from "@/components/common/page-header";
import { Notice } from "@/components/common/states";
import { BackLink } from "@/components/platform/back-link";
import { NutrientTable } from "@/components/nutrition/nutrient-table";
import { KeptDataNotice, NutritionLocked, nutritionPageUser } from "@/components/nutrition/nutrition-page";
import { RecipeLogForm } from "@/components/nutrition/recipe-log-form";
import { SourceBadge } from "@/components/nutrition/source-badge";
import { Button } from "@/components/ui/button";
import { isoDateInTz } from "@/lib/domain/dates";
import { ingredientNutrition, MAX_SCALED_SERVINGS, parseScaledServings, scaleIngredient, scaleTotals } from "@/lib/domain/recipes";
import { getServerSupabase } from "@/lib/supabase/server";
import { deleteRecipeAction } from "@/server/actions/recipes";
import { loadRecipe } from "@/server/services/recipes";

export const metadata = { title: "Recipe" };

export default async function RecipePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; makes?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { user, profile, allowed } = await nutritionPageUser("meal_planning");
  const supabase = await getServerSupabase();
  const recipe = /^[0-9a-f-]{36}$/.test(id) ? await loadRecipe(supabase, user.id, id) : null;
  // Without Pro, a recipe the member made earlier stays readable and deletable (docs/MEMBERSHIPS.md); anything else is
  // the lock, as before.
  if (!recipe) {
    if (!allowed) return <NutritionLocked title="Recipe" description="Recipes are included with Pro All Access." />;
    notFound();
  }
  const today = isoDateInTz(new Date(), profile.timezone);
  // "Make N servings": the ingredient amounts and totals shown for a different batch size. Display only; the saved
  // recipe, its per-serving nutrition and anything already logged stay as they are.
  const makes = parseScaledServings(sp.makes);
  const factor = makes && makes !== recipe.servings ? makes / recipe.servings : 1;
  const ingredients = recipe.ingredients.map((i) => scaleIngredient(i, factor));
  const totals = factor === 1 ? recipe.totals : scaleTotals(recipe.totals, factor);

  return (
    <div className="space-y-6">
      <BackLink href="/nutrition/recipes">Recipes</BackLink>
      <PageHeader
        eyebrow="Recipe"
        title={recipe.name}
        description={`Makes ${recipe.servings} ${recipe.servings === 1 ? "serving" : "servings"} · ${recipe.ingredients.length} ${recipe.ingredients.length === 1 ? "ingredient" : "ingredients"}`}
        actions={
          <>
            {allowed && (
              <Button asChild variant="secondary">
                <Link href={`/nutrition/recipes/${recipe.id}/edit`}>
                  <Pencil aria-hidden /> Edit
                </Link>
              </Button>
            )}
            <ActionButton
              action={deleteRecipeAction}
              fields={{ id: recipe.id }}
              variant="ghost"
              navigateTo="/nutrition/recipes"
              confirmMessage={`Delete the recipe “${recipe.name}”?`}
              confirmDetail="Servings you already logged stay in your diary with the values they had."
              confirmLabel="Delete"
            >
              <Trash2 aria-hidden /> Delete
            </ActionButton>
          </>
        }
      />
      {sp.saved && <Notice tone="success">Recipe saved.</Notice>}
      {!allowed && <KeptDataNotice what="recipes" />}

      {allowed && (
        <section aria-labelledby="log-title" className="rounded-2xl border border-tone/40 bg-card-gradient p-4">
          <h2 id="log-title" className="mb-3 text-lg font-semibold">
            Log a serving
          </h2>
          {recipe.ingredients.length ? (
            <RecipeLogForm recipeId={recipe.id} perServing={recipe.perServing} today={today} />
          ) : (
            <p className="text-sm text-muted-foreground">Add ingredients before logging this recipe.</p>
          )}
        </section>
      )}

      <section aria-labelledby="nutrition-title" className="rounded-2xl border border-border bg-card p-4">
        <h2 id="nutrition-title" className="mb-2 text-lg font-semibold">
          Nutrition
        </h2>
        <NutrientTable totals={totals} perServing={recipe.perServing} servings={factor === 1 ? recipe.servings : makes!} />
        {recipe.anyEstimate && <p className="mt-2 text-sm text-tone-text">Includes estimated values (marked “Estimate” below).</p>}
      </section>

      <section aria-labelledby="ingredients-title" className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="ingredients-title" className="text-lg font-semibold">
            Ingredients{factor !== 1 ? ` for ${makes} servings` : ""}
          </h2>
          <form action={`/nutrition/recipes/${recipe.id}`} className="flex items-end gap-2" data-testid="scale-recipe">
            <label className="text-xs font-semibold text-muted-foreground">
              Make servings
              <input
                name="makes"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_SCALED_SERVINGS}
                defaultValue={makes ?? recipe.servings}
                className="mt-1 block h-11 w-20 rounded-xl border border-border bg-elevated px-3 text-base text-foreground"
              />
            </label>
            <Button type="submit" variant="secondary" className="min-h-11">
              Scale
            </Button>
          </form>
        </div>
        {factor !== 1 && (
          <p className="text-sm text-muted-foreground" data-testid="scaled-note">
            Amounts scaled from {recipe.servings} to {makes} servings for shopping and cooking. The saved recipe isn&apos;t changed.{" "}
            <Link href={`/nutrition/recipes/${recipe.id}`} className="font-semibold text-tone-text underline-offset-4 hover:underline">
              Back to {recipe.servings}
            </Link>
          </p>
        )}
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
          {ingredients.map((i) => {
            const n = ingredientNutrition(i);
            return (
              <li key={i.id} className="px-4 py-2.5">
                <p className="text-body font-semibold">
                  {i.name} <SourceBadge source={i.source} isEstimate={i.isEstimate} />
                </p>
                <p className="text-sm text-muted-foreground">
                  {i.amountLabel}
                  {n ? ` · ${n.calories} kcal · P ${n.protein_g ?? "—"} g · C ${n.carbs_g ?? "—"} g · F ${n.fat_g ?? "—"} g` : ""}
                </p>
              </li>
            );
          })}
        </ul>
      </section>

      {recipe.notes && (
        <section aria-labelledby="notes-title" className="rounded-2xl border border-border bg-card p-4">
          <h2 id="notes-title" className="mb-1 text-lg font-semibold">
            Notes
          </h2>
          <p className="whitespace-pre-line text-body text-muted-foreground">{recipe.notes}</p>
        </section>
      )}
    </div>
  );
}
