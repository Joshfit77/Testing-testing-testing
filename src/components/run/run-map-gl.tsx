"use client";

/**
 * The interactive route map (MapLibre GL JS, BSD-3-Clause). Loaded only by run-map.tsx, on its own, after the page is
 * interactive, so the library never enters another screen's bundle.
 *
 * What it guarantees:
 *   - The route is drawn from its own points on a plain background first, with nothing fetched from anywhere. The
 *     wrapper only shows this map once that first drawing has happened (onReady); if it never does (no worker, a
 *     broken context), onFail keeps the plain drawing instead.
 *   - A street-map background is added afterwards, and only when the owner configured one. Its style document is
 *     fetched and checked here; a failure of any kind leaves (or puts back) the plain background with the route on it.
 *   - Failed tiles, fonts or icons are ignored: they can never take the route down.
 *   - The provider's attribution is shown in full (never folded away) whenever a background is on.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource, type LngLatBoundsLike, type Map as MapLibreMap, type Marker, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./run-map-gl.css";
import { LocateFixed, Minus, Plus, Route } from "lucide-react";
import { distanceMarkers } from "@/components/run/route-map";
import type { TileConfig } from "@/lib/domain/map-tiles";
import { looksLikeMapStyle, routeBounds, routeCollections, type LngLat } from "@/lib/domain/route-geometry";

export type BasemapState = "none" | "loading" | "shown" | "failed";

export interface RunMapGlProps {
  lines: LngLat[][];
  unit: "km" | "mi";
  current: { lat: number; lng: number; accuracy: number } | null;
  /** A recording in progress: the map keeps the current position in view until the member moves the map themselves. */
  live: boolean;
  /** The configured MapLibre style URL, or null for no street-map background. */
  styleUrl: string | null;
  /** The earlier raster-tile configuration (map-tiles.ts), used as the background when no style URL is set. */
  raster: TileConfig | null;
  /** The wrapper is showing this map (it stays hidden under the plain drawing until onReady). */
  visible: boolean;
  onReady: () => void;
  onFail: () => void;
  onBasemap: (state: BasemapState) => void;
}

const BACKGROUND = "#100f0d";
const GOLD = "#C9A54C";
const SRC_ROUTE = "ngf-route";
const SRC_BREAKS = "ngf-breaks";
const SRC_ACCURACY = "ngf-accuracy";
/** If the route has not been drawn this long after the map was created, the plain drawing stays (ms). */
const READY_TIMEOUT_MS = 8000;
/** How long the background's style document may take, and how long its first application may take (ms). */
const STYLE_TIMEOUT_MS = 8000;
const APPLY_TIMEOUT_MS = 5000;
const FIT = { padding: 36, maxZoom: 17 } as const;
const LIVE_ZOOM = 16;

type Collections = ReturnType<typeof routeCollections>;

