import "server-only";
import { logError } from "@/server/log";

/**
 * Exercise images are stored in the public exercise-media bucket, so whatever an image file carries is published to
 * everyone. A photo taken on a phone can carry where it was taken (GPS), the camera, the owner's name and the time.
 * Before an image is stored it is therefore decoded and re-encoded here, in its own format (JPEG, PNG or WebP):
 * - only files that really are JPEG, PNG or WebP images are accepted, judged by their content, not their name;
 * - the image is turned upright from its orientation tag, then every bit of metadata (EXIF, GPS, XMP, IPTC, ICC) is
 *   dropped; the result is checked again before it is returned;
 * - if the image library isn't available on this server the upload is refused rather than stored as it came.
 *
 * Videos are not processed here: they upload straight to storage with their metadata, so the admin guide asks for
 * videos exported without it (docs/engineering-handoff/FEATURE_INVENTORY.md, admin catalog editing).
 */

export type ExerciseImageType = "image/jpeg" | "image/png" | "image/webp";

const EXTENSION: Record<ExerciseImageType, "jpg" | "png" | "webp"> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Larger images than this (in pixels) are refused before decoding, so a small file can't expand into a huge one. */
const MAX_INPUT_PIXELS = 40_000_000;

export class ExerciseImageError extends Error {
  constructor(
    message: string,
    public code: "unsupported" | "unreadable" | "unavailable",
  ) {
    super(message);
    this.name = "ExerciseImageError";
  }
}

const startsWith = (bytes: Uint8Array, sig: number[], at = 0) => bytes.length >= at + sig.length && sig.every((b, i) => bytes[at + i] === b);

/** The image type from the file's first bytes, or null when it isn't a JPEG, PNG or WebP image. */
export function sniffExerciseImageType(bytes: Uint8Array): ExerciseImageType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  // "RIFF" <size> "WEBP"
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

/** The image re-encoded without any metadata, in the format its content shows. Throws ExerciseImageError. */
export async function stripExerciseImage(bytes: Uint8Array): Promise<{ bytes: Uint8Array; mime: ExerciseImageType; ext: "jpg" | "png" | "webp" }> {
  const mime = sniffExerciseImageType(bytes);
  if (!mime) throw new ExerciseImageError("Choose a JPEG, PNG or WebP image.", "unsupported");
  let sharp: typeof import("sharp").default;
  try {
    sharp = (await import("sharp")).default;
  } catch (err) {
    logError("exercise_media.image_library_unavailable", err);
    throw new ExerciseImageError("Images can't be processed on this server right now.", "unavailable");
  }
  let out: Buffer;
  try {
    // sharp writes no metadata unless asked to (no withMetadata / keepExif / keepIccProfile here).
    const img = sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).rotate();
    out = await (mime === "image/jpeg" ? img.jpeg({ quality: 90, mozjpeg: true }) : mime === "image/png" ? img.png({ compressionLevel: 9 }) : img.webp({ quality: 90 })).toBuffer();
    const meta = await sharp(out).metadata();
    if (meta.exif || meta.xmp || meta.iptc || meta.icc) throw new Error("metadata survived re-encoding");
  } catch {
    throw new ExerciseImageError("That image couldn't be read.", "unreadable");
  }
  return { bytes: new Uint8Array(out), mime, ext: EXTENSION[mime] };
}
