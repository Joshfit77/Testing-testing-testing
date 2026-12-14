/**
 * Stops an aborted server render from keeping later requests in memory.
 *
 * When an AbortController is aborted with an Error, V8 doesn't turn that Error's stack trace into text until something
 * reads `error.stack`. Until then it keeps the raw stack frames, and each frame holds the object its function was called
 * on. React aborts every server render's cache controller with an Error when the render completes ("This render
 * completed successfully..."), and it does so inside a setImmediate callback, so the Error kept that Immediate. An
 * Immediate that has already run still points at the others that ran in the same turn of the event loop, and each of
 * those holds the request context of the request that queued it: that request's render, its caches and its own cache
 * controller, aborted the same way when it completed. So each finished render kept the renders that overlapped it, and
 * those kept the ones after them. While requests kept arriving nothing was freed: about 95 KB per request with the
 * realistic mix, and the server ran out of a 1 GB heap after about 8 minutes at about 20 requests a second. Route
 * handlers (no React render) kept nothing. Measured locally with Next.js 15.5 and Node 22 (heap snapshots and the
 * before/after runs are summarised in docs/operations/RELEASE_ROLLBACK_AND_INCIDENTS.md, "Server memory").
 *
 * Reading the stack once, right after the abort, turns it into text, and V8 then drops the raw frames and what they held.
 * Nothing else changes: the signal's reason is the same object, its `stack` is the same text, and abort listeners run as
 * before. Installed once at server start, for the Node.js runtime (src/instrumentation.ts).
 */

const INSTALLED = Symbol.for("narrow-gate.abortReasonStacks");

type Patchable = { [INSTALLED]?: () => void };

/** True for an Error from this realm or another one (an Error's stack can't be read for anything else). */
function isError(value: unknown): value is Error {
  return value instanceof Error || Object.prototype.toString.call(value) === "[object Error]";
}

/** Turns the reason's stack into text now. Never throws: aborting must work whatever the stack formatter does. */
function formatReasonStack(controller: AbortController): void {
  try {
    const reason: unknown = controller.signal.reason;
    if (isError(reason)) void reason.stack;
  } catch {
    // A custom Error.prepareStackTrace that throws, or `abort` called on something that isn't an AbortController
    // (the original call has already thrown its own error, which is the one the caller sees).
  }
}

/**
 * Makes every `AbortController#abort` in this process format its reason's stack once the abort has happened. Returns a
 * function that puts the original `abort` back (for tests). Installing again changes nothing and returns the same
 * function.
 */
export function releaseAbortReasonStacks(): () => void {
  const proto = AbortController.prototype as AbortController & Patchable;
  const installed = proto[INSTALLED];
  if (installed) return installed;
  const original = Object.getOwnPropertyDescriptor(AbortController.prototype, "abort");
  const abort = original?.value as ((this: AbortController, ...args: unknown[]) => void) | undefined;
  if (!original || typeof abort !== "function") return () => {};
  const patched = {
    abort(this: AbortController, ...args: unknown[]): void {
      try {
        return abort.apply(this, args);
      } finally {
        formatReasonStack(this);
      }
    },
  }.abort;
  const restore = () => {
    if (AbortController.prototype.abort === patched) Object.defineProperty(AbortController.prototype, "abort", original);
    if ((AbortController.prototype as AbortController & Patchable)[INSTALLED] === restore) delete (AbortController.prototype as AbortController & Patchable)[INSTALLED];
  };
  Object.defineProperty(AbortController.prototype, "abort", { ...original, value: patched });
  Object.defineProperty(AbortController.prototype, INSTALLED, { configurable: true, value: restore });
  return restore;
}
