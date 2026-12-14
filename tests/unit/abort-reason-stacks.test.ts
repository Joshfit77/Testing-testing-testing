// @vitest-environment node
import { AsyncLocalStorage } from "node:async_hooks";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { releaseAbortReasonStacks } from "@/lib/abort-reason-stacks";

/**
 * A finished server render must not keep later requests in memory (src/lib/abort-reason-stacks.ts). React aborts each
 * render's cache controller with an Error from inside a setImmediate callback; until that Error's stack is read, V8
 * keeps the raw frames and the objects they were called on, here the Immediate, which still points at the other
 * Immediates of the same event-loop turn and, through their request contexts, at other renders. Measured before the
 * change: about 95 KB of heap kept per request under continuous load, out of memory at a 1 GB heap in about 8 minutes.
 *
 * These checks force a garbage collection and look through a WeakRef: an object the abort reason still holds survives.
 */
setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;

async function collect(): Promise<void> {
  // A WeakRef target stays alive until the current job ends, so let it end before collecting.
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    gc();
  }
}

/** Aborts `controller` with a fresh Error from inside a method of a large object; returns a WeakRef to that object. */
function abortFromMethod(controller: AbortController): WeakRef<object> {
  let holder: { payload: number[]; stop(): void } | null = {
    payload: new Array(10_000).fill(1),
    stop() {
      controller.abort(new Error("This render completed successfully."));
    },
  };
  holder.stop();
  const ref = new WeakRef(holder);
  holder = null;
  return ref;
}

/** Aborts `controller` with a fresh Error from inside a setImmediate callback; resolves to a WeakRef to the Immediate. */
function abortFromImmediate(controller: AbortController): Promise<WeakRef<object>> {
  return new Promise((resolve) => {
    setImmediate(function (this: object) {
      controller.abort(new Error("This render completed successfully."));
      resolve(new WeakRef(this));
    });
  });
}

let restore: () => void = () => {};
afterEach(() => {
  restore();
  restore = () => {};
  vi.unstubAllEnvs();
});

