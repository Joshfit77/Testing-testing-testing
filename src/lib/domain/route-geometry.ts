/**
 * Geometry for drawing a recorded route on the interactive map (pure). A route is a list of unbroken lines of
 * [lng, lat] points, as stored (gps-track.ts routeForSave); a break between two lines is a pause or a stretch without
 * a usable signal and is never bridged with a solid line.
 */

export type LngLat = [number, number];
export type Bounds = [[number, number], [number, number]];

/** Lines with at least two points (a single point is not a line). */
export function drawableLines(coordinates: LngLat[][]): LngLat[][] {
  return coordinates.filter((l) => l.length >= 2);
}

/** [[west, south], [east, north]] around the route and the current position, or null when there is nothing to show. */
export function routeBounds(lines: LngLat[][], current?: { lat: number; lng: number } | null): Bounds | null {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  const add = (lng: number, lat: number) => {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
    w = Math.min(w, lng);
    e = Math.max(e, lng);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  };
  for (const line of lines) for (const p of line) add(p[0], p[1]);
  if (current) add(current.lng, current.lat);
  if (!Number.isFinite(w)) return null;
  // A single point (or a dead-straight line) still needs an area to fit: about 60 m each way.
  const minSpan = 0.0006;
  if (e - w < minSpan) {
    const c = (e + w) / 2;
    w = c - minSpan / 2;
    e = c + minSpan / 2;
  }
  if (n - s < minSpan) {
    const c = (n + s) / 2;
    s = c - minSpan / 2;
    n = c + minSpan / 2;
  }
  return [
    [w, s],
    [e, n],
  ];
}

/** The joins between consecutive lines (end of one to the start of the next), drawn dashed: not recorded, not counted. */
export function breakSegments(lines: LngLat[][]): [LngLat, LngLat][] {
  const out: [LngLat, LngLat][] = [];
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1]!.at(-1);
    const b = lines[i]![0];
    if (a && b) out.push([a, b]);
  }
  return out;
}

const M_PER_DEG_LAT = 111_195;

/** A closed ring of [lng, lat] points `radiusM` metres around a position (the uncertainty of the live position). */
export function accuracyRing(center: { lat: number; lng: number }, radiusM: number, steps = 48): LngLat[] {
  const r = Math.max(0, radiusM);
  const k = Math.max(0.01, Math.cos((center.lat * Math.PI) / 180));
  const ring: LngLat[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    ring.push([center.lng + (r * Math.cos(a)) / (M_PER_DEG_LAT * k), center.lat + (r * Math.sin(a)) / M_PER_DEG_LAT]);
  }
  return ring;
}

export interface RouteCollections {
  route: { type: "FeatureCollection"; features: { type: "Feature"; properties: Record<string, never>; geometry: { type: "LineString"; coordinates: LngLat[] } }[] };
  breaks: { type: "FeatureCollection"; features: { type: "Feature"; properties: Record<string, never>; geometry: { type: "LineString"; coordinates: LngLat[] } }[] };
  accuracy: { type: "FeatureCollection"; features: { type: "Feature"; properties: Record<string, never>; geometry: { type: "Polygon"; coordinates: LngLat[][] } }[] };
}

/** The three GeoJSON collections the map draws: the recorded lines, the dashed joins, and the position's uncertainty. */
export function routeCollections(lines: LngLat[][], current?: { lat: number; lng: number; accuracy: number } | null): RouteCollections {
  const line = (coordinates: LngLat[]) => ({ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates } });
  return {
    route: { type: "FeatureCollection", features: lines.map(line) },
    breaks: { type: "FeatureCollection", features: breakSegments(lines).map(([a, b]) => line([a, b])) },
    accuracy: {
      type: "FeatureCollection",
      features: current ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [accuracyRing(current, current.accuracy)] } }] : [],
    },
  };
}

/** Does a fetched document look like a MapLibre style (version 8 with sources and layers)? Anything else is not applied. */
export function looksLikeMapStyle(json: unknown): json is { version: 8; sources: Record<string, unknown>; layers: unknown[] } {
  const s = json as { version?: unknown; sources?: unknown; layers?: unknown } | null;
  return Boolean(s && s.version === 8 && s.sources && typeof s.sources === "object" && !Array.isArray(s.sources) && Array.isArray(s.layers) && s.layers.length > 0);
}
