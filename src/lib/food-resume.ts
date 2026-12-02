/**
 * Keeping the member's place in the Add food sheet when they open a scanned product's own page from the amount step.
 * The food, the amount typed, the unit, the meal and the day are kept for this browser tab (sessionStorage); when the
 * diary is shown again for that day the sheet reopens on the same amount step, once. Nothing is sent anywhere.
 */
import { sanitizeBasis, type FoodChoice } from "@/lib/domain/food-basis";

const KEY = "ngf.food.add.resume";
/** Long enough to read a product page; short enough that an old, forgotten amount step doesn't reopen later. */
export const RESUME_MAX_AGE_MS = 30 * 60_000;

export interface AmountResume {
  food: FoodChoice;
  quantity: number;
  unitId: string;
  mealType: string;
  status: string;
  /** The diary day the food was being added to. */
  date: string;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function tabStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function saveAmountResume(r: AmountResume, store: Store | null = tabStore(), now = Date.now()): void {
  try {
    store?.setItem(KEY, JSON.stringify({ ...r, at: now }));
  } catch {
    /* storage full or blocked: the member just starts again */
  }
}

export function clearAmountResume(store: Store | null = tabStore()): void {
  try {
    store?.removeItem(KEY);
  } catch {
    /* blocked */
  }
}

/**
 * The amount step to reopen for `date`, removed as it is read (it is used once). Null when there is none, it is for
 * another day, it is older than half an hour, or it isn't a well-formed barcode product.
 */
export function takeAmountResume(date: string, store: Store | null = tabStore(), now = Date.now()): AmountResume | null {
  let raw: string | null = null;
  try {
    raw = store?.getItem(KEY) ?? null;
  } catch {
    return null;
  }
  if (raw == null) return null;
  let r: Partial<AmountResume> & { at?: unknown };
  try {
    r = JSON.parse(raw) as typeof r;
  } catch {
    clearAmountResume(store);
    return null;
  }
  const fresh = typeof r.at === "number" && now - r.at >= 0 && now - r.at <= RESUME_MAX_AGE_MS;
  // Another day's diary leaves it where it is, for the day it belongs to (until it is too old).
  if (fresh && r.date !== date) return null;
  clearAmountResume(store);
  const f = r.food as Partial<FoodChoice> | undefined;
  const basis = sanitizeBasis(f?.basis);
  if (!fresh || !f || !basis) return null;
  if (f.kind !== "off" || typeof f.ref !== "string" || !/^\d{8,14}$/.test(f.ref) || f.key !== `off:${f.ref}` || typeof f.name !== "string" || !f.name) return null;
  if (typeof r.quantity !== "number" || !Number.isFinite(r.quantity) || r.quantity <= 0 || typeof r.unitId !== "string") return null;
  if (typeof r.mealType !== "string" || typeof r.status !== "string" || typeof r.date !== "string") return null;
  return {
    food: { key: f.key, kind: "off", ref: f.ref, name: f.name.slice(0, 160), detail: typeof f.detail === "string" ? f.detail.slice(0, 300) : undefined, basis, note: typeof f.note === "string" ? f.note.slice(0, 300) : undefined, format: f.format },
    quantity: r.quantity,
    unitId: r.unitId,
    mealType: r.mealType,
    status: r.status === "planned" ? "planned" : "logged",
    date: r.date,
  };
}
