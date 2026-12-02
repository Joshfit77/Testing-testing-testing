import "server-only";
import { isDemoMode } from "@/server/demo";
import { isFlagOn } from "@/server/flags";

/**
 * Meal photo (photograph a meal, an AI estimates it, the member corrects and confirms) is behind its own strict
 * feature flag, off by default (migration 102), until the intellectual-property questions around photo-based food
 * logging have been professionally reviewed: docs/premium-ux/MEAL-PHOTO-IP-REVIEW.md.
 *
 * Strict: on only when the flag row exists and is enabled. A missing row, or flags that can't be read, mean off.
 * With it off the entry points are hidden, /nutrition/photo is "not found", and the analysis route and the save
 * action refuse. With it on nothing else changes: it is still Pro, still needs both consents, and still passes the
 * AI kill switch, the monthly allowance and the daily photo cap.
 *
 * Reading a food LABEL from a photo (/nutrition/label) is a different feature and is not behind this flag.
 */
export const MEAL_PHOTO_FLAG = "meal_photo";

export async function mealPhotoFlagOn(): Promise<boolean> {
  return isFlagOn(MEAL_PHOTO_FLAG);
}

/**
 * Released to members: the flag is on, on a server that is not the demo. Plan and membership wording follows this
 * (src/lib/domain/meal-photo-copy.ts), not the flag alone. The private preview switches the feature on so it can be
 * tested, but it is still unreleased, so the preview's membership screens read as the public's do today.
 */
export async function mealPhotoReleased(): Promise<boolean> {
  return !isDemoMode() && (await mealPhotoFlagOn());
}

/** What a caller is told when the feature is switched off: the same for every member, with no hint of what is hidden. */
export const MEAL_PHOTO_OFF_MESSAGE = "Meal photo isn't available.";
