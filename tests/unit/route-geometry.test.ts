import { describe, expect, it } from "vitest";
import { accuracyRing, breakSegments, drawableLines, looksLikeMapStyle, routeBounds, routeCollections, type LngLat } from "@/lib/domain/route-geometry";
import { haversine } from "@/lib/domain/gps-track";

const a: LngLat[] = [[-75, 40], [-75, 40.01]];
const b: LngLat[] = [[-74.99, 40.02], [-74.98, 40.02], [-74.98, 40.03]];

describe("route geometry for the interactive map", () => {
  it("keeps only lines with two points or more", () => {
    expect(drawableLines([a, [[-75, 40]], [], b])).toEqual([a, b]);
  });

  it("fits the whole route and the current position", () => {
    expect(routeBounds([a, b])).toEqual([[-75, 40], [-74.98, 40.03]]);
    expect(routeBounds([a], { lng: -75.02, lat: 39.99 })).toEqual([[-75.02, 39.99], [-75, 40.01]]);
    expect(routeBounds([])).toBeNull();
    expect(routeBounds([[[Number.NaN, 40]]])).toBeNull();
  });

  it("a single position still has an area to show (about 60 m across), centred on it", () => {
    const [[w, s], [e, n]] = routeBounds([], { lng: -75, lat: 40 })!;
    expect((w + e) / 2).toBeCloseTo(-75, 9);
    expect((s + n) / 2).toBeCloseTo(40, 9);
    expect(e - w).toBeCloseTo(0.0006, 9);
    expect(n - s).toBeCloseTo(0.0006, 9);
    // A dead-straight line north keeps its length and gets a width.
    const straight = routeBounds([a])!;
    expect(straight[1][1] - straight[0][1]).toBeCloseTo(0.01, 9);
    expect(straight[1][0] - straight[0][0]).toBeCloseTo(0.0006, 9);
  });

  it("joins consecutive lines end to start, for the dashed break", () => {
    expect(breakSegments([a, b])).toEqual([[[-75, 40.01], [-74.99, 40.02]]]);
    expect(breakSegments([a])).toEqual([]);
    expect(breakSegments([])).toEqual([]);
  });

  it("draws the position's uncertainty as a closed ring of the right radius", () => {
    const ring = accuracyRing({ lat: 40, lng: -75 }, 12, 24);
    expect(ring).toHaveLength(25);
    expect(ring[0]).toEqual(ring.at(-1));
    for (const [lng, lat] of ring) {
      const d = haversine({ lat: 40, lng: -75 }, { lat, lng });
      expect(d).toBeGreaterThan(11.8);
      expect(d).toBeLessThan(12.2);
    }
    // Never a negative radius.
    expect(accuracyRing({ lat: 40, lng: -75 }, -5, 4).every(([lng, lat]) => lng === -75 && lat === 40)).toBe(true);
  });

  it("builds the three collections the map draws", () => {
    const c = routeCollections([a, b], { lat: 40.03, lng: -74.98, accuracy: 6 });
    expect(c.route.features.map((f) => f.geometry.coordinates)).toEqual([a, b]);
    expect(c.breaks.features).toHaveLength(1);
    expect(c.accuracy.features).toHaveLength(1);
    expect(c.accuracy.features[0]!.geometry.type).toBe("Polygon");
    // No position (a finished run): no uncertainty ring.
    expect(routeCollections([a]).accuracy.features).toEqual([]);
    expect(routeCollections([]).route.features).toEqual([]);
  });

  it("only applies a fetched document that is a version-8 style with sources and layers", () => {
    expect(looksLikeMapStyle({ version: 8, sources: {}, layers: [{ id: "bg", type: "background" }] })).toBe(true);
    for (const bad of [null, undefined, "<html>", [], {}, { version: 7, sources: {}, layers: [{}] }, { version: 8, sources: [], layers: [{}] }, { version: 8, sources: {}, layers: [] }, { version: 8, layers: [{}] }, { error: "not found" }]) {
      expect(looksLikeMapStyle(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});
