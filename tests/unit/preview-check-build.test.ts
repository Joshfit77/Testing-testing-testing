// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The check the private preview runs on every finished build (scripts/preview/check-build.mjs), run for real against
 * small stand-in build folders.
 *
 * Found on 2 December 2026: the codespace-container check built the app without an error, yet /nutrition/diets
 * answered every request with `Could not find the module ".../diet-picker.tsx#DietPicker" in the React Client
 * Manifest`. The build tool had left the screen's picker out of the list it writes for that screen; the same code
 * built again was sound. The preview now checks each build and makes a faulty one again.
 */
const SCRIPT = path.resolve("scripts/preview/check-build.mjs");
const ROOT = "/workspaces/app";

/** A browser component as a server bundle registers it (the shapes below are copied from a real build). */
const named = (file: string, name: string) =>
  `(0,d.registerClientReference)(function(){throw Error("Attempted to call ${name}() from the server but ${name} is on the client. It's not possible to invoke a client function from the server, it can only be rendered as a Component or passed to props of a Client Component.")},"${file}","${name}")`;
const byDefault = (file: string) =>
  `(0,e.registerClientReference)(function(){throw Error("Attempted to call the default export of \\"${file}\\" from the server, but it's on the client. It's not possible to invoke a client function from the server, it can only be rendered as a Component or passed to props of a Client Component.")},"${file}","default")`;

type Screen = { registers: string[]; lists: string[] | null };

function build(screens: Record<string, Screen>, extraPaths: Record<string, string> = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), "check-build-"));
  const paths: Record<string, string> = { ...extraPaths };
  for (const [page, screen] of Object.entries(screens)) {
    const file = `app${page}.js`;
    paths[page] = file;
    const bundle = path.join(dir, "server", file);
    mkdirSync(path.dirname(bundle), { recursive: true });
    writeFileSync(bundle, `(()=>{var a={};a.id=1,a.modules={12345:(a,b,c)=>{"use strict";c.d(b,{x:()=>f});var d=c(1);let f=${screen.registers.join(",g=")}},999:a=>{a.exports=require("path")}};})();`);
    if (screen.lists) {
      const manifest = {
        moduleLoading: { prefix: "/_next/" },
        ssrModuleMapping: {},
        edgeSSRModuleMapping: {},
        clientModules: Object.fromEntries(screen.lists.map((f, i) => [f, { id: 100 + i, name: "*", chunks: [], async: false }])),
        entryCSSFiles: {},
        rscModuleMapping: {},
        edgeRscModuleMapping: {},
      };
      writeFileSync(
        bundle.replace(/\.js$/, "_client-reference-manifest.js"),
        `globalThis.__RSC_MANIFEST=(globalThis.__RSC_MANIFEST||{});globalThis.__RSC_MANIFEST[${JSON.stringify(page)}]=${JSON.stringify(manifest)}`,
      );
    }
  }
  writeFileSync(path.join(dir, "server", "app-paths-manifest.json"), JSON.stringify(paths));
  return dir;
}

const run = (...args: string[]) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};

const picker = `${ROOT}/src/components/nutrition/diet-picker.tsx`;
const back = `${ROOT}/src/components/platform/back-link.tsx`;
const shell = `${ROOT}/src/components/shell/app-shell.tsx`;

describe("the preview's check of a finished build", () => {
  it("passes a sound build and says how much it read", () => {
    const dir = build({
      "/(app)/nutrition/diets/page": { registers: [named(picker, "DietPicker"), named(back, "BackLink")], lists: [picker, back, shell] },
      "/(app)/home/page": { registers: [byDefault(shell)], lists: [shell] },
    });
    const r = run(dir, "--strict");
    expect(r.out).toContain("build check: 2 screens read, 3 browser components named in their own bundles, every one in its screen's list");
    expect(r.code).toBe(0);
  });

  it("fails the build seen on 2 December 2026: a screen's picker is not in the screen's list", () => {
    const dir = build({
      "/(app)/nutrition/diets/page": { registers: [named(picker, "DietPicker"), named(back, "BackLink")], lists: [back, shell] },
      "/(app)/home/page": { registers: [byDefault(shell)], lists: [shell] },
    });
    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.out).toContain("1 browser component is missing from a screen's list");
    expect(r.out).toContain(`/(app)/nutrition/diets/page: ${picker}`);
    expect(r.out).not.toContain("/(app)/home/page:");
  });

  it("reads a component that is the file's default export (its message quotes the file)", () => {
    const dir = build({ "/(app)/home/page": { registers: [byDefault(shell)], lists: [] } });
    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`/(app)/home/page: ${shell}`);
  });

  it("is not confused by a component in a list that the screen's own bundle does not register (it lives in a shared chunk)", () => {
    const dir = build({ "/(app)/home/page": { registers: [named(back, "BackLink")], lists: [back, shell, picker] } });
    expect(run(dir).code).toBe(0);
  });

  it("skips what it cannot read instead of failing the build: a screen without a list, and anything that is not a screen", () => {
    const dir = build(
      {
        "/(app)/home/page": { registers: [named(back, "BackLink")], lists: [back] },
        "/(app)/faith/page": { registers: [named(picker, "DietPicker")], lists: null },
      },
      { "/api/health/route": "app/api/health/route.js" },
    );
    const r = run(dir);
    expect(r.code).toBe(0);
    expect(r.out).toContain("1 screens read");
    expect(r.out).toContain("(1 screens could not be read and were skipped)");
  });

  it("says so when there is nothing to check, and only then fails when asked to be strict", () => {
    const empty = mkdtempSync(path.join(tmpdir(), "check-build-empty-"));
    expect(run(empty)).toMatchObject({ code: 0, out: expect.stringContaining("nothing could be checked") });
    expect(run(empty, "--strict").code).toBe(2);
    // A build whose bundles no longer look the way the check expects: also "nothing could be checked".
    const changed = build({ "/(app)/home/page": { registers: [`(0,d.somethingNew)("${shell}")`], lists: [shell] } });
    expect(run(changed).code).toBe(0);
    expect(run(changed, "--strict").code).toBe(2);
  });
});
