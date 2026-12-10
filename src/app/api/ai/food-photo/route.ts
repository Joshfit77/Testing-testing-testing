import { NextResponse, type NextRequest } from "next/server";
import { FOOD_PHOTO_MAX_BYTES, FOOD_PHOTO_MAX_DIMENSION, sniffImageType } from "@/lib/domain/food-photo";
import { authenticateRequest, planForAuth } from "@/server/api-auth";
import { AI_ERROR_STATUS, AiError } from "@/server/services/ai-coach";
import { analyzeFoodPhoto } from "@/server/services/food-photo";
import { prepareImageForAi, UnreadableImageError } from "@/server/services/image-prep";
import { refusePhotoUpload } from "@/server/services/ai-photo-guard";
import { MEAL_PHOTO_OFF_MESSAGE, mealPhotoFlagOn } from "@/server/meal-photo";
import type { Plan } from "@/lib/domain/types";
import { logError } from "@/server/log";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/ai/food-photo — multipart form with `photo` (JPEG, PNG or WebP, up to 5 MB) and optional `notes`.
 * Returns the AI's estimate for the member to correct and confirm. The photo is read into memory, re-encoded on the
 * server (upright, at most 1,024 px, every bit of metadata such as location removed), sent to the AI provider once and
 * discarded: it is never stored. Entitlement, consent and usage limits are checked on the server.
 *
 * The whole feature is behind the strict `meal_photo` flag (off by default): with it off this route answers 404 to
 * every signed-in caller, before the plan is read or a byte of the upload is parsed.
 */
export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.error === "unauthorized" ? 401 : 403 });
  if (!(await mealPhotoFlagOn())) return NextResponse.json({ error: "not_available", message: MEAL_PHOTO_OFF_MESSAGE }, { status: 404 });
  const lengthHeader = request.headers.get("content-length");
  if (!lengthHeader || !/^\d+$/.test(lengthHeader)) return NextResponse.json({ error: "invalid_request", message: "Send the photo as a form upload." }, { status: 411 });
  const declared = Number(lengthHeader);
  if (declared > FOOD_PHOTO_MAX_BYTES + 64 * 1024) return NextResponse.json({ error: "too_large", message: "That photo is too large. Try a smaller one." }, { status: 413 });

  // Plan and upload limit before the upload is read: buffering and decoding a photo is the costly part of this route.
  let plan: Plan;
  try {
    plan = await planForAuth(auth);
    const refused = await refusePhotoUpload(auth.user.id, plan);
    if (refused) return refused;
  } catch (err) {
    logError("ai.food_photo.guard", err);
    return NextResponse.json({ error: "server_error", message: "Something went wrong. Please try again." }, { status: 500 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "invalid_request", message: "Send the photo as a form upload." }, { status: 400 });
  }
  const file = form.get("photo");
  if (!(file instanceof Blob) || file.size === 0) return NextResponse.json({ error: "invalid_request", message: "Add a photo of your meal." }, { status: 400 });
  if (file.size > FOOD_PHOTO_MAX_BYTES) return NextResponse.json({ error: "too_large", message: "That photo is too large. Try a smaller one." }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mediaType = sniffImageType(bytes);
  if (!mediaType) return NextResponse.json({ error: "invalid_image", message: "That file isn't a JPEG, PNG or WebP photo." }, { status: 415 });
  const notes = String(form.get("notes") ?? "").trim().slice(0, 300);

  let prepared: Awaited<ReturnType<typeof prepareImageForAi>>;
  try {
    prepared = await prepareImageForAi(bytes, mediaType, FOOD_PHOTO_MAX_DIMENSION);
  } catch (err) {
    if (err instanceof UnreadableImageError) return NextResponse.json({ error: "invalid_image", message: "That photo couldn't be read. Try another one." }, { status: 415 });
    throw err;
  }

  try {
    const analysis = await analyzeFoodPhoto(auth.supabase, auth.user.id, plan, { base64: Buffer.from(prepared.bytes).toString("base64"), mediaType: prepared.mediaType }, notes);
    return NextResponse.json(analysis, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: AI_ERROR_STATUS[err.code], headers: err.retryAfterSeconds ? { "Retry-After": String(err.retryAfterSeconds) } : undefined });
    }
    logError("ai.food_photo", err);
    return NextResponse.json({ error: "server_error", message: "Something went wrong. Please try again." }, { status: 500 });
  }
}
