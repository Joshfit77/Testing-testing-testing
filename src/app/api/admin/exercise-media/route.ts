import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getServerSupabase } from "@/lib/supabase/server";
import { EXERCISE_MEDIA_BUCKET, EXERCISE_MEDIA_IMAGE_MAX_BYTES } from "@/lib/exercise-media";
import { authenticateRequest } from "@/server/api-auth";
import { DataUnavailableError, getProfile, sessionHasSecondFactor } from "@/server/auth";
import { logError } from "@/server/log";
import { readCappedBytes } from "@/server/read-capped";
import { ExerciseImageError, stripExerciseImage } from "@/server/services/exercise-media-image";

export const dynamic = "force-dynamic";

/**
 * Uploads an exercise image for an admin. The exercise-media bucket is public, so the image is re-encoded without its
 * metadata (location, camera, owner) before it is stored (src/server/services/exercise-media-image.ts). The body is the
 * image itself; `?exerciseId=` names the exercise. Answers { path } for addUploadedExerciseMediaAction to record.
 * Only an admin signed in with a second factor, from this site, may upload (the storage policy requires the same).
 * Videos don't come here: they upload straight to storage from the browser.
 */
export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.error === "forbidden_origin" ? 403 : 401 });
  // The admin pages use the browser session; a bearer token is not accepted here.
  if (auth.via !== "cookie") return NextResponse.json({ error: "forbidden" }, { status: 403 });
  // A profile that couldn't be read is an outage (503, try again), not "not an admin".
  const profile = await getProfile(auth.user.id).catch((err: unknown) => {
    if (err instanceof DataUnavailableError) return "unavailable" as const;
    throw err;
  });
  if (profile === "unavailable") return NextResponse.json({ error: "unavailable" }, { status: 503, headers: { "Retry-After": "5" } });
  if (profile?.role !== "admin") return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!(await sessionHasSecondFactor())) return NextResponse.json({ error: "second_factor_required" }, { status: 403 });

  const exerciseId = z.string().uuid().safeParse(request.nextUrl.searchParams.get("exerciseId"));
  if (!exerciseId.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  if (Number(request.headers.get("content-length") ?? "0") > EXERCISE_MEDIA_IMAGE_MAX_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });
  const body = await readCappedBytes(request, EXERCISE_MEDIA_IMAGE_MAX_BYTES);
  if (body === null) return NextResponse.json({ error: "too_large" }, { status: 413 });

  let image: Awaited<ReturnType<typeof stripExerciseImage>>;
  try {
    image = await stripExerciseImage(body);
  } catch (err) {
    if (err instanceof ExerciseImageError) {
      const status = err.code === "unsupported" ? 415 : err.code === "unreadable" ? 422 : 503;
      return NextResponse.json({ error: err.code, message: err.message }, { status });
    }
    logError("admin.media_image", err);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }

  const supabase = await getServerSupabase();
  const { data: ex } = await supabase.from("exercises").select("slug").eq("id", exerciseId.data).maybeSingle();
  if (!ex) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const path = `${ex.slug as string}/${crypto.randomUUID()}.${image.ext}`;
  const { error } = await supabase.storage.from(EXERCISE_MEDIA_BUCKET).upload(path, image.bytes, { contentType: image.mime, upsert: false, cacheControl: "3600" });
  if (error) {
    logError("admin.media_upload", error);
    return NextResponse.json({ error: "upload_failed", message: "The image couldn't be stored. Try again." }, { status: 502 });
  }
  return NextResponse.json({ path });
}
