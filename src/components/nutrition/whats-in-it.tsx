"use client";

import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, ExternalLink, FlaskConical, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ContentsAllergens, ContentsEmpty, ContentsGroups, ContentsNotes, CONTENTS_SOURCE_NOTE_SHORT, ProductEnergy } from "@/components/nutrition/contents-sections";
import { FoodIqBreakdown, FoodIqSummary, IngredientAlertsSection } from "@/components/nutrition/food-iq-sections";
import { AllergensSection, Indicators, IngredientsSection, NutritionTable, OffDataNotice } from "@/components/nutrition/quality-sections";
import { ingredientAlerts } from "@/lib/additive-evidence";
import type { RetailBarcodeFormat } from "@/lib/barcode";
import { contentsSummary, productContents, withListedAdditives, type ProductContents } from "@/lib/food-contents";
import { keyPoints, nutrientClasses, scoreFoodIq } from "@/lib/food-iq";
import { dataIssues, type QualityProduct } from "@/lib/food-quality";
import { useShellUser } from "@/components/shell/shell-context";

/**
 * "What's in it" inside the scan result and the amount step: the product's additives by class, its added sugars,
 * sugar alcohols, caffeine and allergens, as its own Open Food Facts record lists them, with the full details one tap
 * away in a sheet over the same dialog (the amount being chosen stays as it was).
 *
 * The record is the one the barcode lookup already fetched: a scan puts it here (rememberProduct), so showing this
 * costs no request. Opened another way (a favourite, the product page's own dialog), the one product the member
 * opened is looked up once; rows in a list never are.
 */

interface Known {
  quality: QualityProduct | null;
  scoreEnabled: boolean;
}
/** Products looked up in this page view, by barcode. Small on purpose: it only saves asking twice for the same one. */
const known = new Map<string, Known>();
const MAX_KNOWN = 24;

/** Keep what a barcode lookup returned, so the amount step can show it without asking again. */
export function rememberProduct(code: string, quality: QualityProduct | null | undefined, scoreEnabled = false): void {
  if (quality === undefined) return;
  known.delete(code);
  known.set(code, { quality, scoreEnabled });
  if (known.size > MAX_KNOWN) known.delete(known.keys().next().value!);
}

/** For tests. */
export function forgetProducts(): void {
  known.clear();
  inflight.clear();
}

/** Lookups under way, by barcode: the block shown twice, or mounted twice, shares one request instead of sending two. */
const inflight = new Map<string, Promise<Known>>();

class LookupError extends Error {
  constructor(public readonly reason: "rate_limited" | "failed") {
    super(reason);
  }
}

function lookUp(code: string, format: RetailBarcodeFormat | undefined): Promise<Known> {
  const hit = known.get(code);
  if (hit) return Promise.resolve(hit);
  const running = inflight.get(code);
  if (running) return running;
  const params = new URLSearchParams({ code });
  if (format) params.set("format", format);
  const request = fetch(`/api/foods/barcode?${params}`)
    .then(async (res) => {
      const json = (await res.json().catch(() => ({}))) as { quality?: QualityProduct | null; scoreEnabled?: boolean; error?: string };
      if (!res.ok) throw new LookupError(json.error === "rate_limited" ? "rate_limited" : "failed");
      const found: Known = { quality: json.quality ?? null, scoreEnabled: Boolean(json.scoreEnabled) };
      rememberProduct(code, found.quality, found.scoreEnabled);
      return found;
    })
    .finally(() => inflight.delete(code));
  inflight.set(code, request);
  return request;
}

type Load = { kind: "idle" } | { kind: "loading" } | { kind: "ready"; quality: QualityProduct | null; scoreEnabled: boolean } | { kind: "error"; message: string };

function useProduct(code: string, format: RetailBarcodeFormat | undefined, auto: boolean) {
  const [state, setState] = useState<Load>(() => {
    const hit = known.get(code);
    return hit ? { kind: "ready", ...hit } : { kind: "idle" };
  });
  const [asked, setAsked] = useState(auto);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const hit = known.get(code);
    if (hit) return setState({ kind: "ready", ...hit });
    if (!asked) return setState({ kind: "idle" });
    let shown = true;
    setState({ kind: "loading" });
    lookUp(code, format).then(
      (found) => {
        if (shown) setState({ kind: "ready", ...found });
      },
      (e: unknown) => {
        if (!shown) return;
        const offline = typeof navigator !== "undefined" && navigator.onLine === false;
        setState({
          kind: "error",
          message:
            e instanceof LookupError
              ? e.reason === "rate_limited"
                ? "Too many lookups: wait a moment and try again."
                : "The ingredient list couldn't be loaded right now."
              : offline
                ? "You're offline. Connect to see this product's ingredients."
                : "The ingredient list couldn't be loaded. Check your connection.",
        });
      },
    );
    return () => {
      shown = false;
    };
  }, [code, format, asked, attempt]);

  return { state, load: () => setAsked(true), retry: () => setAttempt((n) => n + 1) };
}

