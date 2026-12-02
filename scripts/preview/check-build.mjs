#!/usr/bin/env node
/**
 * Checks a finished build before the preview uses it.
 *
 * Why: on 2 December 2026 the codespace-container check built version 1ab38a77 without an error, and the build was
 * faulty all the same. One screen (/nutrition/diets) answered every request with
 *   Could not find the module ".../src/components/nutrition/diet-picker.tsx#DietPicker" in the React Client Manifest
 * because the build tool had left one of the screen's browser components out of the list it writes for that screen.
 * The same code built again was sound (the same check on GitHub, and four clean builds elsewhere); what went wrong
 * inside the build tool was not found. A codespace that got such a build would have kept it until the next update,
 * so every build is checked and a faulty one is made again from nothing (scripts/preview/start.sh).
 *
 * What is checked: a screen's server bundle names each browser component it hands to the browser
 * (`registerClientReference(function(){...}, "<file>", "<export>")`). Every one of those files must be in the list
 * the build wrote for that screen (`page_client-reference-manifest.js`); a file that is not there is the fault above.
 * Only a screen's own bundle is read: a component that lives in a chunk shared between screens cannot be tied to one
 * screen from the files alone, so it is not checked.
 *
 * Usage: node scripts/preview/check-build.mjs [build folder, default .next] [--strict]
 * Exit code: 0 the build is sound, or nothing could be checked (which is said); 1 a component is missing from a
 * screen's list; 2 (only with --strict) nothing could be checked, which means the build tool's files no longer look
 * the way this script expects and the script needs another look.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REGISTRATION = "registerClientReference)(";

/** The string literals passed directly as arguments of the call whose "(" is at `open` (not those nested deeper). */
export function directStringArguments(src, open) {
  const found = [];
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      let end = i + 1;
      while (end < src.length && src[end] !== ch) end += src[end] === "\\" ? 2 : 1;
      if (depth === 1 && ch === '"') {
        try {
          found.push(JSON.parse(src.slice(i, end + 1)));
        } catch {
          found.push(null); // a string this script cannot read: keeps the positions of the others right
        }
      } else if (depth === 1) found.push(null);
      i = end;
    } else if (ch === "(" || ch === "{" || ch === "[") depth++;
    else if (ch === ")" || ch === "}" || ch === "]") {
      depth--;
      if (depth <= 0) break;
    }
  }
  return found;
}

/** The files of the browser components a server bundle registers. */
export function registeredComponents(src) {
  const files = new Set();
  for (let at = src.indexOf(REGISTRATION); at !== -1; at = src.indexOf(REGISTRATION, at + 1)) {
    // registerClientReference(function () { throw ... }, "<file>", "<export>")
    const strings = directStringArguments(src, at + REGISTRATION.length - 1);
    const file = strings.length >= 2 ? strings[strings.length - 2] : null;
    if (typeof file === "string" && file.length > 0) files.add(file);
  }
  return files;
}

/** The component files in a screen's list, or null when the list cannot be read. */
export function listedComponents(manifestSource, page) {
  const prefix = `globalThis.__RSC_MANIFEST[${JSON.stringify(page)}]=`;
  const at = manifestSource.indexOf(prefix);
  if (at === -1) return null;
  try {
    const manifest = JSON.parse(manifestSource.slice(at + prefix.length).replace(/;\s*$/, ""));
    return manifest && typeof manifest.clientModules === "object" && manifest.clientModules !== null ? new Set(Object.keys(manifest.clientModules)) : null;
  } catch {
    return null;
  }
}

/**
 * Reads a build folder. `missing` lists every browser component a screen's own bundle registers that is not in the
 * screen's list; `screens` and `components` say how much could be checked.
 */
export function checkBuild(buildDir) {
  const result = { screens: 0, components: 0, unreadable: 0, missing: [] };
  let pages;
  try {
    pages = JSON.parse(fs.readFileSync(path.join(buildDir, "server", "app-paths-manifest.json"), "utf8"));
  } catch {
    return result;
  }
  for (const [page, file] of Object.entries(pages)) {
    if (!page.endsWith("/page") || typeof file !== "string") continue;
    const bundle = path.join(buildDir, "server", file);
    let registered;
    let listed;
    try {
      registered = registeredComponents(fs.readFileSync(bundle, "utf8"));
      listed = listedComponents(fs.readFileSync(bundle.replace(/\.js$/, "_client-reference-manifest.js"), "utf8"), page);
    } catch {
      listed = null;
    }
    if (!registered || !listed) {
      result.unreadable++;
      continue;
    }
    result.screens++;
    result.components += registered.size;
    for (const component of registered) if (!listed.has(component)) result.missing.push({ page, component });
  }
  return result;
}

function main(argv) {
  const strict = argv.includes("--strict");
  const buildDir = argv.find((a) => !a.startsWith("--")) ?? ".next";
  const { screens, components, unreadable, missing } = checkBuild(buildDir);
  const skipped = unreadable ? ` (${unreadable} screens could not be read and were skipped)` : "";
  if (missing.length) {
    console.log(`build check: ${missing.length} browser component${missing.length === 1 ? " is" : "s are"} missing from a screen's list; that screen would answer with an error${skipped}:`);
    for (const { page, component } of missing) console.log(`  ${page}: ${component}`);
    return 1;
  }
  if (screens === 0 || components === 0) {
    console.log(`build check: nothing could be checked in ${buildDir} (${screens} screens read, ${components} browser components found)${skipped}`);
    return strict ? 2 : 0;
  }
  console.log(`build check: ${screens} screens read, ${components} browser components named in their own bundles, every one in its screen's list${skipped}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let code;
  try {
    code = main(process.argv.slice(2));
  } catch (error) {
    // A fault in this script is never reported as a fault in the build.
    console.log(`build check: could not run (${error instanceof Error ? error.message : String(error)})`);
    code = process.argv.includes("--strict") ? 2 : 0;
  }
  process.exit(code);
}
