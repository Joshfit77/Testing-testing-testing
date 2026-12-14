"use client";

import { useEffect, useRef, useState } from "react";
import { NarrowGateOpening } from "@/components/common/narrow-gate-opening";

const playing = (state: string | undefined) => state === "play" || state === "opening" || state === "entering" || state === "leaving";

/**
 * The full-screen opening, rendered by the root layout on every page. It is hidden unless the inline head script
 * (src/lib/opening.ts) set <html data-intro="play"> for this load, so it shows from the very first paint, and the
 * root layout keeps it mounted across in-app navigation, so tab switches never replay it. It waits at the shut door
 * until the door (or Enter Narrow Gate) is tapped. While it shows, the page beneath is inert and focus is inside the
 * dialog (on the dialog itself, so no focus ring is drawn at launch); when the script marks it done, it removes itself
 * and, if focus was in it, moves focus to the page's main region.
 */
export function AppOpeningOverlay({ verse, translation }: { verse: string; translation: string }) {
  const [mounted, setMounted] = useState(true);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    const overlay = ref.current;
    if (!overlay || !playing(root.dataset.intro)) {
      setMounted(false);
      return;
    }
    // The gate waits for a tap, for as long as it takes, so anything added to the page meanwhile (a portal, the
    // route announcer) is made inert too, and each element gets back exactly what it had.
    const wasInert = new Map<HTMLElement, boolean>();
    const hide = (els: Iterable<Node>) => {
      for (const el of els) {
        if (!(el instanceof HTMLElement) || el === overlay || el.contains(overlay) || wasInert.has(el)) continue;
        wasInert.set(el, el.inert);
        el.inert = true;
      }
    };
    hide(Array.from(document.body.children));
    const added = new MutationObserver((records) => records.forEach((r) => hide(Array.from(r.addedNodes))));
    added.observe(document.body, { childList: true });
    if (!overlay.contains(document.activeElement)) overlay.focus({ preventScroll: true });
    const restore = () => {
      observer.disconnect();
      added.disconnect();
      wasInert.forEach((was, el) => (el.inert = was));
      wasInert.clear();
    };
    const observer = new MutationObserver(() => {
      if (playing(root.dataset.intro)) return;
      const hadFocus = overlay.contains(document.activeElement);
      restore();
      if (hadFocus) {
        (document.activeElement as HTMLElement).blur();
        // Focus goes to the page the gate opened onto (its main region), not back to the top of the document, so a
        // keyboard or screen-reader user carries on from there. The page beneath is no longer inert at this point.
        const main = document.querySelector<HTMLElement>("main");
        if (main) {
          if (!main.hasAttribute("tabindex")) main.tabIndex = -1;
          main.focus({ preventScroll: true });
        }
      }
      setMounted(false);
    });
    observer.observe(root, { attributes: true, attributeFilter: ["data-intro"] });
    return restore;
  }, []);

  // Keep Tab inside the dialog (the page beneath is inert, but focus could otherwise leave for the browser's UI).
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
    // Only the buttons that are showing (Skip, the door, and Enter Narrow Gate once it has risen in).
    // Escape, Skip, the door and Enter all lead out, so the keyboard is never trapped.
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button")).filter((b) => getComputedStyle(b).visibility !== "hidden");
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && (document.activeElement === first || document.activeElement === e.currentTarget)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  if (!mounted) return null;
  return (
    <div ref={ref} className="ngo" role="dialog" aria-modal="true" aria-label="Narrow Gate Fitness opening" aria-describedby="ngo-verse ngo-hint" tabIndex={-1} onKeyDown={onKeyDown} data-testid="opening-overlay">
      <NarrowGateOpening verse={verse} translation={translation} />
    </div>
  );
}
