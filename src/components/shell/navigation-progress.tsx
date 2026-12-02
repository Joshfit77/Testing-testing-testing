"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

/**
 * The screen a tap is taking the member to, while it is still on its way (null otherwise). Kept outside React so the
 * bar and the placeholder, mounted in different places, share it.
 *
 * Why this exists: a route-level `loading.tsx` (or any `<Suspense>` around late server data) cannot be used on
 * Next 15.5, where a screen that streams part of itself drops every later in-place refresh (IMPLEMENTATION_STATUS.md,
 * limitation 2; tests/unit/no-streamed-sections.test.ts). So the placeholder is drawn by the shell instead, from the
 * tap itself, and never touches how a screen is rendered.
 */
let pendingPath: string | null = null;
const listeners = new Set<() => void>();
function setPendingPath(next: string | null) {
  if (pendingPath === next) return;
  pendingPath = next;
  for (const l of listeners) l();
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The pathname of a navigation in flight to a different screen, or null. */
export function usePendingPath(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => pendingPath,
    () => null,
  );
}

/** Should this click start the indicator? Same-screen links (a hash, the page itself) and new-tab clicks never do. */
export function navigationTarget(e: Pick<MouseEvent, "defaultPrevented" | "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "target">, here: Pick<Location, "href" | "origin" | "pathname" | "search">): URL | null {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const a = (e.target as Element | null)?.closest?.("a");
  if (!a || a.target === "_blank" || a.hasAttribute("download")) return null;
  let url: URL;
  try {
    url = new URL(a.href, here.href);
  } catch {
    return null;
  }
  if (url.origin !== here.origin) return null;
  if (url.pathname === here.pathname && url.search === here.search) return null;
  return url;
}

function Bar() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [active, setActive] = useState(false);

  // Any committed route change ends the indicator.
  useEffect(() => {
    setActive(false);
    setPendingPath(null);
  }, [pathname, search]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const url = navigationTarget(e, window.location);
      if (!url) return;
      setActive(true);
      // Only a move to a different screen gets a placeholder; a filter or tab change on the same screen keeps its
      // content. Every in-app link here navigates when tapped (the router cancels the browser's own handling of the
      // click, so "was it cancelled" cannot be read from the event). A link that may go nowhere (it asks first, or
      // acts in place) must carry data-no-placeholder, and the placeholder also gives up by itself (PLACEHOLDER_MAX_MS).
      const a = (e.target as Element | null)?.closest?.("a");
      if (url.pathname !== window.location.pathname && !a?.hasAttribute("data-no-placeholder")) setPendingPath(url.pathname);
    };
    // Back/forward (and a page restored from the browser's cache) never leave a placeholder behind.
    const clear = () => setPendingPath(null);
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", clear);
    window.addEventListener("pageshow", clear);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", clear);
      window.removeEventListener("pageshow", clear);
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => setActive(false), 15_000); // never get stuck
    return () => clearTimeout(t);
  }, [active]);

  if (!active) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden" role="progressbar" aria-label="Loading page">
      <div className="h-full w-1/3 animate-[ngf-progress_1.1s_ease-in-out_infinite] bg-gold-gradient" />
      <style>{`@keyframes ngf-progress{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}`}</style>
    </div>
  );
}

/** Thin gold bar shown while a client-side navigation is in flight. */
export function NavigationProgress() {
  return (
    <Suspense fallback={null}>
      <Bar />
    </Suspense>
  );
}

/** How long a tap may go unanswered before the placeholder appears: a fast screen never flashes one. */
export const PLACEHOLDER_DELAY_MS = 180;
/** The longest a placeholder stays if the screen never arrives (offline, a failed request): the old screen returns. */
export const PLACEHOLDER_MAX_MS = 8_000;

/**
 * A placeholder of the next screen, drawn over the content area while a slow navigation is in flight: a title, a row
 * of two tiles and three cards, in the app's own shapes. The tab bar and the sidebar stay as they are and stay usable.
 */
export function NavigationPlaceholder({ collapsed }: { collapsed: boolean }) {
  const target = usePendingPath();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!target) {
      setShown(false);
      return;
    }
    const show = setTimeout(() => setShown(true), PLACEHOLDER_DELAY_MS);
    const giveUp = setTimeout(() => setPendingPath(null), PLACEHOLDER_MAX_MS);
    return () => {
      clearTimeout(show);
      clearTimeout(giveUp);
    };
  }, [target]);

  if (!target || !shown) return null;
  return (
    <div
      aria-hidden
      data-testid="navigation-placeholder"
      className={cn("pointer-events-none fixed inset-y-0 right-0 left-0 z-30 overflow-hidden bg-background", collapsed ? "md:left-20" : "md:left-64")}
    >
      <div className="mx-auto w-full max-w-6xl space-y-4 px-4 pt-[calc(env(safe-area-inset-top)+1rem)] md:px-8 md:pt-8">
        <div className="flex items-center justify-between gap-3">
          <div className="skeleton h-9 w-40 rounded-xl" />
          <div className="flex gap-2">
            <div className="skeleton size-10 rounded-full" />
            <div className="skeleton size-10 rounded-full" />
          </div>
        </div>
        <div className="skeleton h-40 rounded-2xl" />
        <div className="grid grid-cols-2 gap-3">
          <div className="skeleton h-20 rounded-2xl" />
          <div className="skeleton h-20 rounded-2xl" />
        </div>
        <div className="skeleton h-28 rounded-2xl" />
        <div className="skeleton h-28 rounded-2xl" />
        <div className="skeleton h-28 rounded-2xl" />
      </div>
    </div>
  );
}
