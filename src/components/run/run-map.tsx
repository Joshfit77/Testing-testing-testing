"use client";

import { Component, useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import { distanceMarkers, RouteMap } from "@/components/run/route-map";
import { mapStyleFromEnv } from "@/lib/domain/map-style";
import { tileConfigFromEnv } from "@/lib/domain/map-tiles";
import { drawableLines, type LngLat } from "@/lib/domain/route-geometry";
import { cn } from "@/lib/utils";
import type { BasemapState, RunMapGlProps } from "@/components/run/run-map-gl";

/**
 * The run map: the recorded route as a line with start and finish, which can be panned and zoomed, and which follows
 * the current position during a recording.
 *
 * It always starts as the plain drawing made from the route's own points (route-map.tsx): that is what the server
 * sends, so the route is on screen before any script runs. In a browser with WebGL the interactive map is then loaded
 * as a chunk of its own (the map library never enters another screen's bundle) and takes over once it has drawn the
 * route. If the library can't load, WebGL is missing or the map never gets as far as drawing, the plain drawing simply
 * stays: there is no blank box and no error to read. A street-map background appears only when the owner configured
 * one (NEXT_PUBLIC_MAP_STYLE_URL, src/lib/domain/map-style.ts), and the route never depends on it.
 */

/**
 * The interactive map's module, fetched on its own after the page is usable: never on the server, and never by a
 * screen without a run map. A plain dynamic import rather than next/dynamic, because a chunk that fails to load
 * (offline after the page was cached, a deploy in between) must be caught here and leave the plain drawing; through
 * next/dynamic the failed load also surfaced as an unhandled page error.
 */
function loadInteractiveMap(): Promise<ComponentType<RunMapGlProps>> {
  return import("@/components/run/run-map-gl").then((m) => m.RunMapGl);
}

/** If the interactive map throws while drawing, the plain drawing takes its place again. */
class MapBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Can this browser draw with WebGL at all? (Not in the unit-test DOM, and not on a few old or locked-down devices.) */
export function webglAvailable(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined" || typeof WebGLRenderingContext === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

export function RunMap({
  coordinates,
  unit = "km",
  label,
  current = null,
  live = false,
  className,
}: {
  /** The route as stored: unbroken lines of [lng, lat] points. */
  coordinates: LngLat[][];
  unit?: "km" | "mi";
  /** What the map is, for a screen reader ("Route of this run"). */
  label?: string;
  /** Where the smoothed track puts the member now (during a recording). */
  current?: { lat: number; lng: number; accuracy: number } | null;
  /** A recording in progress: the map follows the position, and has a place on screen before the first fix. */
  live?: boolean;
  className?: string;
}) {
  const lines = useMemo(() => drawableLines(coordinates), [coordinates]);
  // "loading": the interactive map is being fetched or has not drawn the route yet, so the plain drawing is on screen.
  const [interactive, setInteractive] = useState<"off" | "loading" | "ready" | "failed">("off");
  const [basemap, setBasemap] = useState<BasemapState>("none");
  const [RunMapGl, setRunMapGl] = useState<ComponentType<RunMapGlProps> | null>(null);
  useEffect(() => {
    if (!webglAvailable()) return;
    let cancelled = false;
    setInteractive("loading");
    loadInteractiveMap()
      .then((component) => {
        if (!cancelled) setRunMapGl(() => component);
      })
      .catch(() => {
        if (!cancelled) setInteractive("failed");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const style = mapStyleFromEnv();
  // The earlier raster-tile setting still works, as the background when no style is configured.
  const raster = style ? null : tileConfigFromEnv();
  const hasContent = lines.length > 0 || Boolean(current);

  if (!hasContent) {
    // Nothing to draw. During a recording the map keeps its place, so the screen doesn't jump at the first fix.
    if (!live) return null;
    return (
      <div className={cn("flex aspect-[320/200] w-full items-center justify-center rounded-[14px] border border-border bg-[#100f0d] px-6 text-center text-sm text-muted-foreground", className)} data-testid="route-map-waiting">
        Your position and route appear here once there is a GPS fix.
      </div>
    );
  }

  const markers = distanceMarkers(lines, unit).length;
  const name = `${label ?? (lines.length ? `Route map with ${lines.length} recorded ${lines.length === 1 ? "stretch" : "stretches"}` : "Your position; the route appears as you move")}${markers ? `, ${markers} ${unit} marker${markers === 1 ? "" : "s"}` : ""}`;
  const showGl = RunMapGl != null && (interactive === "loading" || interactive === "ready");

  return (
    <div className={cn("space-y-1", className)}>
      <div className="relative aspect-[320/200] w-full overflow-hidden rounded-[14px] bg-[#100f0d]" role="group" aria-label={name} data-testid="route-map" data-map={interactive === "ready" ? "interactive" : "drawing"} data-basemap={basemap}>
        {interactive !== "ready" && <RouteMap coordinates={lines} className="block h-full w-full" unit={unit} label={label} current={current} testId="route-drawing" />}
        {showGl && RunMapGl && (
          <MapBoundary onError={() => setInteractive("failed")}>
            <RunMapGl
              lines={lines}
              unit={unit}
              current={current}
              live={live}
              styleUrl={style?.url ?? null}
              raster={raster}
              visible={interactive === "ready"}
              onReady={() => setInteractive("ready")}
              onFail={() => setInteractive("failed")}
              onBasemap={setBasemap}
            />
          </MapBoundary>
        )}
      </div>
      {interactive === "ready" && basemap === "failed" && (
        <p className="text-xs text-muted-foreground" data-testid="route-basemap-note">
          The street map couldn&apos;t load, so your route is shown on a plain background.
        </p>
      )}
    </div>
  );
}
