import { contentItemText, type ContentGroup, type ProductContents } from "@/lib/food-contents";
import type { Nutrients, QualityProduct } from "@/lib/food-quality";
import { cn } from "@/lib/utils";

/**
 * "What's in it", as rows: one per class of additive (and added sugars, sugar alcohols, caffeine) that the product's
 * own data lists, then its allergens. Presentational only, so the product page (server) and the scan and amount
 * dialogs (client) show exactly the same thing. Nothing here rates anything.
 */
/** The same, in one line, for the block inside a dialog. */
export const CONTENTS_SOURCE_NOTE_SHORT = "From this product's Open Food Facts record: its tags, then its ingredient list. A listed additive isn't a sign of harm.";
export const CONTENTS_SOURCE_NOTE =
  "Read from this product's Open Food Facts record: its additive and allergen tags first, then its ingredient list. Nothing is taken from the product's name. A listed additive isn't a sign of harm: each is approved for specific uses and amounts.";

function Chip({ children, muted = false }: { children: React.ReactNode; muted?: boolean }) {
  return <li className={cn("rounded-lg border border-border bg-elevated/60 px-2 py-1 text-sm leading-snug", muted && "text-muted-foreground")}>{children}</li>;
}

function GroupRow({ group, footnote, compact }: { group: ContentGroup; footnote?: string | null; compact?: boolean }) {
  return (
    <div className="py-2" data-testid={`contents-${group.id}`}>
      <dt className="text-sm font-semibold">
        {group.title}
        {/* What the class does: on the product's page; a dialog keeps to the names (the details sheet explains each). */}
        {!compact && <span className="font-normal text-muted-foreground"> · {group.what}</span>}
      </dt>
      <dd className="mt-1.5">
        <ul className="flex flex-wrap gap-1.5">
          {group.items.map((i) => (
            <Chip key={i.key}>{contentItemText(i)}</Chip>
          ))}
        </ul>
        {footnote && (
          <p className="mt-1.5 text-xs text-muted-foreground" data-testid={`contents-${group.id}-note`}>
            {footnote}
          </p>
        )}
      </dd>
    </div>
  );
}

/** The class rows. `groups` may be a shortened list (a closed block); `contents` always carries the whole reading. */
export function ContentsGroups({ contents, groups = contents.groups, compact = false }: { contents: ProductContents; groups?: ContentGroup[]; compact?: boolean }) {
  if (!groups.length) return null;
  return (
    <dl className="divide-y divide-border/60" data-testid="contents-groups">
      {groups.map((g) => (
        <GroupRow
          key={g.id}
          group={g}
          compact={compact}
          // The label's own figure, when the source has it; the ingredient list only names the sugars.
          footnote={g.id === "added_sugars" && contents.addedSugarsPer100 != null ? `The label lists ${contents.addedSugarsPer100} g of added sugars per 100 ${contents.unit}.` : null}
        />
      ))}
    </dl>
  );
}

/** Allergens the data declares or its ingredient list names. "None declared" is never worded as "free of". */
export function ContentsAllergens({ contents }: { contents: ProductContents }) {
  const a = contents.allergens;
  return (
    <div className="py-2" data-testid="contents-allergens">
      <p className="text-sm font-semibold">Allergens</p>
      {a.status === "declared" ? (
        <dl className="mt-1.5 space-y-1.5 text-sm">
          {a.contains.length > 0 && (
            <div className="flex flex-wrap items-baseline gap-1.5">
              <dt className="text-muted-foreground">Contains</dt>
              <dd>
                <ul className="flex flex-wrap gap-1.5">
                  {a.contains.map((i) => (
                    <Chip key={i.key}>{contentItemText(i)}</Chip>
                  ))}
                </ul>
              </dd>
            </div>
          )}
          {a.mayContain.length > 0 && (
            <div className="flex flex-wrap items-baseline gap-1.5">
              <dt className="text-muted-foreground">May contain</dt>
              <dd>
                <ul className="flex flex-wrap gap-1.5">
                  {a.mayContain.map((i) => (
                    <Chip key={i.key} muted>
                      {contentItemText(i)}
                    </Chip>
                  ))}
                </ul>
              </dd>
            </div>
          )}
        </dl>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">
          {a.status === "no_data" ? "No allergen information from the source." : "None declared in the data. That isn't a guarantee: read the label."}
        </p>
      )}
    </div>
  );
}

