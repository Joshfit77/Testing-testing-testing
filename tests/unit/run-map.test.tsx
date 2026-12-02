import "@testing-library/jest-dom/vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunMapGlProps } from "@/components/run/run-map-gl";

/**
 * The run map's wrapper (finding R1): the plain drawing first and whenever the interactive map can't be used, the
 * interactive map only once it reports it has drawn the route. The map library itself is replaced by a stand-in here
 * (the unit-test DOM has no WebGL); what it draws is checked in a real browser, not in this file.
 */
const gl = { props: null as RunMapGlProps | null, loads: 0 };

/** The stand-in for the map library's module; `fail` makes loading it fail, as a chunk that can't be fetched does. */
function standInModule(fail = false) {
  vi.doMock("@/components/run/run-map-gl", () => {
    gl.loads += 1;
    if (fail) throw new Error("chunk failed to load");
    return {
      RunMapGl: (props: RunMapGlProps) => {
        gl.props = props;
        return <div data-testid="stand-in-gl" data-visible={String(props.visible)} />;
      },
    };
  });
}

const north = (fromM: number, toM: number): [number, number][] => [
  [-75, 40 + fromM / 111_195],
  [-75, 40 + toM / 111_195],
];
const route = [north(0, 1200), north(1900, 3000)];

/** Make the test DOM look like a browser that can draw with WebGL. */
function withWebGl() {
  vi.stubGlobal("WebGLRenderingContext", function WebGLRenderingContext() {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ({})) as unknown as HTMLCanvasElement["getContext"]);
}

