import "server-only";

/**
 * A request body as bytes, or null once it passes `max` bytes. Read in chunks, so a chunked body without a
 * content-length can't be large either; the rest of an oversized body is cancelled, never buffered.
 */
export async function readCappedBytes(request: Request, max: number): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/** A request body as text, or null once it passes `max` bytes (see readCappedBytes). */
export async function readCapped(request: Request, max: number): Promise<string | null> {
  const bytes = await readCappedBytes(request, max);
  return bytes === null ? null : new TextDecoder().decode(bytes);
}
