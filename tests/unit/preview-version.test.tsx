// @vitest-environment jsdom
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";
import { afterEach, describe, expect, it } from "vitest";
import { PreviewVersion } from "@/components/demo/preview-version";
import { DEVELOPMENT_PHASE, formatBuiltAt, previewBuildInfo, readBuildInfo } from "@/lib/demo/build-info";
import { previewBuildStamp } from "@/lib/demo/build-stamp";
import config from "../../next.config";

/*
 * The preview's version indicator (Phase 2, section 13): development phase, Git branch, exact commit and build time
 * of the build that is running. It belongs to the private preview only and must never show in production.
 */

afterEach(cleanup);

const ROOT = process.cwd();
const HEAD = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const GOOD = { commit: COMMIT, branch: "claude/narrow-gate-biblical-ai", builtAt: "2026-12-02T15:20:31.000Z", modified: "false" };

describe("the stamp is made by the build, and only for a demo build", () => {
  it("a build that is not a demo build gets no stamp at all", () => {
    expect(previewBuildStamp({})).toEqual({});
    expect(previewBuildStamp({ DEMO_MODE: "false" })).toEqual({});
    expect(previewBuildStamp({ NODE_ENV: "production" })).toEqual({});
  });

  it("a demo build is stamped with this checkout's own commit, its branch and the time", () => {
    const now = new Date("2026-12-02T15:20:31.000Z");
    const stamp = previewBuildStamp({ DEMO_MODE: "true" }, now);
    expect(stamp.PREVIEW_BUILD_COMMIT).toBe(HEAD);
    expect(stamp.PREVIEW_BUILD_COMMIT).toMatch(/^[0-9a-f]{40}$/);
    expect(stamp.PREVIEW_BUILD_BRANCH).toBeTruthy();
    expect(stamp.PREVIEW_BUILD_TIME).toBe("2026-12-02T15:20:31.000Z");
    expect(["true", "false"]).toContain(stamp.PREVIEW_BUILD_MODIFIED);
    // Nothing here is sent to the browser by name: none of the keys is a public one.
    for (const key of Object.keys(stamp)) expect(key).not.toMatch(/^NEXT_PUBLIC_/);
  });

  it("without Git and without a commit from the host there is no stamp, rather than a made-up one", () => {
    expect(previewBuildStamp({ DEMO_MODE: "true" }, new Date(), "/")).toEqual({});
    const hosted = previewBuildStamp({ DEMO_MODE: "true", VERCEL_GIT_COMMIT_SHA: COMMIT, VERCEL_GIT_COMMIT_REF: "preview-branch" }, new Date(), "/");
    expect(hosted).toMatchObject({ PREVIEW_BUILD_COMMIT: COMMIT, PREVIEW_BUILD_BRANCH: "preview-branch" });
  });

  it("the Next configuration stamps while building, and never when the built app is started", () => {
    const before = process.env.DEMO_MODE;
    try {
      process.env.DEMO_MODE = "true";
      expect(config(PHASE_PRODUCTION_BUILD).env).toMatchObject({ PREVIEW_BUILD_COMMIT: HEAD });
      expect(config(PHASE_DEVELOPMENT_SERVER).env).toMatchObject({ PREVIEW_BUILD_COMMIT: HEAD });
      // Starting the built app gives no values, so the only stamp there can be is the one compiled into the build.
      expect(config(PHASE_PRODUCTION_SERVER).env).toEqual({});
      delete process.env.DEMO_MODE;
      expect(config(PHASE_PRODUCTION_BUILD).env).toEqual({});
      expect(config(PHASE_PRODUCTION_SERVER).env).toEqual({});
    } finally {
      if (before === undefined) delete process.env.DEMO_MODE;
      else process.env.DEMO_MODE = before;
    }
  });
});

