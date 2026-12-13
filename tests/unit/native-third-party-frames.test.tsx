import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import { afterAll, describe, expect, it, vi } from "vitest";
import { EmbeddedVideo } from "@/components/train/embedded-video";
import { videoEmbedUrl, videoWatchUrl } from "@/lib/media";

/**
 * Inside the iPhone and Android apps, a page from another site drawn in a frame (a YouTube or Vimeo player) shares the
 * web view with the app, and the app shell's native features are reachable from every frame in it. So the apps never
 * draw another site's player: they show a "Watch on YouTube / Vimeo" link that opens the phone's own browser. A web
 * browser keeps the embedded player. Every frame in the app goes through EmbeddedVideo, which makes that choice.
 */
const root = join(import.meta.dirname, "../..");
const YT = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0";
const VIMEO = "https://player.vimeo.com/video/123456789";
const sources = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "src"], { cwd: root, encoding: "utf8" })
  .split("\n")
  .filter((f) => /\.(tsx|ts|jsx|js)$/.test(f));

describe("watch links for embedded videos", () => {
  it("turns the app's own embed addresses back into the provider's watch page", () => {
    expect(videoWatchUrl(YT)).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(videoWatchUrl(VIMEO)).toBe("https://vimeo.com/123456789");
    // Whatever page link an admin entered, the watch link is the one for the normalised embed.
    expect(videoWatchUrl(videoEmbedUrl("https://youtu.be/dQw4w9WgXcQ?t=10"))).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  });

  it("gives nothing for any other address", () => {
    for (const bad of [null, "", "not a url", "https://example.com/embed/dQw4w9WgXcQ", "http://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", "https://player.vimeo.com.evil.example/video/123456789", "https://www.youtube-nocookie.com/embed/<script>"]) {
      expect(videoWatchUrl(bad)).toBeNull();
    }
  });
});

describe("EmbeddedVideo", () => {
  it("draws the provider's player in a web browser", () => {
    const { container } = render(<EmbeddedVideo embedUrl={YT} label="Back squat demonstration" native={false} />);
    const frame = container.querySelector("iframe");
    expect(frame?.getAttribute("src")).toBe(YT);
    expect(frame?.getAttribute("title")).toBe("Back squat demonstration");
  });

  it("in the phone app draws no frame at all, only a link that opens the phone's browser", () => {
    for (const [embed, watch, provider] of [
      [YT, "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "YouTube"],
      [VIMEO, "https://vimeo.com/123456789", "Vimeo"],
    ] as const) {
      const { container, unmount } = render(<EmbeddedVideo embedUrl={embed} label="Back squat demonstration" native />);
      expect(container.querySelector("iframe")).toBeNull();
      const link = screen.getByRole("link", { name: new RegExp(`Watch on ${provider}`) });
      expect(link.getAttribute("href")).toBe(watch);
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
      unmount();
    }
  });

  it("in the phone app shows no link for an address it can't map (and still no frame)", () => {
    const { container } = render(<EmbeddedVideo embedUrl="https://example.com/x" label="x" native />);
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
  });
});

describe("no other site's frame inside the phone app", () => {
  it("every <iframe> in the app is the one inside EmbeddedVideo", () => {
    const withFrames = sources.filter((f) => /<iframe\b/.test(readFileSync(join(root, f), "utf8")));
    expect(withFrames).toEqual(["src/components/train/embedded-video.tsx"]);
  });

  it("the exercise page tells EmbeddedVideo whether it is drawing inside the phone app (from the request)", () => {
    const page = readFileSync(join(root, "src/app/(app)/train/exercises/[slug]/page.tsx"), "utf8");
    expect(page).toMatch(/getNativePlatform\(\)/);
    expect(page).toMatch(/<EmbeddedVideo[^>]*native=\{native\}/);
  });
});

describe("Capacitor's own web plugins stay off in the app shell", () => {
  vi.stubEnv("CAP_MODE", "standalone"); // load the config without writing anything
  afterAll(() => vi.unstubAllEnvs());

  it("native HTTP and native cookies are switched off explicitly (nothing in the app uses them)", async () => {
    const { default: config } = await import("../../capacitor.config");
    expect(config.plugins?.CapacitorHttp).toEqual({ enabled: false });
    expect(config.plugins?.CapacitorCookies).toEqual({ enabled: false });
    const uses = sources.filter((f) => /CapacitorHttp|CapacitorCookies/.test(readFileSync(join(root, f), "utf8")));
    expect(uses).toEqual([]);
  });

  it("web inspection is never switched on in the config (release builds keep the platform default: off)", async () => {
    const { default: config } = await import("../../capacitor.config");
    const c = config as { webContentsDebuggingEnabled?: boolean; ios?: { webContentsDebuggingEnabled?: boolean }; android?: { webContentsDebuggingEnabled?: boolean } };
    expect(c.webContentsDebuggingEnabled).not.toBe(true);
    expect(c.ios?.webContentsDebuggingEnabled).not.toBe(true);
    expect(c.android?.webContentsDebuggingEnabled).not.toBe(true);
  });
});
