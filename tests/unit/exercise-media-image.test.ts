// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

/**
 * Exercise images go into a public bucket, so the server re-encodes each one before storing it: the photo's location,
 * camera and other metadata are dropped, and only real JPEG, PNG or WebP images are accepted
 * (src/server/services/exercise-media-image.ts, src/app/api/admin/exercise-media/route.ts).
 */

const CAMERA = "SecretPhone 9";
const OWNER = "Trainer Home Studio";

/** A small image carrying camera, owner and GPS metadata, like a phone photo. */
async function photoWithMetadata(format: "jpeg" | "png" | "webp", orientation?: number) {
  let img = sharp({ create: { width: 40, height: 20, channels: 3, background: { r: 180, g: 40, b: 20 } } }).withExif({
    IFD0: { Make: "PhoneMaker", Model: CAMERA, Artist: OWNER },
    IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 1234/100", GPSLongitudeRef: "W", GPSLongitude: "0/1 7/1 3900/100" },
  });
  if (orientation) img = img.withMetadata({ orientation });
  return new Uint8Array(await img.toFormat(format).toBuffer());
}

function containsText(bytes: Uint8Array, text: string) {
  return Buffer.from(bytes).includes(Buffer.from(text, "latin1"));
}

describe("re-encoding exercise images", () => {
  it.each(["jpeg", "png", "webp"] as const)("drops EXIF and GPS from a %s and keeps its format", async (format) => {
    const input = await photoWithMetadata(format);
    const before = await sharp(input).metadata();
    expect(before.exif).toBeDefined(); // the test image really carries metadata
    expect(containsText(input, CAMERA)).toBe(true);

    const { stripExerciseImage } = await import("@/server/services/exercise-media-image");
    const out = await stripExerciseImage(input);
    const after = await sharp(out.bytes).metadata();
    expect(after.format).toBe(format);
    expect(out.mime).toBe(`image/${format}`);
    expect(after.exif).toBeUndefined();
    expect(after.xmp).toBeUndefined();
    expect(after.iptc).toBeUndefined();
    expect(containsText(out.bytes, CAMERA)).toBe(false);
    expect(containsText(out.bytes, OWNER)).toBe(false);
    expect([after.width, after.height]).toEqual([40, 20]);
  });

  it("turns a photo upright from its orientation tag before the tag is dropped", async () => {
    const { stripExerciseImage } = await import("@/server/services/exercise-media-image");
    const out = await stripExerciseImage(await photoWithMetadata("jpeg", 6));
    const after = await sharp(out.bytes).metadata();
    expect([after.width, after.height]).toEqual([20, 40]);
    expect(after.orientation).toBeUndefined();
  });

  it("accepts only real JPEG, PNG or WebP images, whatever the file claims to be", async () => {
    const { stripExerciseImage, sniffExerciseImageType, ExerciseImageError } = await import("@/server/services/exercise-media-image");
    const gif = new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: "#fff" } }).gif().toBuffer());
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const mp4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0, 0, 0, 0]);
    const html = new TextEncoder().encode("<!doctype html><title>x</title>");
    for (const bad of [gif, svg, mp4, html, new Uint8Array()]) {
      expect(sniffExerciseImageType(bad)).toBeNull();
      await expect(stripExerciseImage(bad)).rejects.toBeInstanceOf(ExerciseImageError);
    }
    // Right magic bytes, broken image: refused, never stored as it is.
    const truncated = (await photoWithMetadata("jpeg")).slice(0, 40);
    expect(sniffExerciseImageType(truncated)).toBe("image/jpeg");
    await expect(stripExerciseImage(truncated)).rejects.toMatchObject({ code: "unreadable" });
  });
});

