// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * requireUser tells a server action's own function apart from a page render (including the page Next re-renders after
 * an action, in the same POST, which still carries the action header) by the request store's phase. That store is
 * Next.js internals, so these checks pin what the app relies on to the installed Next: a Next upgrade that changes it
 * fails here instead of silently sending members to the generic error screen. Also: outage log lines (F2).
 */
await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
});

const { insideServerAction } = await import("@/server/server-action-phase");
const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
const { logAuthUnavailable, AUTH_UNAVAILABLE_LOG_INTERVAL_MS } = await import("@/lib/auth-unavailable-page");

const require = createRequire(import.meta.url);
const nextFile = (p: string) => readFileSync(require.resolve(`next/dist/${p}`), "utf8");

describe("what requireUser relies on in the installed Next.js", () => {
  it("an action runs in the 'action' phase, and the re-render after it in the 'render' phase, of the same request store", () => {
    const src = nextFile("server/app-render/action-handler.js");
    const body = src.slice(src.indexOf("async function executeActionAndPrepareForRender"));
    expect(body.length).toBeLessThan(src.length);
    const fn = body.slice(0, body.indexOf("\n}\n") + 2);
    // phase = 'action', then the action runs inside the store, and phase = 'render' in finally (before the re-render).
    expect(fn).toMatch(/requestStore\.phase = 'action';\s*try \{\s*return await [\w.]*workUnitAsyncStorage\.run\(requestStore, \(\)=>action\.apply\(null, args\)\);\s*\} finally\s*\{\s*requestStore\.phase = 'render';/);
  });

  it("next/headers reads the same request store this app imports (an unbundled '.external' module)", () => {
    expect(nextFile("server/request/headers.js")).toContain('require("../app-render/work-unit-async-storage.external")');
    expect(require.resolve("next/dist/server/app-render/work-unit-async-storage.external")).toMatch(/\.external\.js$/);
  });
});

describe("insideServerAction", () => {
  const withHeader = new Headers({ "next-action": "7f3a0c1d2e" });
  const without = new Headers();
  const inStore = <T>(store: object, fn: () => T) => workUnitAsyncStorage.run(store as never, fn);

  it("is true only in the 'action' phase, whatever the headers say", () => {
    expect(inStore({ type: "request", phase: "action" }, () => insideServerAction(withHeader))).toBe(true);
    expect(inStore({ type: "request", phase: "action" }, () => insideServerAction(without))).toBe(true);
    // The re-render after an action still carries the header; a GET can carry one too.
    expect(inStore({ type: "request", phase: "render" }, () => insideServerAction(withHeader))).toBe(false);
    expect(inStore({ type: "request", phase: "after" }, () => insideServerAction(withHeader))).toBe(false);
  });

  it("falls back to the action header outside a request store, or if Next stops keeping a phase", () => {
    expect(insideServerAction(withHeader)).toBe(true);
    expect(insideServerAction(without)).toBe(false);
    expect(inStore({ type: "request" }, () => insideServerAction(withHeader))).toBe(true);
    expect(inStore({ type: "prerender", phase: "render" }, () => insideServerAction(withHeader))).toBe(true);
  });
});

describe("outage log lines", () => {
  afterEach(() => vi.restoreAllMocks());

  it("one line per place per interval, with the route only (no query), and the number held back", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const t0 = 1_900_000_000_000;
    logAuthUnavailable("page", "/train/workout/11111111-1111-4111-8111-111111111111?day=d1&token=abc", t0);
    logAuthUnavailable("page", "/home", t0 + 1);
    logAuthUnavailable("page", "/home", t0 + 2);
    logAuthUnavailable("middleware", "/nutrition", t0 + 3);
    expect(warn).toHaveBeenCalledTimes(2);
    const first = JSON.parse(warn.mock.calls[0]![0] as string);
    expect(first).toMatchObject({ level: "warn", scope: "auth.unavailable", where: "page", route: "/train", heldBack: 0 });
    expect(warn.mock.calls[0]![0]).not.toMatch(/day=|token|1111/);
    expect(JSON.parse(warn.mock.calls[1]![0] as string)).toMatchObject({ where: "middleware", route: "/nutrition" });

    logAuthUnavailable("page", "/progress", t0 + AUTH_UNAVAILABLE_LOG_INTERVAL_MS);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(JSON.parse(warn.mock.calls[2]![0] as string)).toMatchObject({ where: "page", route: "/progress", heldBack: 2 });
  });

  it("a path that isn't a same-site path is logged as '/'", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    logAuthUnavailable("action", "//evil.example/x", 2_000_000_000_000);
    logAuthUnavailable("middleware", null, 2_000_000_000_000);
    expect(JSON.parse(warn.mock.calls[0]![0] as string)).toMatchObject({ where: "action", route: "/" });
    expect(JSON.parse(warn.mock.calls[1]![0] as string)).toMatchObject({ where: "middleware", route: "/" });
  });
});
