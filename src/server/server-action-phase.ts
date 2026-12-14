import "server-only";
// Next.js's own request store (the same instance next/headers reads: ".external" modules are never bundled). It is not
// a public API, so tests/unit/server-action-phase.test.ts pins the behaviour this relies on to the installed Next.
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";

/**
 * Whether the calling code runs inside a server action's own function, rather than rendering a page.
 *
 * Next's action header is not enough: after an action, Next re-renders the page in the same POST, and that render
 * still sees the header. Next marks the request's phase "action" only while the action function runs and "render"
 * again before that re-render (executeActionAndPrepareForRender in next/dist/server/app-render/action-handler.js), so
 * the phase is the answer. Outside a request store (a unit test with next/headers stubbed), or if a later Next stops
 * keeping a phase, it falls back to the header.
 */
export function insideServerAction(requestHeaders: Pick<Headers, "has">): boolean {
  const store = workUnitAsyncStorage.getStore();
  if (store?.type === "request" && typeof store.phase === "string") return store.phase === "action";
  return requestHeaders.has("next-action");
}
