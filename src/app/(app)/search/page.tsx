import Link from "next/link";
import { BookOpen, ChevronRight, CookingPot, Dumbbell, History, LayoutList, NotebookPen, Search, Utensils } from "lucide-react";
import { BackLink } from "@/components/platform/back-link";
import { PageHeader } from "@/components/common/page-header";
import { ScriptureText } from "@/components/bible/scripture-text";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { APP_RECIPES } from "@/data/app-recipes";
import { COMMON_FOODS } from "@/data/foods";
import { PROGRAMS } from "@/data/programs";
import { isListedProgram } from "@/data/program-retirements";
import { prepareEntry, rankFoods } from "@/lib/domain/food-search";
import { hasFeature } from "@/lib/domain/plans";
import { getServerSupabase } from "@/lib/supabase/server";
import { getUserPlan, requireOnboardedUser } from "@/server/auth";
import { searchPersonal, type PersonalResults } from "@/server/services/personal-search";
import { searchBible } from "@/server/bible/text";
import { bookById, chapterHref } from "@/lib/bible/books";
import { mealPhotoFlagOn } from "@/server/meal-photo";
import { memberAiAvailability } from "@/server/ai-release";
import { MEAL_PHOTO_HREF, searchDestinations } from "./destinations";

export const metadata = { title: "Search" };

type Row = { href: string; title: string; body?: React.ReactNode };