/** A block with more class rows than this starts closed, showing the first few (folding away a single row helps no one). */
const LONG_GROUPS = 4;
const CLOSED_GROUPS = 3;

/** The block itself, for a product whose record is in hand. */
export function ContentsBlock({
  contents,
  onDetails,
  className,
}: {
  contents: ProductContents;
  /** Opens the full details (ingredient list, what each additive is, the evidence). */
  onDetails?: () => void;
  className?: string;
}) {
  const id = useId();
  const long = contents.groups.length > LONG_GROUPS;
  const [open, setOpen] = useState(false);
  const shown = long && !open ? contents.groups.slice(0, CLOSED_GROUPS) : contents.groups;
  return (
    <section aria-labelledby={`${id}-title`} className={`rounded-2xl border border-border bg-card p-3 ${className ?? ""}`} data-testid="whats-in-it">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 id={`${id}-title`} className="flex items-center gap-1.5 text-sm font-semibold">
          <FlaskConical className="size-4 text-forest-foreground" aria-hidden /> What&apos;s in it
        </h3>
        <p className="text-xs text-muted-foreground" data-testid="contents-summary">
          {contentsSummary(contents)}
        </p>
      </div>
      <div className="mt-1">
        <ContentsEmpty contents={contents} />
        {contents.status !== "no_ingredient_list" && (
          <>
            <div id={`${id}-groups`}>
              <ContentsGroups contents={contents} groups={shown} compact />
            </div>
            {long && (
              <button
                type="button"
                className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-gold-highlight hover:underline"
                aria-expanded={open}
                aria-controls={`${id}-groups`}
                onClick={() => setOpen((o) => !o)}
                data-testid="contents-toggle"
              >
                <ChevronDown className={`size-4 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden />
                {open ? "Show fewer" : `Show all ${contents.groups.length} groups`}
              </button>
            )}
            <div className="border-t border-border/60">
              <ContentsAllergens contents={contents} />
            </div>
            <ContentsNotes contents={contents} />
          </>
        )}
      </div>
      {onDetails && (
        <button
          type="button"
          onClick={onDetails}
          className="mt-2 flex min-h-12 w-full items-center gap-3 rounded-xl border border-border bg-elevated/40 px-3 py-2 text-left text-sm hover:border-gold-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/40"
          data-testid="contents-details"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Ingredients and what each one is</span>
            <span className="block text-xs text-muted-foreground">The full list, what regulators say about each additive, Nutri-Score and nutrition facts. Your amount stays as it is.</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      )}
      <p className="mt-2 text-xs text-muted-foreground">{CONTENTS_SOURCE_NOTE_SHORT}</p>
    </section>
  );
}

/**
 * The product's full details in a sheet over the dialog it was opened from: closing it returns to that dialog exactly
 * as it was. Everything is worked out from the record already in hand; nothing more is fetched.
 */
export function ProductDetailsSheet({
  product,
  scoreEnabled,
  open,
  onOpenChange,
  pageHref,
  keepsPlace = false,
  onLeave,
}: {
  product: QualityProduct;
  scoreEnabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The product's own page (alternatives, comparison, Ask AI). */
  pageHref?: string;
  /** Leaving for `pageHref` keeps what is being entered here (the Add food sheet reopens on it). */
  keepsPlace?: boolean;
  /** Called just before leaving for `pageHref`, to save what is being entered. */
  onLeave?: () => void;
}) {
  // "Ask AI" is named only while the AI Coach is released to this member (the shell's `aiCoach`): hidden, not removed.
  const { aiCoach } = useShellUser();
  const full = useMemo(() => withListedAdditives(product), [product]);
  const alerts = useMemo(() => ingredientAlerts(full), [full]);
  const score = useMemo(() => scoreFoodIq(product), [product]);
  const { positives, concerns } = useMemo(() => keyPoints(nutrientClasses(product)), [product]);
  const issues = useMemo(() => dataIssues(product), [product]);
  const unknown = (
    [
      ["sugars", product.per100.sugars_g],
      ["salt", product.per100.salt_g],
      ["saturated fat", product.per100.sat_fat_g],
    ] as const
  )
    .filter(([, v]) => v == null)
    .map(([w]) => w);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent side="bottom" className="max-h-[92dvh] overflow-y-auto md:max-w-2xl" data-testid="product-details-sheet">
        <DialogHeader>
          <DialogTitle>{product.name}</DialogTitle>
          <DialogDescription>{[product.brand, product.quantity, `barcode ${product.code}`].filter(Boolean).join(" · ")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ProductEnergy p={product} />
          <IngredientAlertsSection alerts={alerts} hasIngredients={Boolean(product.ingredientsText)} ingredientsLang={product.ingredientsLang} incomplete={product.incomplete.includes("ingredients")} />
          <IngredientsSection p={full} />
          <AllergensSection p={product} />
          {issues.length > 0 && (
            <div className="rounded-xl border border-[#a8802f]/60 bg-[#a8802f]/10 px-4 py-3 text-sm" data-testid="sheet-data-issues">
              <p className="font-semibold">Check this product&apos;s data against the package:</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {issues.map((i) => (
                  <li key={i.key}>{i.text}</li>
                ))}
              </ul>
            </div>
          )}
          <FoodIqSummary score={score} enabled={scoreEnabled} positives={positives} concerns={concerns} unknown={unknown} />
          {scoreEnabled && <FoodIqBreakdown score={score} />}
          <Indicators p={product} />
          <NutritionTable p={product} />
          {pageHref && (
            <Link
              href={pageHref}
              onClick={onLeave}
              className="flex min-h-12 items-center gap-3 rounded-xl border border-border bg-elevated/40 px-3 py-2 text-sm hover:border-gold-muted"
              data-testid="product-page-link"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{aiCoach ? "Alternatives, comparison and Ask AI" : "Alternatives and comparison"}</span>
                <span className="block text-xs text-muted-foreground">
                  {keepsPlace ? "On this product's page. Come back and your amount is still here." : "Opens this product's page: you'll leave this screen."}
                </span>
              </span>
              <ExternalLink className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          )}
          <OffDataNotice />
          <Button type="button" variant="secondary" className="min-h-11 w-full" onClick={() => onOpenChange(false)}>
            Back to the amount
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The block for a product known by its barcode. `auto` looks the product up as soon as it is shown (the member opened
 * this one product); otherwise a row offers it and nothing is requested until it is tapped.
 */
export function WhatsInIt({
  code,
  format,
  auto = true,
  pageHref,
  keepsPlace,
  onLeave,
  className,
}: {
  code: string;
  format?: RetailBarcodeFormat;
  auto?: boolean;
  pageHref?: string;
  keepsPlace?: boolean;
  onLeave?: () => void;
  className?: string;
}) {
  const { state, load, retry } = useProduct(code, format, auto);
  const [details, setDetails] = useState(false);
  const contents = useMemo(() => (state.kind === "ready" && state.quality ? productContents(state.quality) : null), [state]);

  if (state.kind === "idle") {
    return (
      <button
        type="button"
        onClick={load}
        className={`flex min-h-12 w-full items-center gap-3 rounded-xl border border-border bg-card px-3 py-2 text-left text-sm hover:border-gold-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/40 ${className ?? ""}`}
        data-testid="whats-in-it-load"
      >
        <FlaskConical className="size-5 shrink-0 text-forest-foreground" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">What&apos;s in it</span>
          <span className="block text-xs text-muted-foreground">Additives, added sugars, caffeine and allergens this product&apos;s data lists</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
    );
  }
  if (state.kind === "loading") {
    return (
      <p className={`flex min-h-12 items-center gap-2 rounded-2xl border border-border bg-card px-3 text-sm text-muted-foreground ${className ?? ""}`} aria-live="polite" data-testid="whats-in-it-loading">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Reading this product&apos;s ingredient list…
      </p>
    );
  }
  if (state.kind === "error") {
    return (
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card p-3 text-sm ${className ?? ""}`} data-testid="whats-in-it-error">
        <p role="alert" className="text-muted-foreground">
          {state.message}
        </p>
        <Button type="button" size="sm" variant="secondary" className="min-h-11" onClick={retry}>
          Try again
        </Button>
      </div>
    );
  }
  if (!state.quality || !contents) {
    return (
      <p className={`rounded-2xl border border-border bg-card p-3 text-sm ${className ?? ""}`} data-testid="whats-in-it-missing">
        <span className="font-semibold">No ingredient list from the source.</span> <span className="text-muted-foreground">Open Food Facts no longer has a record for this barcode, so nothing can be shown. Check the package.</span>
      </p>
    );
  }
  return (
    <>
      <ContentsBlock contents={contents} onDetails={() => setDetails(true)} className={className} />
      <ProductDetailsSheet product={state.quality} scoreEnabled={state.scoreEnabled} open={details} onOpenChange={setDetails} pageHref={pageHref} keepsPlace={keepsPlace} onLeave={onLeave} />
    </>
  );
}
