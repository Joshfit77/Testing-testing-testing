"use client";

import { useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionState } from "@/lib/action-state";
import { basisUnits, computeAmount, type FoodBasis, type FoodChoice, type MacroKey } from "@/lib/domain/food-basis";
import { parseQuantity } from "@/lib/domain/food-units";
import { OFF_HOME_URL, OFF_LICENSE_URL } from "@/lib/food-quality";
import { MEAL_TYPES } from "@/lib/domain/meals";
import { correctMealItemAction, updateMealItemAction } from "@/server/actions/nutrition";
import { isFavoritableKey } from "@/lib/domain/food-favorites";
import { FavoriteStar } from "./favorite-star";
import { SourceBadge } from "./source-badge";
import { WhatsInIt } from "./whats-in-it";
import { useSafeTransition } from "@/lib/use-safe-transition";

const fmt = (n: number | null | undefined, d = 1) => (n == null ? null : Number.isInteger(n) ? String(n) : n.toFixed(d).replace(/\.0$/, ""));

/** What a food's values are measured against: "per 100 g", "per 100 ml" or "per serving (1 bar)". */
export function basisPer(b: FoodBasis): string {
  return b.servingOnly ? `per serving${b.servingLabel ? ` (${b.servingLabel})` : ""}` : `per 100 ${b.liquid ? "ml" : "g"}`;
}

/** A macro as text. One the source doesn't list is "—", never "0 g": unknown is not zero. */
function macroText(b: FoodBasis, key: MacroKey, value: number | null | undefined): string {
  return b.missing?.includes(key) || value == null ? "—" : `${fmt(value)} g`;
}

/** The three macros on one line, e.g. "P 31 g · C 0 g · F 3.6 g"; a macro the source doesn't list is "—". */
export function macroSummary(b: FoodBasis): string {
  const v = b.per100;
  return `P ${macroText(b, "protein_g", v.protein_g)} · C ${macroText(b, "carbs_g", v.carbs_g)} · F ${macroText(b, "fat_g", v.fat_g)}`;
}

/** One line summarizing a food's values, e.g. "165 kcal · P 31 g · C 0 g · F 3.6 g per 100 g". */
export function basisSummary(b: FoodBasis): string {
  return `${Math.round(b.per100.calories)} kcal · ${macroSummary(b)} ${basisPer(b)}`;
}

/**
 * MyFitnessPal-style amount step: quantity (accepts 1.5, 1 1/2, 3/4) × unit (label serving, USDA household
 * measures, g / oz / lb or ml / fl oz), meal, and a nutrition panel that updates as you type.
 */