/** What is said when there is nothing to list, and why. */
export function ContentsEmpty({ contents }: { contents: ProductContents }) {
  if (contents.status === "no_ingredient_list") {
    return (
      <p className="text-sm" data-testid="contents-no-list">
        <span className="font-semibold">No ingredient list from the source.</span>{" "}
        <span className="text-muted-foreground">Open Food Facts has no ingredients for this product yet, so its additives, added sugars and allergens can&apos;t be shown. Nothing is assumed: check the package.</span>
      </p>
    );
  }
  if (contents.groups.length) return null;
  return (
    <p className="text-sm text-muted-foreground" data-testid="contents-nothing-listed">
      No additives, added sugars or caffeine named in this product&apos;s data. That isn&apos;t proof there are none: product data can be incomplete.
    </p>
  );
}

export function ContentsNotes({ contents }: { contents: ProductContents }) {
  if (!contents.notes.length) return null;
  return (
    <ul className="space-y-1 text-xs text-muted-foreground" data-testid="contents-notes">
      {contents.notes.map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
  );
}

const MACROS: { key: keyof Nutrients; label: string }[] = [
  { key: "protein_g", label: "Protein" },
  { key: "carbs_g", label: "Carbs" },
  { key: "fat_g", label: "Fat" },
];

const NotListed = () => <span className="font-normal text-muted-foreground">Not listed</span>;

/**
 * Calories first, then the three macros, per serving and per 100 g or ml. A value the source doesn't have is
 * "Not listed", never 0; a 0 the source does list is shown as 0 and said to be the source's own figure.
 */
export function ProductEnergy({ p }: { p: Pick<QualityProduct, "per100" | "perServing" | "servingLabel" | "servingQuantity" | "unit"> }) {
  const servingLabel = p.servingLabel ?? (p.servingQuantity ? `${p.servingQuantity} ${p.unit}` : null);
  const serving = p.perServing;
  const headline = serving?.calories ?? p.per100.calories;
  const headlineBasis = serving?.calories != null ? `per serving${servingLabel ? ` (${servingLabel})` : ""}` : `per 100 ${p.unit}`;
  const noCalories = p.per100.calories == null && (serving?.calories ?? null) == null;
  return (
    <section aria-labelledby="energy-title" className="rounded-2xl border border-border bg-card p-4" data-testid="product-energy">
      <h2 id="energy-title" className="text-sm font-semibold">
        Calories
      </h2>
      {noCalories ? (
        <p className="mt-1" data-testid="energy-headline">
          <span className="font-display text-2xl font-bold">Not listed</span>
          <span className="mt-1 block text-sm text-muted-foreground">Open Food Facts has no calorie value for this product. That is not the same as zero calories: check the package.</span>
        </p>
      ) : (
        <>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2" data-testid="energy-headline">
            <span className="font-display text-4xl font-bold leading-none tabular-nums">{headline}</span>
            <span className="text-sm font-medium text-muted-foreground">kcal {headlineBasis}</span>
          </p>
          {serving?.calories != null && (
            <p className="mt-1 text-sm tabular-nums text-muted-foreground" data-testid="energy-per-100">
              {p.per100.calories != null ? `${p.per100.calories} kcal per 100 ${p.unit}` : `Per 100 ${p.unit}: not listed`}
            </p>
          )}
          {headline === 0 && <p className="mt-1 text-xs text-muted-foreground" data-testid="energy-zero">The source lists 0 kcal for this product.</p>}
        </>
      )}
      <table className="mt-3 w-full text-sm" data-testid="energy-macros">
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th scope="col" className="py-1.5 font-medium">
              <span className="sr-only">Nutrient</span>
            </th>
            {serving && (
              <th scope="col" className="py-1.5 text-right font-medium">
                Per serving
              </th>
            )}
            <th scope="col" className="py-1.5 pl-3 text-right font-medium">
              Per 100 {p.unit}
            </th>
          </tr>
        </thead>
        <tbody>
          {MACROS.map(({ key, label }) => (
            <tr key={key} className="border-b border-border/60 last:border-0" data-testid={`energy-${key}`}>
              <th scope="row" className="py-1.5 text-left font-normal">
                {label}
              </th>
              {serving && <td className="py-1.5 text-right font-semibold tabular-nums">{serving[key] == null ? <NotListed /> : `${serving[key]} g`}</td>}
              <td className="py-1.5 pl-3 text-right font-semibold tabular-nums">{p.per100[key] == null ? <NotListed /> : `${p.per100[key]} g`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!serving && <p className="mt-2 text-xs text-muted-foreground">No serving size in the data, so values are per 100 {p.unit} only.</p>}
    </section>
  );
}