describe("abort reasons don't keep the objects their stack frames were called on", () => {
  it("is a real effect: without the change, the aborted controller's Error keeps the caller's object alive", async () => {
    const controller = new AbortController();
    const ref = abortFromMethod(controller);
    await collect();
    expect(controller.signal.aborted).toBe(true);
    expect(ref.deref()).toBeDefined();
  });

  it("frees the object a reason's stack frame was called on, once installed", async () => {
    restore = releaseAbortReasonStacks();
    const controller = new AbortController();
    const ref = abortFromMethod(controller);
    await collect();
    expect(controller.signal.aborted).toBe(true);
    expect(ref.deref()).toBeUndefined();
  });

  it("frees the Immediate an abort ran in (the link from one render to the next), once installed", async () => {
    restore = releaseAbortReasonStacks();
    const controller = new AbortController();
    const ref = await abortFromImmediate(controller);
    await collect();
    expect(ref.deref()).toBeUndefined();
  });

  it("frees the Immediate when abort is called with no reason (the standard AbortError is formatted too), once installed", async () => {
    restore = releaseAbortReasonStacks();
    const controller = new AbortController();
    const ref = await new Promise<WeakRef<object>>((resolve) => {
      setImmediate(function (this: object) {
        controller.abort();
        resolve(new WeakRef(this));
      });
    });
    await collect();
    expect((controller.signal.reason as DOMException).name).toBe("AbortError");
    expect(ref.deref()).toBeUndefined();
  });

  /**
   * The chain itself: several requests, each with its own async context, abort their render's controller from Immediates
   * that ran in the same turn of the event loop. Holding one request's context (as a long-lived socket does) must not
   * keep the others alive.
   */
  async function chainOfRenders(): Promise<boolean[]> {
    const als = new AsyncLocalStorage<{ id: number; payload: number[]; controller: AbortController }>();
    const refs: WeakRef<object>[] = [];
    let held: object | undefined;
    await new Promise<void>((done) => {
      for (let i = 0; i < 5; i++) {
        als.run({ id: i, payload: new Array(10_000).fill(i), controller: new AbortController() }, () => {
          setImmediate(() => {
            const store = als.getStore();
            store?.controller.abort(new Error("This render completed successfully."));
            if (i === 4) done();
          });
          const store = als.getStore();
          if (store) refs.push(new WeakRef(store));
        });
      }
    });
    held = refs[4]?.deref();
    await collect();
    const alive = refs.map((ref) => ref.deref() !== undefined);
    expect(held).toBeDefined();
    held = undefined;
    return alive;
  }

  it("is the chain that leaked: without the change, holding one request's context keeps the overlapping ones", async () => {
    const alive = await chainOfRenders();
    expect(alive[4]).toBe(true);
    expect(alive.slice(0, 4).some(Boolean)).toBe(true);
  });

  it("breaks that chain once installed: only the held request's context stays", async () => {
    restore = releaseAbortReasonStacks();
    expect(await chainOfRenders()).toEqual([false, false, false, false, true]);
  });

  it("keeps the same reason, stack text and listener behaviour", () => {
    restore = releaseAbortReasonStacks();
    const controller = new AbortController();
    const reason = new Error("done");
    const seen: unknown[] = [];
    controller.signal.addEventListener("abort", () => seen.push(controller.signal.reason));
    controller.abort(reason);
    controller.abort(new Error("second abort is ignored"));
    expect(controller.signal.aborted).toBe(true);
    expect(controller.signal.reason).toBe(reason);
    expect(seen).toEqual([reason]);
    expect(reason.stack).toMatch(/^Error: done\n\s+at /);
    expect(() => controller.signal.throwIfAborted()).toThrow(reason);
  });

  it("still uses the standard AbortError when no reason is given, and leaves other reasons alone", () => {
    restore = releaseAbortReasonStacks();
    const plain = new AbortController();
    plain.abort();
    expect((plain.signal.reason as DOMException).name).toBe("AbortError");
    const text = new AbortController();
    text.abort("stopped");
    expect(text.signal.reason).toBe("stopped");
    const stackGetter = vi.fn(() => "custom");
    const notAnError = { get stack() { return stackGetter(); } };
    const other = new AbortController();
    other.abort(notAnError);
    expect(other.signal.reason).toBe(notAnError);
    expect(stackGetter).not.toHaveBeenCalled();
  });

  it("never makes abort throw, even if formatting the stack throws", () => {
    restore = releaseAbortReasonStacks();
    const saved = Error.prepareStackTrace;
    Error.prepareStackTrace = () => {
      throw new Error("formatter failed");
    };
    try {
      const controller = new AbortController();
      expect(() => controller.abort(new Error("x"))).not.toThrow();
      expect(controller.signal.aborted).toBe(true);
    } finally {
      Error.prepareStackTrace = saved;
    }
    // Called on something that isn't an AbortController, abort still fails the way it always did.
    expect(() => AbortController.prototype.abort.call({} as AbortController)).toThrow(TypeError);
  });

  it("installs once, keeps abort's property shape, and can be put back", () => {
    const before = Object.getOwnPropertyDescriptor(AbortController.prototype, "abort");
    restore = releaseAbortReasonStacks();
    const patched = AbortController.prototype.abort;
    expect(patched).not.toBe(before?.value);
    expect(releaseAbortReasonStacks()).toBe(restore);
    expect(AbortController.prototype.abort).toBe(patched);
    const after = Object.getOwnPropertyDescriptor(AbortController.prototype, "abort");
    expect({ ...after, value: undefined }).toEqual({ ...before, value: undefined });
    restore();
    restore = () => {};
    expect(AbortController.prototype.abort).toBe(before?.value);
    expect(releaseAbortReasonStacks).not.toThrow();
    restore = releaseAbortReasonStacks();
    expect(AbortController.prototype.abort).not.toBe(before?.value);
  });

  it("is installed by the server's instrumentation on the Node.js runtime only", async () => {
    const original = AbortController.prototype.abort;
    const { register } = await import("@/instrumentation");
    vi.stubEnv("NEXT_RUNTIME", "edge");
    await register();
    expect(AbortController.prototype.abort).toBe(original);
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    await register();
    expect(AbortController.prototype.abort).not.toBe(original);
    restore = releaseAbortReasonStacks(); // the same restore function the instrumentation's install made
    restore();
    restore = () => {};
    expect(AbortController.prototype.abort).toBe(original);
  });
});