describe("reading the stamp", () => {
  it("gives phase, branch, the full commit and the build time", () => {
    const info = readBuildInfo(GOOD)!;
    expect(info.phase).toBe(`Phase ${DEVELOPMENT_PHASE.number}: ${DEVELOPMENT_PHASE.name}`);
    expect(info.phase).toMatch(/^Phase 2: /);
    expect(info).toMatchObject({ branch: "claude/narrow-gate-biblical-ai", commit: COMMIT, shortCommit: "01234567", builtAt: "2026-12-02T15:20:31.000Z", modified: false });
    expect(formatBuiltAt(info.builtAt)).toBe("2 Dec 2026, 15:20 UTC");
    expect(readBuildInfo({ ...GOOD, modified: "true" })!.modified).toBe(true);
  });

  it("an incomplete or malformed stamp is no stamp", () => {
    expect(readBuildInfo({})).toBeNull();
    expect(readBuildInfo({ ...GOOD, commit: "0123456" })).toBeNull();
    expect(readBuildInfo({ ...GOOD, commit: `${COMMIT}<script>` })).toBeNull();
    expect(readBuildInfo({ ...GOOD, branch: "" })).toBeNull();
    expect(readBuildInfo({ ...GOOD, builtAt: "yesterday" })).toBeNull();
  });

  it("is given to a demo server only: production gets nothing even if the values were somehow set", () => {
    // In a real build these four are compiled in as text; here they are set for the length of the test.
    const stamped = { PREVIEW_BUILD_COMMIT: COMMIT, PREVIEW_BUILD_BRANCH: "main", PREVIEW_BUILD_TIME: GOOD.builtAt, PREVIEW_BUILD_MODIFIED: "false" };
    const before = Object.fromEntries(Object.keys(stamped).map((k) => [k, process.env[k]]));
    try {
      Object.assign(process.env, stamped);
      expect(previewBuildInfo({ DEMO_MODE: "true" })).toMatchObject({ commit: COMMIT, branch: "main" });
      expect(previewBuildInfo({})).toBeNull();
      expect(previewBuildInfo({ DEMO_MODE: "true", VERCEL_ENV: "production" })).toBeNull();
      expect(previewBuildInfo({ DEMO_MODE: "true", STRIPE_LIVE_APPROVED: "true" })).toBeNull();
    } finally {
      for (const [k, v] of Object.entries(before)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
    // A demo server whose build carries no stamp shows nothing, rather than guessing.
    expect(previewBuildInfo({ DEMO_MODE: "true" })).toBeNull();
  });
});

describe("the indicator", () => {
  it("shows nothing when there is no stamp", () => {
    const { container } = render(<PreviewVersion info={null} />);
    expect(container.innerHTML).toBe("");
    const compact = render(<PreviewVersion compact info={null} />);
    expect(compact.container.innerHTML).toBe("");
  });

  it("shows the four facts in full on the test guide", () => {
    render(<PreviewVersion info={readBuildInfo(GOOD)} />);
    const box = screen.getByTestId("preview-version");
    expect(box.getAttribute("data-commit")).toBe(COMMIT);
    expect(screen.getByTestId("preview-version-phase").textContent).toBe("Phase 2: Christian identity, onboarding and Faith icons");
    expect(screen.getByTestId("preview-version-branch").textContent).toBe("claude/narrow-gate-biblical-ai");
    expect(screen.getByTestId("preview-version-commit").textContent).toBe(COMMIT);
    expect(screen.getByTestId("preview-version-built").textContent).toBe("2 Dec 2026, 15:20 UTC");
    expect(screen.getByTestId("preview-version-built").querySelector("time")!.getAttribute("datetime")).toBe("2026-12-02T15:20:31.000Z");
  });

  it("is a small chip elsewhere, which opens to the same four facts", () => {
    render(<PreviewVersion compact info={readBuildInfo({ ...GOOD, modified: "true" })} />);
    const chip = screen.getByTestId("preview-version");
    expect(chip.tagName).toBe("DETAILS");
    // What is spoken contains what is shown (WCAG 2.5.3): the visible text, with two hidden words in front of it.
    expect(chip.querySelector("summary")!.textContent).toBe("Preview version: Phase 2 · 01234567");
    expect(chip.querySelector("summary")!.hasAttribute("aria-label")).toBe(false);
    expect(chip.querySelector("summary .sr-only")!.textContent).toBe("Preview version: ");
    expect(screen.getByTestId("preview-version-commit").textContent).toBe(`${COMMIT} (with changes made in this copy)`);
  });
});

describe("it cannot reach production", () => {
  function files(dir: string, out: string[] = []): string[] {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) files(p, out);
      else if (/\.tsx?$/.test(e.name)) out.push(p);
    }
    return out;
  }
  const sources = files(path.join(ROOT, "src")).map((file) => ({ file: path.relative(ROOT, file), text: readFileSync(file, "utf8") }));

  it("every screen that shows it does so inside the demo check", () => {
    const users = sources.filter((s) => /<PreviewVersion\b/.test(s.text) && !s.file.endsWith("preview-version.tsx"));
    expect(users.map((u) => u.file).sort()).toEqual(
      ["src/app/(app)/preview-guide/page.tsx", "src/app/(auth)/login/page.tsx", "src/app/(auth)/signup/page.tsx", "src/app/onboarding/page.tsx", "src/app/page.tsx", "src/components/demo/demo-bar.tsx"].sort(),
    );
    for (const u of users) {
      if (u.file.endsWith("demo-bar.tsx")) continue; // the bar itself is rendered only under isDemoMode() (below)
      if (u.file.endsWith("preview-guide/page.tsx")) {
        expect(u.text).toContain("if (!isDemoMode()) notFound();");
        continue;
      }
      for (const line of u.text.split("\n").filter((l) => l.includes("<PreviewVersion"))) expect(line, u.file).toContain("isDemoMode() &&");
    }
    const bar = sources.filter((s) => /<DemoBar\b/.test(s.text) && !s.file.endsWith("demo-bar.tsx"));
    expect(bar.length).toBeGreaterThan(0);
    for (const b of bar) for (const line of b.text.split("\n").filter((l) => l.includes("<DemoBar"))) expect(line, b.file).toContain("isDemoMode() &&");
  });

  it("the stamp is read in one place, on the server, and no client component touches it", () => {
    const readers = sources.filter((s) => /PREVIEW_BUILD_/.test(s.text)).map((s) => s.file);
    expect(readers.sort()).toEqual(["src/lib/demo/build-info.ts", "src/lib/demo/build-stamp.ts"]);
    const importers = sources.filter((s) => /demo\/build-(info|stamp)"/.test(s.text));
    for (const s of importers) expect(s.text.startsWith('"use client"'), s.file).toBe(false);
    expect(readFileSync(path.join(ROOT, "src/components/demo/preview-version.tsx"), "utf8").startsWith('"use client"')).toBe(false);
    // Only the build configuration makes a stamp.
    expect(sources.filter((s) => /previewBuildStamp\(/.test(s.text)).map((s) => s.file)).toEqual(["src/lib/demo/build-stamp.ts"]);
    expect(readFileSync(path.join(ROOT, "next.config.ts"), "utf8")).toContain("env: stamping ? previewBuildStamp() : {}");
  });
});
