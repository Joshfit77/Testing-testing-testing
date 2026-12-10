"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { prefersReducedMotion } from "@/lib/keyboard";

/**
 * Short exercise demo clip: muted, looping and inline (so iOS doesn't jump to fullscreen), with controls.
 * Autoplays unless the viewer prefers reduced motion.
 *
 * If the clip cannot be played (the file is gone, the connection dropped, the format is not supported), the
 * `fallback` is shown in its place with a line saying so: a member never sees a dead black box where the
 * demonstration should be. Without a fallback the message alone is shown.
 */
export function DemoVideo({
  src,
  label,
  poster,
  captionsSrc,
  fallback,
  loop = true,
}: {
  src: string;
  label: string;
  /** Still shown before the clip loads. */
  poster?: string | null;
  /** WebVTT captions or cue text, when the clip has them. */
  captionsSrc?: string | null;
  /** What to show if the clip cannot be played (normally the animated demonstration). */
  fallback?: ReactNode;
  loop?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  // Which clip failed: a new `src` gets a fresh attempt.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === src;
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    // The clip can fail while the page is still loading, before React is listening for it (the browser starts on the
    // file as soon as it reads the tag). So listen here as well, and look for a failure that already happened.
    const onError = () => setFailedSrc(src);
    video.addEventListener("error", onError);
    const late = window.setTimeout(() => {
      if (video.error) onError();
    }, 0);
    const stop = () => {
      video.removeEventListener("error", onError);
      window.clearTimeout(late);
    };
    // Respect both the phone's Reduce Motion and the app's own setting: no autoplay, the controls still work.
    if (prefersReducedMotion()) return stop;
    video.muted = true; // React doesn't reliably reflect the muted attribute, which autoplay requires.
    void video.play().catch(() => {
      /* autoplay blocked (e.g. low-power mode) — controls remain available */
    });
    return stop;
  }, [src, failed]);
  if (failed) {
    return (
      <div data-testid="demo-video-fallback">
        <p role="status" className="mb-2 rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-muted-foreground">
          The video could not be played{fallback ? ", so the animated demonstration is shown instead" : ""}. The written steps still apply.
        </p>
        {fallback}
      </div>
    );
  }
  return (
    <video
      ref={ref}
      src={src}
      poster={poster ?? undefined}
      muted
      loop={loop}
      playsInline
      controls
      preload="metadata"
      className="w-full rounded-xl bg-black"
      aria-label={label}
      onError={() => setFailedSrc(src)}
      data-testid="demo-video"
    >
      {captionsSrc && <track kind="captions" src={captionsSrc} srcLang="en" label="English" default />}
    </video>
  );
}
