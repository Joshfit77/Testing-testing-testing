import "server-only";
import { normalizeQualityProduct, OFF_QUALITY_FIELDS, type OffQualityResponse, type QualityProduct } from "@/lib/food-quality";
import { normalizeOffProduct, type BarcodeLookup, type OffProductResponse } from "@/lib/open-food-facts";
import { openFoodFactsOrigin } from "@/server/test-overrides";

/**
 * Open Food Facts client (no API key). OFF asks every app to send a descriptive User-Agent.
 * https://openfoodfacts.github.io/openfoodfacts-server/api/
 */
// OFF_API_BASE_URL points at a mirror or a local mock (used by the end-to-end tests); defaults to the public API.
const ORIGIN = openFoodFactsOrigin();
const BASE = `${ORIGIN}/api/v2/product`;
export const OFF_USER_AGENT = "NarrowGateFitness/1.0 (contact via app)";

export class OffUnavailableError extends Error {}

/**
 * One product record. The fields asked for are the Nutrition Score's (a superset of the diary's), so a scan, the
 * re-check when it is logged and the product page all read the same cached answer: one Open Food Facts request for a
 * product, not one per screen.
 */
async function fetchProduct(code: string): Promise<OffProductResponse | null> {
  const url = `${BASE}/${encodeURIComponent(code)}.json?fields=${OFF_QUALITY_FIELDS.join(",")}`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": OFF_USER_AGENT },
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 86400 },
    });
  } catch (err) {
    throw new OffUnavailableError(`Open Food Facts request failed: ${(err as Error).message}`);
  }
  // v2 answers 404 with { status: 0, status_verbose: "product not found" } for unknown codes.
  if (res.status === 404) return null;
  if (!res.ok) throw new OffUnavailableError(`Open Food Facts error ${res.status}`);
  return (await res.json()) as OffProductResponse;
}

export interface DetailedLookup {
  lookup: BarcodeLookup;
  /** The same record as the product page reads it (ingredients, additive and allergen tags), when the product exists. */
  quality: QualityProduct | null;
}

/**
 * Looks up each candidate code in order (see barcodeLookupCandidates) and returns the first hit, with the product's
 * ingredient and additive data from the same answer (no second request).
 */
export async function lookupBarcodeDetailed(candidates: string[]): Promise<DetailedLookup> {
  let fallback: DetailedLookup = { lookup: { status: "not_found", code: candidates[0] ?? "" }, quality: null };
  for (const code of candidates.slice(0, 2)) {
    const json = await fetchProduct(code);
    const lookup = normalizeOffProduct(json, code);
    const quality = lookup.status === "not_found" ? null : normalizeQualityProduct(json as OffQualityResponse | null, code);
    if (lookup.status === "found") return { lookup, quality };
    if (lookup.status === "no_nutrition" && fallback.lookup.status === "not_found") fallback = { lookup, quality };
  }
  return fallback;
}

/** Looks up each candidate code in order (see barcodeLookupCandidates) and returns the first hit. */
export async function lookupBarcode(candidates: string[]): Promise<BarcodeLookup> {
  return (await lookupBarcodeDetailed(candidates)).lookup;
}