function Group({ title, icon: Icon, rows, more }: { title: string; icon: typeof Search; rows: Row[]; more?: { href: string; label: string } }) {
  if (!rows.length) return null;
  return (
    <section aria-labelledby={`search-${title}`} className="rounded-2xl border border-border bg-card">
      <h2 id={`search-${title}`} className="flex items-center gap-2 px-4 pt-3 text-sm font-semibold text-muted-foreground">
        <Icon className="size-4 text-gold" aria-hidden /> {title}
      </h2>
      <ul className="divide-y divide-border">
        {rows.map((r) => (
          <li key={r.href + r.title}>
            <Link href={r.href} className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-elevated/50">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{r.title}</span>
                {r.body && <span className="block text-sm text-muted-foreground">{r.body}</span>}
              </span>
              <ChevronRight className="size-4 shrink-0 text-gold" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {more && (
        <Link href={more.href} className="flex min-h-11 items-center justify-center border-t border-border text-sm font-semibold text-gold-highlight hover:underline">
          {more.label}
        </Link>
      )}
    </section>
  );
}

/**
 * One search for the whole app: exercises, programs, foods, recipes, the Bible and the app's own screens and
 * settings. Each group links into the screen that already handles it (the exercise page, the Bible reader, the
 * Nutrition tab with the food dialog open), so nothing here is a second copy of a feature.
 */
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const query = q.trim().slice(0, 80);
  const { user, profile } = await requireOnboardedUser();
  let personal: PersonalResults = { workouts: [], meals: [], journal: [] };
  let exercises: Row[] = [];
  let programs: Row[] = [];
  let foods: Row[] = [];
  let recipes: Row[] = [];
  let screens: Row[] = [];
  let bible: { rows: Row[]; total: number } = { rows: [], total: 0 };
  if (query.length >= 2) {
    const supabase = await getServerSupabase();
    // The member's own things first: their client (row-level security) and their id, never anyone else's rows.
    const plan = await getUserPlan(user.id);
    personal = await searchPersonal(supabase, user.id, query, { nutritionTools: hasFeature(plan, "nutrition_tracking"), timeZone: profile.timezone ?? "UTC" });
    const { data: ex } = await supabase.from("exercises").select("slug, name, category, primary_muscles").eq("is_published", true);
    const exRows = (ex ?? []) as { slug: string; name: string; category: string; primary_muscles: string[] | null }[];
    exercises = rankFoods(exRows, query, (e) => prepareEntry(`${e.name} ${e.category} ${(e.primary_muscles ?? []).join(" ")}`), 6).map((e) => ({
      href: `/train/exercises/${e.slug}`,
      title: e.name,
      body: [e.category, ...(e.primary_muscles ?? []).slice(0, 2)].filter(Boolean).join(" · "),
    }));
    programs = rankFoods(PROGRAMS.filter((p) => isListedProgram(p.slug)), query, (p) => prepareEntry(`${p.name} ${p.summary} ${p.category}`), 5).map((p) => ({ href: `/train/programs/${p.slug}`, title: p.name, body: p.summary }));
    foods = rankFoods(COMMON_FOODS, query, (f) => prepareEntry(f.name), 5).map((f) => ({
      href: "/nutrition?add=1",
      title: f.name,
      body: `${f.calories} kcal · P ${f.protein_g} g per ${f.servingSize} ${f.servingUnit} · opens Add food`,
    }));
    recipes = rankFoods(APP_RECIPES, query, (r) => prepareEntry(r.name), 4).map((r) => ({ href: `/nutrition/recipes/app/${r.slug}`, title: r.name }));
    // Meal photo is listed only while its feature flag is on (src/server/meal-photo.ts): a hidden screen isn't a search result.
    // The AI Coach and "Ask the Bible" are listed only while the coach is released to this member (./destinations.ts).
    const [mealPhoto, aiRelease] = await Promise.all([mealPhotoFlagOn(), memberAiAvailability(user.id)]);
    screens = rankFoods(searchDestinations(aiRelease).filter((s) => mealPhoto || s.href !== MEAL_PHOTO_HREF), query, (s) => prepareEntry(`${s.name} ${s.hint}`), 6).map((s) => ({ href: s.href, title: s.name, body: s.hint }));
    const hits = searchBible(query, { limit: 5 });
    bible = {
      total: hits.total,
      rows: hits.hits.map((h) => ({
        href: bookById(h.bookId) ? chapterHref(bookById(h.bookId)!, h.chapter, h.verse) : "/faith/bible",
        title: h.reference,
        body: <ScriptureText text={h.text} jesus={h.jesus} />,
      })),
    };
  }
  const total = exercises.length + programs.length + foods.length + recipes.length + screens.length + bible.rows.length + personal.workouts.length + personal.meals.length + personal.journal.length;

  return (
    <div className="space-y-4">
      <BackLink href="/home">Home</BackLink>
      <PageHeader title="Search" description="Your workouts, saved meals and prayers; exercises, programs, foods, recipes, the Bible, and every screen and setting." className="mb-2" />
      <form action="/search" method="get" role="search" className="flex gap-2">
        <label htmlFor="search-q" className="sr-only">
          Search
        </label>
        <Input id="search-q" name="q" type="search" defaultValue={query} placeholder="squat, banana, John 3:16" autoFocus className="h-12 text-base" />
        <Button type="submit" className="h-12">
          <Search aria-hidden /> Search
        </Button>
      </form>
      {query.length >= 2 && total === 0 && <p className="text-sm text-muted-foreground">Nothing matched &ldquo;{query}&rdquo;. Try a shorter word, or a book and chapter for the Bible.</p>}
      <Group title="Your workouts" icon={History} rows={personal.workouts} more={{ href: "/train/history", label: "Workout history" }} />
      <Group title="Your saved meals, recipes & foods" icon={Utensils} rows={personal.meals} more={{ href: "/nutrition/saved-meals", label: "Saved meals" }} />
      <Group title="Your prayer journal" icon={NotebookPen} rows={personal.journal} more={{ href: "/faith/journal", label: "Prayer journal" }} />
      <Group title="Screens & settings" icon={LayoutList} rows={screens} />
      <Group title="Exercises" icon={Dumbbell} rows={exercises} more={{ href: `/train/exercises?q=${encodeURIComponent(query)}`, label: "All exercises" }} />
      <Group title="Programs" icon={Dumbbell} rows={programs} more={{ href: "/train/programs", label: "Program library" }} />
      <Group title="Foods" icon={Utensils} rows={foods} more={{ href: "/nutrition?add=1", label: "Search all foods and barcodes" }} />
      <Group title="Recipes" icon={CookingPot} rows={recipes} more={{ href: "/nutrition/recipes", label: "All recipes" }} />
      <Group title={bible.total ? `Bible (${bible.total.toLocaleString("en-US")} verses)` : "Bible"} icon={BookOpen} rows={bible.rows} more={{ href: `/faith/bible/search?q=${encodeURIComponent(query)}`, label: "All Bible results" }} />
      {query.length < 2 && (
        <p className="text-sm text-muted-foreground">
          <BookOpen className="mr-1 inline size-4 text-gold" aria-hidden /> Type at least two letters. Your own workouts, meals and prayers come first, and only you see them.
        </p>
      )}
    </div>
  );
}
