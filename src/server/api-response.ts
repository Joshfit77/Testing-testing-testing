import "server-only";
import { NextResponse } from "next/server";

export const apiError = (status: number, error: string, message?: string) => NextResponse.json({ error, message }, { status, headers: { "Cache-Control": "no-store" } });
export const apiOk = <T,>(data: T, status = 200) => NextResponse.json({ data }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * The versioned JSON API (/api/v1/*) is off unless PUBLIC_API_V1=on (DD-S18). No app screen calls it (the app uses
 * server actions); it exists for a future native or partner client. Off, every route answers 404 as if it were absent.
 */
export const apiV1Enabled = () => (process.env.PUBLIC_API_V1 ?? "").trim().toLowerCase() === "on";
export const apiV1Off = () => apiError(404, "not_found");

/** Largest JSON body /api/v1 accepts (a finished workout with many sets is about 20 KB). */
export const API_V1_MAX_BODY_BYTES = 256 * 1024;

/** Reads a JSON body no larger than `max` bytes, counting what actually arrives (a Content-Length header can lie). */
export async function readJsonCapped(request: Request, max = API_V1_MAX_BODY_BYTES): Promise<{ ok: true; body: unknown } | { ok: false; status: 400 | 413 }> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > max) return { ok: false, status: 413 };
  const reader = request.body?.getReader();
  if (!reader) return { ok: false, status: 400 };
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return { ok: false, status: 413 };
    }
    chunks.push(value);
  }
  try {
    return { ok: true, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) };
  } catch {
    return { ok: false, status: 400 };
  }
}
