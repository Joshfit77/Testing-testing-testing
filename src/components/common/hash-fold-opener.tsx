"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { prefersReducedMotion } from "@/lib/keyboard";

/** How long to keep looking for the target while the destination is still streaming in. */
const WAIT_MS = 4000;

/** The element a `#fragment` points at, or null. */
function targetOf(hash: string): HTMLElement | null {
  if (!hash || hash === "#") return null;
  let id = hash.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {
    /* keep it as written */
  }
  return document.getElementById(id);
}

/** Opens `el` (when it is a fold itself) and every closed <details> around it. Returns whether any fold was opened. */
export function openFoldsAround(el: Element): boolean {
  let opened = false;
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement && !node.open) {
      node.open = true;
      opened = true;
    }
  }
  return opened;
}

/**
 * Shows the target of `hash` when it sits inside a closed fold: opens the folds, then scrolls it into view (an instant
 * jump with reduced motion). A target that is already visible is left to the browser and the router. Returns whether
 * the target exists on the page.
 */
export function revealHashTarget(hash: string): boolean {
  const el = targetOf(hash);
  if (!el) return false;
  if (openFoldsAround(el)) el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  return true;
}

/** Reveals the current URL's target now, or as soon as it renders (for up to WAIT_MS). Returns a cleanup. */
function revealWhenReady(): () => void {
  const hash = window.location.hash;
  if (!hash || revealHashTarget(hash)) return () => {};
  const observer = new MutationObserver(() => {
    if (window.location.hash !== hash || revealHashTarget(hash)) stop();
  });
  const timer = window.setTimeout(() => stop(), WAIT_MS);
  function stop() {
    observer.disconnect();
    window.clearTimeout(timer);
  }
  observer.observe(document.body, { childList: true, subtree: true });
  return stop;
}

/**
 * Deep links into folded sections (`/faith#practices`, `/nutrition#targets-title`). A browser opens a closed
 * <details> around a link's target only on a full page load; after an in-app (soft) navigation the target is still
 * folded away, and the router's own hash scroll skips it because a folded element has no size. This opens the folds
 * around the target and scrolls to it after every navigation, on `hashchange`, and when a link to another part of
 * the same screen is tapped. Mounted once in the (app) layout.
 */
export function HashFoldOpener() {
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => revealWhenReady(), [pathname, search]);

  useEffect(() => {
    const onHashChange = () => revealHashTarget(window.location.hash);
    // A link to another part of this same screen changes only the hash: no new route renders and the router doesn't
    // fire `hashchange`, so open the fold as the link is tapped (the router then scrolls to the now-visible target).
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement) || !a.hash) return;
      if (a.origin !== window.location.origin || a.pathname !== window.location.pathname || a.search !== window.location.search) return;
      revealHashTarget(a.hash);
    };
    window.addEventListener("hashchange", onHashChange);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  return null;
}