beforeEach(() => {
  gl.props = null;
  gl.loads = 0;
  vi.resetModules();
  standInModule();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("without WebGL (and on the server)", () => {
  it("shows the plain drawing of the route, named for a screen reader, and never fetches the map library", async () => {
    const { RunMap } = await import("@/components/run/run-map");
    render(<RunMap coordinates={route} unit="km" label="Route of this run" />);
    const map = screen.getByTestId("route-map");
    expect(map).toHaveAttribute("data-map", "drawing");
    expect(map).toHaveAttribute("aria-label", "Route of this run, 2 km markers");
    expect(screen.getByTestId("route-drawing")).toBeInTheDocument();
    expect(screen.getAllByTestId("route-marker")).toHaveLength(2);
    expect(screen.getAllByTestId("route-break")).toHaveLength(1);
    await act(async () => undefined);
    expect(gl.loads).toBe(0);
    expect(screen.queryByTestId("stand-in-gl")).toBeNull();
  });

  it("the server sends the drawing, so the route is on screen before any script runs", async () => {
    const { RunMap } = await import("@/components/run/run-map");
    const html = renderToString(<RunMap coordinates={route} unit="mi" label="Route of this walk" />);
    expect(html).toContain('data-testid="route-map"');
    expect(html).toContain('data-map="drawing"');
    expect(html).toContain("<svg");
    expect(html).toMatch(/<title[^>]*>Route of this walk, 1 mi marker<\/title>/);
  });

  it("with nothing recorded there is no map; during a recording its place is kept with a line saying why", async () => {
    const { RunMap } = await import("@/components/run/run-map");
    const { container, rerender } = render(<RunMap coordinates={[]} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<RunMap coordinates={[]} live />);
    expect(screen.getByTestId("route-map-waiting")).toHaveTextContent("Your position and route appear here once there is a GPS fix.");
    expect(screen.queryByTestId("route-map")).toBeNull();
    // A position but no line yet (the first seconds): the position is drawn.
    rerender(<RunMap coordinates={[]} live current={{ lat: 40, lng: -75, accuracy: 6 }} />);
    expect(screen.getByTestId("route-map")).toHaveAttribute("aria-label", "Your position; the route appears as you move");
    expect(screen.getByTestId("route-current")).toBeInTheDocument();
  });
});

describe("with WebGL", () => {
  it("keeps the drawing until the interactive map says it has drawn the route, then hands over", async () => {
    withWebGl();
    const { RunMap } = await import("@/components/run/run-map");
    render(<RunMap coordinates={route} unit="km" current={{ lat: 40.027, lng: -75, accuracy: 6 }} live />);
    await waitFor(() => expect(screen.getByTestId("stand-in-gl")).toBeInTheDocument());
    // Loaded but not ready: the drawing is still what the member sees, and the interactive map is told it is hidden.
    expect(screen.getByTestId("route-map")).toHaveAttribute("data-map", "drawing");
    expect(screen.getByTestId("route-drawing")).toBeInTheDocument();
    expect(gl.props).toMatchObject({ visible: false, live: true, unit: "km", styleUrl: null, raster: null });
    expect(gl.props!.lines).toHaveLength(2);
    act(() => gl.props!.onReady());
    expect(screen.getByTestId("route-map")).toHaveAttribute("data-map", "interactive");
    expect(screen.queryByTestId("route-drawing")).toBeNull();
    expect(gl.props!.visible).toBe(true);
    // The position is never on screen twice: the drawing's marker went with the drawing.
    expect(screen.queryByTestId("route-current")).toBeNull();
  });

  it("goes back to the drawing if the interactive map fails, before or after it was ready", async () => {
    withWebGl();
    const { RunMap } = await import("@/components/run/run-map");
    render(<RunMap coordinates={route} />);
    await waitFor(() => expect(gl.props).not.toBeNull());
    act(() => gl.props!.onReady());
    expect(screen.queryByTestId("route-drawing")).toBeNull();
    act(() => gl.props!.onFail());
    expect(screen.getByTestId("route-map")).toHaveAttribute("data-map", "drawing");
    expect(screen.getByTestId("route-drawing")).toBeInTheDocument();
    expect(screen.queryByTestId("stand-in-gl")).toBeNull();
  });

  it("a map library that can't be loaded leaves the drawing, with no error on screen", async () => {
    withWebGl();
    standInModule(true);
    const { RunMap } = await import("@/components/run/run-map");
    render(<RunMap coordinates={route} label="Route of this run" />);
    await waitFor(() => expect(gl.loads).toBeGreaterThan(0));
    await act(async () => undefined);
    expect(screen.getByTestId("route-map")).toHaveAttribute("data-map", "drawing");
    expect(screen.getByTestId("route-drawing")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("route-map").textContent).not.toMatch(/error|couldn't|failed/i);
  });

  it("asks for a street-map background only when one is configured, and says so if it couldn't load", async () => {
    withWebGl();
    vi.stubEnv("NEXT_PUBLIC_MAP_STYLE_URL", "https://tiles.openfreemap.org/styles/dark");
    const { RunMap } = await import("@/components/run/run-map");
    render(<RunMap coordinates={route} />);
    await waitFor(() => expect(gl.props).not.toBeNull());
    expect(gl.props!.styleUrl).toBe("https://tiles.openfreemap.org/styles/dark");
    act(() => gl.props!.onReady());
    expect(screen.queryByTestId("route-basemap-note")).toBeNull();
    act(() => gl.props!.onBasemap("failed"));
    expect(screen.getByTestId("route-basemap-note")).toHaveTextContent("The street map couldn't load, so your route is shown on a plain background.");
    expect(screen.getByTestId("route-map")).toHaveAttribute("data-basemap", "failed");
    act(() => gl.props!.onBasemap("shown"));
    expect(screen.queryByTestId("route-basemap-note")).toBeNull();
  });

  it("an unusable style URL (not https) is treated as no background at all", async () => {
    withWebGl();
    vi.stubEnv("NEXT_PUBLIC_MAP_STYLE_URL", "http://tiles.example.com/style.json");
    const { RunMap } = await import("@/components/run/run-map");
    render(<RunMap coordinates={route} />);
    await waitFor(() => expect(gl.props).not.toBeNull());
    expect(gl.props!.styleUrl).toBeNull();
  });
});
