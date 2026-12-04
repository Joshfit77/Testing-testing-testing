import Anthropic from "@anthropic-ai/sdk";

/** The longest a feature's single provider request may run unless the caller sets its own limit. */
export const DEFAULT_PROVIDER_DEADLINE_MS = 120_000;

/**
 * Send one provider request with a time limit that the SDK will not retry.
 *
 * The SDK re-sends a request whose own `timeout` ran out (up to `maxRetries` times). The provider may already be
 * answering the first request, and bills what it generated, but only the last attempt's usage comes back, so the
 * earlier attempts' cost never reached the app's spend records; the re-sends could also run past the route's or the
 * page's time limit. A limit given as an abort signal ends the request with no re-send. Errors the provider does not
 * bill for (rate limits, overloaded, server errors) are still retried by the SDK as before.
 *
 * Reaching the limit is reported as the SDK's own timeout error, so callers see exactly what they saw before; a stop
 * by the member (their `signal`) is still reported as a cancellation.
 */
export async function sendOnce<T>(
  limitMs: number,
  signal: AbortSignal | undefined,
  send: (options: { signal: AbortSignal; timeout: number }) => Promise<T>,
): Promise<T> {
  const limit = AbortSignal.timeout(limitMs);
  const combined = signal ? AbortSignal.any([signal, limit]) : limit;
  try {
    // The SDK's own timeout is set past the limit so that it never fires first (it would be retried).
    return await send({ signal: combined, timeout: limitMs + 10_000 });
  } catch (err) {
    if (limit.aborted && !signal?.aborted && err instanceof Anthropic.APIUserAbortError) throw new Anthropic.APIConnectionTimeoutError();
    throw err;
  }
}