/** The whole style: the background (plain, raster tiles, or the provider's style) with the route's layers on top. */
function buildStyle(base: StyleSpecification | null, raster: TileConfig | null, data: Collections): StyleSpecification {
  const plain: Pick<StyleSpecification, "sources" | "layers"> = raster
    ? {
        sources: { "ngf-raster": { type: "raster", tiles: [raster.url], tileSize: 256, maxzoom: raster.maxZoom, attribution: raster.attribution } },
        layers: [
          { id: "ngf-background", type: "background", paint: { "background-color": BACKGROUND } },
          // Dimmed, as on the plain drawing, so the route stays the brightest thing on the map.
          { id: "ngf-raster", type: "raster", source: "ngf-raster", paint: { "raster-opacity": 0.55 } },
        ],
      }
    : { sources: {}, layers: [{ id: "ngf-background", type: "background", paint: { "background-color": BACKGROUND } }] };
  const under = base ?? { version: 8 as const, ...plain };
  return {
    ...under,
    version: 8,
    sources: {
      ...under.sources,
      [SRC_ACCURACY]: { type: "geojson", data: data.accuracy },
      [SRC_BREAKS]: { type: "geojson", data: data.breaks },
      [SRC_ROUTE]: { type: "geojson", data: data.route },
    },
    layers: [
      ...under.layers,
      { id: "ngf-accuracy", type: "fill", source: SRC_ACCURACY, paint: { "fill-color": "#6aa6ff", "fill-opacity": 0.16, "fill-outline-color": "#6aa6ff" } },
      { id: "ngf-breaks", type: "line", source: SRC_BREAKS, paint: { "line-color": "#a39a86", "line-opacity": 0.6, "line-width": 1.5, "line-dasharray": [2, 2.5] } },
      { id: "ngf-route-casing", type: "line", source: SRC_ROUTE, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#0b0a07", "line-opacity": 0.75, "line-width": 6.5 } },
      { id: "ngf-route", type: "line", source: SRC_ROUTE, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": GOLD, "line-width": 3.5 } },
    ],
  };
}

function markerElement(kind: "start" | "finish" | "here" | "distance", label: string, text?: string): HTMLDivElement {
  const el = document.createElement("div");
  el.className = `ngf-map-marker ngf-map-marker-${kind}`;
  el.setAttribute("aria-label", label);
  el.setAttribute("role", "img");
  el.title = label;
  if (text) el.textContent = text;
  return el;
}

export function RunMapGl({ lines, unit, current, live, styleUrl, raster, visible, onReady, onFail, onBasemap }: RunMapGlProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  // Following the runner is on from the start of a live recording, and off once they move the map themselves.
  const [following, setFollowing] = useState(live);
  const followingRef = useRef(live);
  followingRef.current = following;

  // The latest props, for callbacks created once with the map.
  const latest = useRef({ lines, current, raster, base: null as StyleSpecification | null, onReady, onFail, onBasemap });
  latest.current.lines = lines;
  latest.current.current = current;
  latest.current.raster = raster;
  latest.current.onReady = onReady;
  latest.current.onFail = onFail;
  latest.current.onBasemap = onBasemap;

  const attributionShown = useRef(false);
  const markers = useRef<{ start: Marker | null; finish: Marker | null; here: Marker | null; distance: Marker[]; distanceKey: string }>({ start: null, finish: null, here: null, distance: [], distanceKey: "" });

  // ------------------------------------------------------------------ Create the map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let settled = false;
    const fail = () => {
      if (settled) return;
      settled = true;
      latest.current.onFail();
    };
    let map: MapLibreMap;
    try {
      const { lines: l, current: c, raster: r } = latest.current;
      const bounds = routeBounds(l, c);
      map = new maplibregl.Map({
        container: el,
        style: buildStyle(null, r, routeCollections(l, c)),
        attributionControl: false,
        // One finger scrolls the page and two move the map; Ctrl (or ⌘) + scroll zooms. The buttons always work.
        cooperativeGestures: true,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        // Raster tiles (the earlier configuration) then load as plain images, which the image policy already allows.
        refreshExpiredTiles: false,
        maxZoom: 18.5,
        ...(live && c ? { center: [c.lng, c.lat] as [number, number], zoom: LIVE_ZOOM } : bounds ? { bounds: bounds as LngLatBoundsLike, fitBoundsOptions: FIT } : { center: [0, 0] as [number, number], zoom: 1 }),
      });
    } catch {
      fail();
      return;
    }
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    // A failed tile, font, icon or style request is reported here. None of them may take the route down, and with a
    // listener attached the library does not write them to the console.
    map.on("error", () => undefined);
    // Top left: the bottom edge belongs to the provider's attribution, which is shown in full and can be as wide as a phone.
    map.addControl(new maplibregl.ScaleControl({ unit: unit === "mi" ? "imperial" : "metric", maxWidth: 96 }), "top-left");
    if (latest.current.raster) {
      // The tile provider's attribution in full, not folded behind a button.
      map.addControl(new maplibregl.AttributionControl({ compact: false }), "bottom-right");
      attributionShown.current = true;
    }
    // The member moved the map themselves: stop following until they ask for it again.
    map.on("dragstart", () => setFollowing(false));
    // Whenever a style has been applied (the first one, or a background later), the route's data is the latest.
    map.on("style.load", () => syncData(map, latest.current.lines, latest.current.current));
    const giveUp = window.setTimeout(fail, READY_TIMEOUT_MS);
    // "idle": everything in the plain style has been drawn once, the route included.
    map.once("idle", () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(giveUp);
      setReady(true);
      latest.current.onReady();
    });
    const held = markers.current;
    return () => {
      settled = true;
      window.clearTimeout(giveUp);
      for (const m of [held.start, held.finish, held.here, ...held.distance]) m?.remove();
      markers.current = { start: null, finish: null, here: null, distance: [], distanceKey: "" };
      attributionShown.current = false;
      mapRef.current = null;
      map.remove();
    };
    // Created once: later changes to the route and position are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------------ The street-map background, when configured
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    if (!styleUrl) {
      latest.current.onBasemap(latest.current.raster ? "shown" : "none");
      return;
    }
    let cancelled = false;
    let applyTimer: number | undefined;
    const controller = new AbortController();
    const fetchTimer = window.setTimeout(() => controller.abort(), STYLE_TIMEOUT_MS);
    const failed = () => {
      if (cancelled) return;
      latest.current.onBasemap("failed");
    };
    /** Put the plain background back (with the route on it): used when the provider's style can't be applied. */
    const restore = () => {
      if (cancelled) return;
      latest.current.base = null;
      try {
        map.setStyle(buildStyle(null, latest.current.raster, routeCollections(latest.current.lines, latest.current.current)), { diff: false });
      } catch {
        latest.current.onFail();
        return;
      }
      failed();
    };
    latest.current.onBasemap("loading");
    fetch(styleUrl, { signal: controller.signal, credentials: "omit" })
      .then((res) => (res.ok ? (res.json() as Promise<unknown>) : Promise.reject(new Error("style request refused"))))
      .then((json) => {
        if (cancelled) return;
        if (!looksLikeMapStyle(json)) throw new Error("not a map style");
        const base = json as unknown as StyleSpecification;
        let applied = false;
        const onApplied = () => {
          if (cancelled || applied) return;
          // The library drops a style it finds invalid and leaves an empty one: then the route's source is missing.
          if (!map.getSource(SRC_ROUTE)) return restore();
          applied = true;
          window.clearTimeout(applyTimer);
          latest.current.base = base;
          // The provider's attribution in full, not folded behind a button.
          if (!attributionShown.current) {
            map.addControl(new maplibregl.AttributionControl({ compact: false }), "bottom-right");
            attributionShown.current = true;
          }
          latest.current.onBasemap("shown");
        };
        map.once("style.load", onApplied);
        applyTimer = window.setTimeout(() => {
          if (!applied) {
            map.off("style.load", onApplied);
            restore();
          }
        }, APPLY_TIMEOUT_MS);
        map.setStyle(buildStyle(base, null, routeCollections(latest.current.lines, latest.current.current)), { diff: false });
      })
      .catch(() => {
        if (cancelled) return;
        // Nothing was applied (the request failed or the document was not a style), or applying it threw.
        if (!map.getSource(SRC_ROUTE)) restore();
        else failed();
      })
      .finally(() => window.clearTimeout(fetchTimer));
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(fetchTimer);
      window.clearTimeout(applyTimer);
    };
  }, [ready, styleUrl]);

  // ------------------------------------------------------------------ Route, position and markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    syncData(map, lines, current);

    const held = markers.current;
    const place = (existing: Marker | null, at: LngLat | null, make: () => HTMLDivElement): Marker | null => {
      if (!at) {
        existing?.remove();
        return null;
      }
      if (existing) return existing.setLngLat(at);
      return new maplibregl.Marker({ element: make() }).setLngLat(at).addTo(map);
    };
    const first = lines[0]?.[0] ?? null;
    const last = lines.at(-1)?.at(-1) ?? null;
    held.start = place(held.start, first, () => markerElement("start", "Start"));
    // While recording, the end of the line is where you are: the finish marker is for a finished route.
    held.finish = place(held.finish, current ? null : last, () => markerElement("finish", "Finish"));
    held.here = place(held.here, current ? [current.lng, current.lat] : null, () => markerElement("here", "You are here"));
    if (held.here && current) {
      const el = held.here.getElement();
      el.title = `You are here (±${Math.round(current.accuracy)} m)`;
      el.setAttribute("aria-label", el.title);
    }

    // A marker at each whole kilometre or mile, at most about ten (as on the plain drawing).
    const all = distanceMarkers(lines, unit);
    const every = all.length > 10 ? Math.ceil(all.length / 10) : 1;
    const shown = all.filter((m) => m.n % every === 0);
    const key = shown.map((m) => `${m.n}:${m.at[0].toFixed(5)},${m.at[1].toFixed(5)}`).join("|");
    if (key !== held.distanceKey) {
      for (const m of held.distance) m.remove();
      held.distance = shown.map((m) => new maplibregl.Marker({ element: markerElement("distance", `${m.n} ${unit}`, String(m.n)) }).setLngLat(m.at).addTo(map));
      held.distanceKey = key;
    }
  }, [lines, current, unit, ready]);

  // The test ids go on only while this map is the one on screen, so a position is never found twice (here and on the
  // plain drawing underneath).
  useEffect(() => {
    const held = markers.current;
    const set = (m: Marker | null, id: string) => {
      const el = m?.getElement();
      if (!el) return;
      if (visible) el.setAttribute("data-testid", id);
      else el.removeAttribute("data-testid");
    };
    set(held.start, "route-start");
    set(held.finish, "route-finish");
    set(held.here, "route-current");
    for (const m of held.distance) set(m, "route-marker");
  }, [visible, lines, current, ready]);

  // ------------------------------------------------------------------ Camera
  const fit = useCallback(() => {
    const map = mapRef.current;
    const bounds = routeBounds(latest.current.lines, latest.current.current);
    if (map && bounds) map.fitBounds(bounds as LngLatBoundsLike, { ...FIT, duration: 500 });
  }, []);

  // Follow the runner: keep the position in the middle, at whatever zoom the member chose.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !live || !following || !current) return;
    map.easeTo({ center: [current.lng, current.lat], duration: 700 });
  }, [current, following, live, ready]);

  // A finished route (not live) is fitted again if it changes after the first drawing.
  const routeKey = live ? "" : `${lines.length}:${lines.at(-1)?.length ?? 0}`;
  const firstRoute = useRef(routeKey);
  useEffect(() => {
    if (!ready || live || routeKey === firstRoute.current) return;
    firstRoute.current = routeKey;
    fit();
  }, [routeKey, live, ready, fit]);

  const zoom = (by: number) => mapRef.current?.easeTo({ zoom: (mapRef.current.getZoom() ?? LIVE_ZOOM) + by, duration: 250 });
  const control = "flex size-11 items-center justify-center rounded-xl border border-border bg-background/90 text-foreground shadow-md backdrop-blur transition-colors hover:border-gold-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-highlight [&_svg]:size-5";

  return (
    <div className="ngf-run-map absolute inset-0" style={{ visibility: visible ? "visible" : "hidden" }} data-testid={visible ? "route-interactive" : undefined} aria-hidden={visible ? undefined : true}>
      {/* Sized by height and width, not by position: the library sets `position: relative` on its container. */}
      <div ref={containerRef} className="h-full w-full" />
      {visible && (
        <div className="absolute right-2 top-2 z-10 flex flex-col gap-1.5" role="group" aria-label="Map controls">
          <button type="button" className={control} aria-label="Zoom in" onClick={() => zoom(1)}>
            <Plus aria-hidden />
          </button>
          <button type="button" className={control} aria-label="Zoom out" onClick={() => zoom(-1)}>
            <Minus aria-hidden />
          </button>
          {live && !following ? (
            <button
              type="button"
              className={control}
              aria-label="Follow my position"
              onClick={() => {
                setFollowing(true);
                const c = latest.current.current;
                if (c) mapRef.current?.easeTo({ center: [c.lng, c.lat], zoom: Math.max(mapRef.current.getZoom(), LIVE_ZOOM - 1), duration: 500 });
              }}
            >
              <LocateFixed aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              className={control}
              aria-label="Show the whole route"
              onClick={() => {
                // Looking at the whole route is the member's choice of view: following stops until they ask again.
                if (live) setFollowing(false);
                fit();
              }}
            >
              <Route aria-hidden />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Give the map's sources the latest route and position (a no-op while a style is being swapped in). */
function syncData(map: MapLibreMap, lines: LngLat[][], current: { lat: number; lng: number; accuracy: number } | null) {
  const data = routeCollections(lines, current);
  (map.getSource(SRC_ROUTE) as GeoJSONSource | undefined)?.setData(data.route);
  (map.getSource(SRC_BREAKS) as GeoJSONSource | undefined)?.setData(data.breaks);
  (map.getSource(SRC_ACCURACY) as GeoJSONSource | undefined)?.setData(data.accuracy);
}