describe("POST /api/admin/exercise-media (image upload)", () => {
  const EXERCISE_ID = "11111111-1111-4111-8111-111111111111";
  const state = { auth: "ok" as "ok" | "unauthorized" | "forbidden_origin", role: "admin", aal2: true };
  const uploads: { path: string; bytes: Uint8Array; options: Record<string, unknown> }[] = [];

  beforeEach(() => {
    vi.resetModules();
    Object.assign(state, { auth: "ok", role: "admin", aal2: true });
    uploads.length = 0;
    vi.doMock("@/server/api-auth", () => ({
      authenticateRequest: async () => (state.auth === "ok" ? { user: { id: "admin-1" }, supabase: {}, via: "cookie" } : { error: state.auth }),
    }));
    vi.doMock("@/server/auth", () => ({
      getProfile: async () => ({ id: "admin-1", role: state.role }),
      sessionHasSecondFactor: async () => state.aal2,
    }));
    vi.doMock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
    vi.doMock("@/lib/supabase/server", () => ({
      getServerSupabase: async () => ({
        from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { slug: "back-squat" }, error: null }) }) }) }),
        storage: {
          from: () => ({
            upload: async (path: string, body: Uint8Array, options: Record<string, unknown>) => {
              uploads.push({ path, bytes: new Uint8Array(body), options });
              return { data: { path }, error: null };
            },
          }),
        },
      }),
    }));
  });

  afterEach(() => {
    for (const m of ["@/server/api-auth", "@/server/auth", "@/server/log", "@/lib/supabase/server"]) vi.doUnmock(m);
    vi.resetModules();
  });

  async function post(body: BodyInit | ReadableStream<Uint8Array>, type = "image/jpeg", query = `exerciseId=${EXERCISE_ID}`) {
    const { POST } = await import("@/app/api/admin/exercise-media/route");
    const { NextRequest } = await import("next/server");
    return POST(new NextRequest(`http://localhost/api/admin/exercise-media?${query}`, { method: "POST", body, headers: { "content-type": type }, duplex: "half" } as ConstructorParameters<typeof NextRequest>[1]));
  }

  it("stores the re-encoded image, without its metadata, in the exercise's folder", async () => {
    const res = await post(await photoWithMetadata("jpeg"));
    expect(res.status).toBe(200);
    const { path } = (await res.json()) as { path: string };
    expect(path).toMatch(/^back-squat\/[0-9a-f-]{36}\.jpg$/);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]!.path).toBe(path);
    expect(uploads[0]!.options).toMatchObject({ contentType: "image/jpeg", upsert: false });
    const meta = await sharp(uploads[0]!.bytes).metadata();
    expect(meta.exif).toBeUndefined();
    expect(containsText(uploads[0]!.bytes, CAMERA)).toBe(false);
  });

  it("names the stored file after what the image really is", async () => {
    const res = await post(await photoWithMetadata("png"), "image/jpeg");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { path: string }).path).toMatch(/\.png$/);
    expect(uploads[0]!.options).toMatchObject({ contentType: "image/png" });
  });

  it("refuses anything that isn't a JPEG, PNG or WebP image (including video, which uploads directly)", async () => {
    for (const body of [new TextEncoder().encode("<svg/>"), new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32])]) {
      const res = await post(body, "image/png");
      expect(res.status).toBe(415);
    }
    expect(uploads).toHaveLength(0);
  });

  it("only an admin with a second factor, from this site, can upload", async () => {
    const photo = await photoWithMetadata("jpeg");
    state.role = "member";
    expect((await post(photo)).status).toBe(403);
    state.role = "admin";
    state.aal2 = false;
    expect((await post(photo)).status).toBe(403);
    state.aal2 = true;
    state.auth = "forbidden_origin";
    expect((await post(photo)).status).toBe(403);
    state.auth = "unauthorized";
    expect((await post(photo)).status).toBe(401);
    expect(uploads).toHaveLength(0);
  });

  it("refuses a missing exercise id, and stops reading a chunked body past the image limit", async () => {
    expect((await post(await photoWithMetadata("jpeg"), "image/jpeg", "exerciseId=nope")).status).toBe(400);
    const stats = { pulled: 0 };
    const big = new ReadableStream<Uint8Array>({
      pull(c) {
        if (stats.pulled >= 64 * 1024 * 1024) return c.close();
        stats.pulled += 1024 * 1024;
        c.enqueue(new Uint8Array(1024 * 1024));
      },
    });
    const res = await post(big);
    expect(res.status).toBe(413);
    expect(stats.pulled).toBeLessThanOrEqual(12 * 1024 * 1024);
    expect(uploads).toHaveLength(0);
  });
});