export function AmountPicker({
  food,
  initialQuantity,
  initialUnitId,
  mealType,
  onMealType,
  pending,
  submitLabel,
  onSubmit,
  onBack,
  idPrefix = "amt",
  headerAction,
  children,
  contents = "auto",
  productHref,
  onLeaveForProduct,
}: {
  food: Pick<FoodChoice, "name" | "detail" | "basis" | "note" | "isEstimate"> & Partial<Pick<FoodChoice, "kind" | "ref" | "format">>;
  initialQuantity: number;
  initialUnitId: string;
  /** Omit both to hide the Meal picker (e.g. recipe ingredients). */
  mealType?: string;
  onMealType?: (v: string) => void;
  pending: boolean;
  submitLabel: string;
  onSubmit: (quantity: number, unitId: string) => void;
  onBack?: () => void;
  idPrefix?: string;
  /** Extra controls (e.g. "Log as: Eaten / Planned"). */
  children?: React.ReactNode;
  /** Shown beside the food name (e.g. the favorite star). */
  headerAction?: React.ReactNode;
  /**
   * "What's in it" for a product with a barcode: "auto" shows it at once (a scan already has the data; otherwise the
   * one product opened is looked up), "lazy" offers it and looks nothing up until tapped, "none" leaves it out (the
   * product's own page, which shows it already).
   */
  contents?: "auto" | "lazy" | "none";
  /** The product's page, when leaving for it from here keeps the amount being entered (see onLeaveForProduct). */
  productHref?: string;
  /** Called just before leaving for the product's page, with the amount as it stands. */
  onLeaveForProduct?: (quantity: number, unitId: string) => void;
}) {
  const units = basisUnits(food.basis);
  const [qtyText, setQtyText] = useState(String(Math.round(initialQuantity * 1000) / 1000));
  const [unitId, setUnitId] = useState(units.some((u) => u.id === initialUnitId) ? initialUnitId : units[0]!.id);
  const quantity = parseQuantity(qtyText);
  const result = computeAmount(food.basis, quantity, unitId);
  const n = result?.nutrition;
  const extras = n
    ? ([
        ["Sugar", n.sugar_g, "g"],
        ["Fiber", n.fiber_g, "g"],
        ["Saturated fat", (n as { saturated_fat_g?: number | null }).saturated_fat_g, "g"],
        ["Sodium", n.sodium_mg, "mg"],
      ] as const)
    : [];
  const notListed = (food.basis.missing ?? []).map((k) => ({ protein_g: "protein", carbs_g: "carbs", fat_g: "fat" })[k]);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (result) onSubmit(quantity, unitId);
      }}
    >
      <div className="flex items-start gap-2">
        {onBack && (
          <Button type="button" variant="ghost" size="icon-sm" onClick={onBack} aria-label="Back to results">
            <ArrowLeft aria-hidden />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug" data-testid="amount-food-name">
            {food.name} {food.isEstimate && <Badge variant="outline">typical values</Badge>}
            {"key" in food && typeof food.key === "string" && <SourceBadge source={food.key} isEstimate={Boolean(food.isEstimate)} className="ml-1" />}
          </p>
          {food.detail && <p className="text-xs text-muted-foreground">{food.detail}</p>}
          <p className="text-xs text-muted-foreground" data-testid="amount-basis">{basisSummary(food.basis)}</p>
        </div>
        {headerAction}
      </div>

      <div className="grid grid-cols-[6rem_1fr] gap-3">
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-qty`}>Amount</Label>
          <Input
            id={`${idPrefix}-qty`}
            inputMode="decimal"
            autoComplete="off"
            value={qtyText}
            onChange={(e) => setQtyText(e.target.value)}
            aria-invalid={!result}
            aria-describedby={`${idPrefix}-hint`}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-unit`}>Unit</Label>
          <NativeSelect id={`${idPrefix}-unit`} value={unitId} onChange={(e) => setUnitId(e.target.value)}>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
                {u.id.startsWith("p") || u.id === "serving" ? (food.basis.servingOnly ? "" : ` — ${fmt(u.grams)} ${food.basis.liquid ? "ml" : "g"}`) : ""}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <p id={`${idPrefix}-hint`} className="-mt-2 text-xs text-muted-foreground" aria-live="polite">
        {result ? `= ${result.amountLabel}` : "Enter an amount like 1, 1.5, 1 1/2 or 3/4."}
      </p>

      {(onMealType || children) && (
        <div className="grid grid-cols-2 gap-3">
          {onMealType && (
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-meal`}>Meal</Label>
              <NativeSelect id={`${idPrefix}-meal`} value={mealType} onChange={(e) => onMealType(e.target.value)}>
                {MEAL_TYPES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          {children}
        </div>
      )}

      <section aria-label="Nutrition for this amount" className="rounded-2xl border border-border bg-elevated/40 p-3" data-testid="amount-nutrition">
        {/* Calories are the headline figure for the amount chosen; the macros follow, then whatever else the source lists. */}
        <div className="flex items-end justify-between gap-3">
          <span className="text-sm font-semibold">Calories</span>
          <span className="font-display text-4xl font-bold leading-none tabular-nums">
            <span data-testid="amount-calories">{n ? n.calories : "—"}</span>
            <span className="ml-1 text-sm font-medium text-muted-foreground">kcal</span>
          </span>
        </div>
        <p className="mt-1 text-right text-xs text-muted-foreground" data-testid="amount-for">
          {result ? `for ${result.amountLabel}` : "Enter an amount"}
        </p>
        <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
          {(
            [
              ["Protein", "protein_g", n?.protein_g, "amount-protein"],
              ["Carbs", "carbs_g", n?.carbs_g, "amount-carbs"],
              ["Fat", "fat_g", n?.fat_g, "amount-fat"],
            ] as const
          ).map(([l, key, v, id]) => (
            <div key={l} className="rounded-xl bg-card/60 p-2">
              <dt className="text-xs text-muted-foreground">{l}</dt>
              <dd className="font-semibold tabular-nums" data-testid={id}>
                {n ? macroText(food.basis, key, v) : "—"}
              </dd>
            </div>
          ))}
        </dl>
        {extras.some(([, v]) => v != null) && (
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted-foreground" data-testid="amount-extras">
            {extras.map(([l, v, u]) =>
              v == null ? null : (
                <div key={l} className="flex justify-between gap-2">
                  <dt>{l}</dt>
                  <dd className="tabular-nums text-foreground">
                    {fmt(v)} {u}
                  </dd>
                </div>
              ),
            )}
          </dl>
        )}
        {notListed.length > 0 && (
          <p className="mt-3 text-xs text-muted-foreground" data-testid="amount-not-listed">
            This source doesn&apos;t list {notListed.join(" or ")} for this food. It is shown as “—”, not as zero, and your day&apos;s total for it is marked as a minimum.
          </p>
        )}
      </section>
      {food.note && <p className="text-xs text-tone-text">{food.note}</p>}
      {food.kind === "off" && (
        <p className="text-xs text-muted-foreground" data-testid="off-amount-credit">
          Product data from{" "}
          <a href={OFF_HOME_URL} target="_blank" rel="noopener noreferrer" className="underline">
            Open Food Facts
          </a>{" "}
          (
          <a href={OFF_LICENSE_URL} target="_blank" rel="noopener noreferrer" className="underline">
            Open Database License
          </a>
          ).
        </p>
      )}
      <Button type="submit" className="w-full" disabled={pending || !result}>
        {pending && <Loader2 className="animate-spin" aria-hidden />} {submitLabel}
      </Button>

      {/* Under the button, so logging stays one short scroll away and what is in the product follows directly. */}
      {food.kind === "off" && food.ref && contents !== "none" && (
        <WhatsInIt
          code={food.ref}
          format={food.format}
          auto={contents === "auto"}
          pageHref={productHref ?? `/nutrition/product/${encodeURIComponent(food.ref)}`}
          keepsPlace={Boolean(productHref && onLeaveForProduct)}
          onLeave={onLeaveForProduct ? () => onLeaveForProduct(Number.isFinite(quantity) && quantity > 0 ? quantity : initialQuantity, unitId) : undefined}
        />
      )}
    </form>
  );
}

/**
 * "These numbers are wrong": the member's own values for a logged entry, for the amount logged. A label can differ
 * from the database, and a community-entered product can simply be wrong. The entry is then marked "Corrected by you".
 */
function CorrectValues({ item, onDone }: { item: EditableItem; onDone: () => void }) {
  const v = item.values!;
  const text = (n: number | null) => (n == null ? "" : String(Math.round(n * 10) / 10));
  const [form, setForm] = useState({ calories: text(v.calories), protein_g: text(v.protein_g), carbs_g: text(v.carbs_g), fat_g: text(v.fat_g) });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useSafeTransition();
  const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));
  const fields = [
    ["calories", "Calories (kcal)"],
    ["protein_g", "Protein (g)"],
    ["carbs_g", "Carbs (g)"],
    ["fat_g", "Fat (g)"],
  ] as const;
  return (
    <details className="rounded-xl border border-border bg-elevated/40 p-3" data-testid="correct-values">
      <summary className="cursor-pointer text-sm font-semibold">Values look wrong? Correct them</summary>
      <form
        className="mt-3 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const calories = num(form.calories);
          const macros = { protein_g: num(form.protein_g), carbs_g: num(form.carbs_g), fat_g: num(form.fat_g) };
          if (calories == null || !Number.isFinite(calories) || calories < 0 || Object.values(macros).some((m) => m != null && (!Number.isFinite(m) || m < 0))) {
            setError("Enter calories, and each macro as a number of grams or leave it blank if you don't know it.");
            return;
          }
          setError(null);
          start(async () => {
            const res = await correctMealItemAction({ id: item.id, calories, ...macros });
            if (res.ok) onDone();
            else setError(res.message ?? "That didn't go through. Please try again.");
          });
        }}
      >
        <p className="text-xs text-muted-foreground">
          Type what the package says for the amount you logged ({item.summary.split(" · ")[0]}). Leave a macro blank if you don&apos;t know it: it is then shown as “—”, not as zero. The entry is marked
          “Corrected by you”.
        </p>
        <div className="grid grid-cols-2 gap-3">
          {fields.map(([key, label]) => (
            <div key={key} className="space-y-1">
              <Label htmlFor={`correct-${item.id}-${key}`}>{label}</Label>
              <Input id={`correct-${item.id}-${key}`} inputMode="decimal" autoComplete="off" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
            </div>
          ))}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive-foreground">
            {error}
          </p>
        )}
        <Button type="submit" variant="secondary" className="w-full" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />} Save corrected values
        </Button>
      </form>
    </details>
  );
}

export interface EditableItem {
  id: string;
  name: string;
  mealType: string;
  basis: FoodBasis;
  quantity: number;
  unitId: string;
  /** Second line in the diary, e.g. "6 oz (170 g) · 281 kcal · P 52.7 · C 0 · F 6.1". */
  summary: string;
  isEstimate: boolean;
  /** Why this entry only scales by servings (hand-entered or older entries); null for normal foods. */
  note: string | null;
  /** Stable source key ("usda:…", "off:…", "food:…") when the food can be favorited. */
  sourceKey?: string | null;
  favorite?: boolean;
  /** Stored meal_items.source, for the USDA / Label / Estimate badge. */
  source?: string | null;
  /** The member replaced the source's values for this entry. */
  corrected?: boolean;
  /** The entry's stored values for the amount logged (a macro the source doesn't list is null), for "Correct the values". */
  values?: { calories: number; protein_g: number | null; carbs_g: number | null; fat_g: number | null };
}

/** The barcode behind a logged entry's source key ("off:3017620422003"), or null for any other food. */
function offCode(sourceKey: string | null | undefined): string | null {
  return sourceKey?.match(/^off:(\d{8,14})$/)?.[1] ?? null;
}

/** A diary row that opens the amount picker, prefilled, to change the amount, unit or meal. */
export function EditableMealItem({ item }: { item: EditableItem }) {
  const [open, setOpen] = useState(false);
  const [mealType, setMealType] = useState(item.mealType);
  const [result, setResult] = useState<ActionState | null>(null);
  const [pending, start] = useSafeTransition();
  return (
    <>
      <button
        type="button"
        className="min-w-0 flex-1 rounded-lg py-1 text-left hover:bg-elevated/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/40"
        onClick={() => {
          setMealType(item.mealType);
          setResult(null);
          setOpen(true);
        }}
      >
        <p className="truncate text-sm font-semibold">
          <span className="sr-only">Edit </span>
          {item.name}
        </p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span>{item.summary}</span>
          <SourceBadge source={item.source} isEstimate={item.isEstimate} corrected={item.corrected} />
        </p>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent side="bottom" className="max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit entry</DialogTitle>
            <DialogDescription>
              {item.note ?? "Change the amount, unit or meal."}
            </DialogDescription>
          </DialogHeader>
          {result?.message && !result.ok && (
            <p role="alert" className="text-sm text-destructive-foreground">
              {result.message}
            </p>
          )}
          {open && (
            <AmountPicker
              // A logged barcode product offers "What's in it" on a tap: editing an amount doesn't look anything up.
              food={{ name: item.name, basis: item.basis, ...(offCode(item.sourceKey) ? { kind: "off" as const, ref: offCode(item.sourceKey)! } : {}) }}
              contents="lazy"
              headerAction={
                isFavoritableKey(item.sourceKey) ? (
                  <FavoriteStar food={{ key: item.sourceKey, name: item.name, basis: item.basis, isEstimate: item.isEstimate }} initial={Boolean(item.favorite)} />
                ) : undefined
              }
              initialQuantity={item.quantity}
              initialUnitId={item.unitId}
              mealType={mealType}
              onMealType={setMealType}
              pending={pending}
              submitLabel="Save changes"
              idPrefix={`edit-${item.id}`}
              onSubmit={(quantity, unitId) =>
                start(async () => {
                  const res = await updateMealItemAction({ id: item.id, quantity, unitId, mealType });
                  setResult(res);
                  if (res.ok) setOpen(false);
                })
              }
            />
          )}
          {open && item.values && <CorrectValues item={item} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
