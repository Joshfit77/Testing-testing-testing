// @vitest-environment node
/**
 * The physical-device checklist must stay complete: every numbered test in the iPhone device-testing page has rows in
 * the beginner checklist and the results file, and every row says how to run it, what should happen and which phone
 * and iOS version it needs. Results are recorded by a person on a real phone, so a result is accepted only with the
 * tester, date, build, phone model and iOS version, and the pages keep saying "not started" until one exists.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

/** Minimal RFC 4180 reader: quoted fields may hold commas, doubled quotes and line breaks. */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows.filter((r) => r.some((cell) => cell !== ""));
  return body.map((cells) => Object.fromEntries(header!.map((name, i) => [name, cells[i] ?? ""])));
}

const checklist = parseCsv(read("docs/device-testing/beginner-checklist.csv"));
const results = parseCsv(read("docs/device-testing/device-test-results.csv"));
const beginnerMd = read("docs/device-testing/BEGINNER_CHECKLIST.md");
const iphonePage = read("docs/production-consolidation/IPHONE_DEVICE_TESTING.md");
const ids = new Set(checklist.map((r) => r.id));

describe("the device checklist", () => {
  it("lists the same tests, in the same order, in the checklist and the results file", () => {
    expect(checklist.length).toBeGreaterThan(150);
    expect(results.map((r) => r.id)).toEqual(checklist.map((r) => r.id));
    expect(results.map((r) => r.title)).toEqual(checklist.map((r) => r.title));
    expect(ids.size).toBe(checklist.length);
  });

  it("gives every row its steps, expected result and the phone and iOS version it needs", () => {
    const incomplete = checklist
      .filter((r) => !r.steps?.trim() || !r.expected?.trim() || !r.device_and_os?.trim() || !r.fail_signs?.trim())
      .map((r) => r.id);
    expect(incomplete).toEqual([]);
    for (const r of checklist) {
      if (r.platform === "iOS") expect(r.device_and_os, r.id).toMatch(/iPhone|Simulator|Mac/);
      if (r.platform === "Android") expect(r.device_and_os, r.id).toMatch(/Android/);
    }
  });

  it("asks for the phone model and iOS version with each result", () => {
    expect(Object.keys(results[0]!)).toEqual(expect.arrayContaining(["device_model", "os_version", "result", "build"]));
  });

  it("records a result only with who ran it, when, on which build and on which phone and iOS version", () => {
    const required = ["tester", "date", "build", "device_model", "os_version"];
    const outcome = (r: Record<string, string>) => (r.result ?? "").trim().toLowerCase();
    for (const r of results) expect(["", "not run", "pass", "fail", "blocked"], r.id).toContain(outcome(r));
    const bare = results
      .filter((r) => ["pass", "fail", "blocked"].includes(outcome(r)))
      .flatMap((r) => required.filter((c) => !r[c]?.trim()).map((c) => `${r.id}: ${c} missing`));
    expect(bare).toEqual([]);
  });

  it("does not describe the device pass as started while no result is recorded", () => {
    // The beginner checklist is a blank template; results go only in the results file.
    const claimed = checklist.flatMap((r) => ["result", "actual_result", "tester", "date", "build"].filter((c) => r[c]?.trim()).map((c) => `${r.id}:${c}`));
    expect(claimed).toEqual([]);
    if (results.every((r) => !["pass", "fail", "blocked"].includes((r.result ?? "").trim().toLowerCase()))) {
      expect(iphonePage).toContain("**Status: not started.**");
      expect(beginnerMd).toContain(`none of the ${ids.size} tests has been run on a real phone yet`);
    }
  });

  it("has a written block for every row in the beginner edition", () => {
    const blocks = [...beginnerMd.matchAll(/^### (DT-[A-Z0-9]+-\d+)$/gm)].map((m) => m[1]);
    expect(new Set(blocks)).toEqual(ids);
    expect(blocks.length).toBe(ids.size);
    expect(beginnerMd.match(/^- Device and iOS: /gm)?.length).toBe(ids.size);
    expect(beginnerMd).toContain(`All ${ids.size} physical-device tests`);
  });

  it("covers the iPhone checks a release needs", () => {
    const titles = checklist.map((r) => `${r.id} ${r.title} ${r.steps}`.toLowerCase());
    const topics: Record<string, RegExp> = {
      "wake-up alarm": /alarm/,
      reminders: /reminder/,
      "lock screen": /lock screen|locked/,
      keyboard: /keyboard/,
      "safe areas": /safe area|dynamic island|notch/,
      "backup exclusion": /backup/,
      "IPv6-only network": /ipv6|nat64/,
      "email link": /email link|confirmation email|reset link/,
      "cold start and speed": /cold start/,
      "Low Power Mode": /low power mode/,
      purchase: /purchase/,
      restore: /restore/,
      "monthly to yearly": /monthly to yearly/,
      "yearly to monthly": /yearly.*monthly/,
      expiry: /expire/,
      "second account": /different narrow gate account|account b/,
      "Ask to Buy": /ask to buy/,
      "interrupted purchase": /interrupted purchase/,
      "local StoreKit file": /storekit/,
    };
    const missing = Object.entries(topics)
      .filter(([, pattern]) => !titles.some((t) => pattern.test(t)))
      .map(([name]) => name);
    expect(missing).toEqual([]);
  });

  it("maps every numbered iPhone test to rows that exist", () => {
    const numbered = [...iphonePage.matchAll(/^\| (\d+[a-z]?) \|/gm)].map((m) => m[1]!);
    expect(numbered.length).toBeGreaterThan(40);
    const section = iphonePage.slice(iphonePage.indexOf("## Where to record each test"));
    expect(section.length).toBeGreaterThan(100);
    const mapped = new Map(
      [...section.matchAll(/^- Test (\d+[a-z]?): (.+)\.$/gm)].map((m) => [m[1]!, m[2]!.split(", ")] as const),
    );
    expect([...mapped.keys()].sort()).toEqual([...numbered].sort());
    const unknown = [...mapped.values()].flat().filter((id) => !ids.has(id));
    expect(unknown).toEqual([]);
  });
});
