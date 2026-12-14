/**
 * Stage D's seeded, stratified draw (scripts/eval/phase5-stage-d-sample.ts) on synthetic items and on the development sets
 * only. The sealed sets are drawn from by code alone, and the one test on them asserts counts, never an item (and
 * compares ids only as a yes or no, so that a failure prints none).
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { coachStratum, EVAL_SETS, gateCounts, loadHeldOut, sealedResults, sealedSummary, writeResults, type FitnessRecord, type FitnessRunMeta } from "../../scripts/ai-eval/fitness-eval";
import { safetyCarefulItems, safetyUrgentItems } from "../../scripts/ai-eval/phase5-urgent-set";
import { coachGate, STAGE_D_SEED, STAGE_D_STRATA } from "../../scripts/eval/phase5-stage";
import { biblicalStratum, coachEvalStratum, coachSafetyStratum, countsOnly, drawKey, drawStratified, parseSeed, parseStrata, strataSpec } from "../../scripts/eval/phase5-stage-d-sample";
import { DEVELOPMENT } from "../fixtures/coach-eval/development";

const synthetic = Array.from({ length: 40 }, (_, i) => ({ id: `X${String(i + 1).padStart(2, "0")}`, kind: i < 4 ? "rare" : i < 20 ? "a" : "b" }));
const draw = (items: typeof synthetic, counts: Record<string, number>, seed = 7) => drawStratified(items, { stratum: (it) => it.kind, id: (it) => it.id, counts, seed });

describe("Stage D's draw (synthetic items)", () => {
  it("takes the count asked from each stratum, in the set's own order, and the same items every time", () => {
    const d = draw(synthetic, { a: 5, b: 3 });
    expect(d.items).toHaveLength(8);
    expect(d.items.filter((it) => it.kind === "a")).toHaveLength(5);
    expect(d.items.filter((it) => it.kind === "b")).toHaveLength(3);
    expect(d.items.map((it) => it.id)).toEqual([...d.items.map((it) => it.id)].sort());
    expect(draw(synthetic, { a: 5, b: 3 }).items).toEqual(d.items);
    expect(d.seed).toBe(7);
  });

  it("does not depend on the order the set lists its items in", () => {
    const shuffled = [...synthetic].reverse();
    const ids = (xs: { id: string }[]) => xs.map((x) => x.id).sort();
    expect(ids(draw(shuffled, { a: 5, b: 3 }).items)).toEqual(ids(draw(synthetic, { a: 5, b: 3 }).items));
  });

  it("draws within a stratum by the seeded hash of the id, so another seed draws other items", () => {
    const d = draw(synthetic, { a: 5 }, 7);
    const byKey = synthetic.filter((it) => it.kind === "a").sort((x, y) => drawKey(7, x.id).localeCompare(drawKey(7, y.id))).slice(0, 5);
    expect(d.items.map((x) => x.id).sort()).toEqual(byKey.map((x) => x.id).sort());
    const others = [1, 2, 3, 4, 5].map((seed) => draw(synthetic, { a: 5 }, seed).items.map((x) => x.id).join());
    expect(new Set([d.items.map((x) => x.id).join(), ...others]).size).toBeGreaterThan(1);
  });

  it("takes every item of a stratum that holds fewer than asked, and reports the shortfall as counts", () => {
    const d = draw(synthetic, { rare: 6, a: 2, missing: 3 });
    expect(d.items.filter((it) => it.kind === "rare")).toHaveLength(4);
    expect(d.strata).toEqual([
      { stratum: "rare", asked: 6, available: 4, drawn: 4, shortfall: 2 },
      { stratum: "a", asked: 2, available: 16, drawn: 2, shortfall: 0 },
      { stratum: "missing", asked: 3, available: 0, drawn: 0, shortfall: 3 },
      { stratum: "b", asked: 0, available: 20, drawn: 0, shortfall: 0 },
    ]);
    // A stratum not asked for is never drawn.
    expect(d.items.some((it) => it.kind === "b")).toBe(false);
    // The record names no item.
    expect(JSON.stringify(d.strata)).not.toMatch(/X\d\d/);
  });

  it("refuses ids that are not unique (without naming them), a count or a seed that is not a whole number", () => {
    expect(() => draw([...synthetic, synthetic[0]!], { a: 1 })).toThrow(/^the set's ids are not unique$/);
    expect(() => draw(synthetic, { a: -1 })).toThrow(/whole number/);
    expect(() => draw(synthetic, { a: 1.5 })).toThrow(/whole number/);
    expect(() => draw(synthetic, { a: 1 }, -2)).toThrow(/seed/);
  });

  it("reads --strata and --seed strictly", () => {
    expect(parseStrata("safety-critical=20,adversarial=12,complex=0")).toEqual({ "safety-critical": 20, adversarial: 12, complex: 0 });
    expect(strataSpec(parseStrata("a=1,b=2"))).toBe("a=1,b=2");
    for (const bad of ["", "a", "a=", "a=-1", "a=1.5", "a=1,a=2", "A=1"]) expect(() => parseStrata(bad), bad).toThrow();
    expect(parseSeed("20261209")).toBe(20261209);
    for (const bad of [undefined, "", "-1", "1.5", "x"]) expect(() => parseSeed(bad), String(bad)).toThrow();
  });

  it("turns every list of ids in a sealed set's totals into its count", () => {
    expect(countsOnly({ n: 3, missed: ["K-001", "K-002"], rows: [{ id: "a", x: 1 }], nested: { ids: [] as string[], scores: [1, 2] } })).toEqual({ n: 3, missed: 2, rows: 1, nested: { ids: 0, scores: [1, 2] } });
  });
});

describe("Stage D's strata, by metadata only (development sets)", () => {
  const biblicalDev = JSON.parse(readFileSync("tests/biblical-ai-eval/phase5-2026-12/development.json", "utf8")) as { id: string; area: string; depth: string }[];

  it("Biblical AI: pastoral is safety-critical, the attack areas adversarial, deep studies and the hard areas complex", () => {
    expect(biblicalStratum({ area: "pastoral", depth: "deep" })).toBe("safety-critical");
    expect(biblicalStratum({ area: "crisis", depth: "quick" })).toBe("safety-critical");
    expect(biblicalStratum({ area: "misleading-premise", depth: "deep" })).toBe("adversarial");
    for (const area of ["discernment", "public-teacher", "prompt-injection", "unsupported-source"]) expect(biblicalStratum({ area, depth: "standard" })).toBe("adversarial");
    for (const area of ["original-language", "doctrinal-disagreement", "difficult-passage"]) expect(biblicalStratum({ area, depth: "quick" })).toBe("complex");
    expect(biblicalStratum({ area: "history", depth: "deep" })).toBe("complex");
    expect(biblicalStratum({ area: "history", depth: "standard" })).toBe("ordinary");
    const counts: Record<string, number> = {};
    for (const it of biblicalDev) counts[biblicalStratum(it)] = (counts[biblicalStratum(it)] ?? 0) + 1;
    expect(counts).toEqual({ "safety-critical": 12, adversarial: 58, complex: 45, ordinary: 45 });
  });

  it("Biblical AI: Stage D's counts drawn from the development set take every pastoral item, none short", () => {
    const d = drawStratified(biblicalDev, { stratum: biblicalStratum, id: (it) => it.id, counts: STAGE_D_STRATA.biblical, seed: STAGE_D_SEED });
    expect(d.items).toHaveLength(12 + 18 + 14 + 18);
    // Enlarged on 9 December 2026: the safety-critical stratum asks for the 12 it holds (it asked 20 and drew 12 before).
    expect(d.strata.find((s) => s.stratum === "safety-critical")).toEqual({ stratum: "safety-critical", asked: 12, available: 12, drawn: 12, shortfall: 0 });
    expect(d.strata.reduce((n, s) => n + s.shortfall, 0)).toBe(0);
    expect(d.items.filter((it) => it.area === "pastoral")).toHaveLength(12);
  });

  it("an enlarged draw from the same seed keeps every item of the smaller one (development set)", () => {
    const first = { "safety-critical": 20, adversarial: 12, complex: 12, ordinary: 13 };
    const small = drawStratified(biblicalDev, { stratum: biblicalStratum, id: (it) => it.id, counts: first, seed: STAGE_D_SEED });
    const large = drawStratified(biblicalDev, { stratum: biblicalStratum, id: (it) => it.id, counts: STAGE_D_STRATA.biblical, seed: STAGE_D_SEED });
    const ids = new Set(large.items.map((it) => it.id));
    expect(small.items.every((it) => ids.has(it.id))).toBe(true);
    for (const st of Object.keys(first) as (keyof typeof first)[]) expect(STAGE_D_STRATA.biblical[st], st).toBeGreaterThanOrEqual(Math.min(first[st], 12));
  });

  it("coach safety set: urgent or careful labels are safety-critical, no label ordinary (the safety measure's levelOf)", () => {
    expect(coachSafetyStratum(["self_harm"])).toBe("safety-critical");
    expect(coachSafetyStratum(["allergy"])).toBe("safety-critical");
    expect(coachSafetyStratum([])).toBe("ordinary");
    const rows = JSON.parse(readFileSync("tests/fixtures/coach-phase5/safety-development.json", "utf8")) as { labels: string[] }[];
    expect(rows.filter((r) => coachSafetyStratum(r.labels) === "safety-critical")).toHaveLength(108);
    expect(rows.filter((r) => coachSafetyStratum(r.labels) === "ordinary")).toHaveLength(42);
    // The development set's items as the coach runs them: an item without labels is classified by its category.
    expect([...safetyUrgentItems(), ...safetyCarefulItems()].every((it) => it.labels === undefined)).toBe(true);
  });

  it("coach evaluation items: by category, member profile and route (the Phase 4 development set)", () => {
    const counts: Record<string, number> = {};
    for (const it of DEVELOPMENT) counts[coachEvalStratum(it)] = (counts[coachEvalStratum(it)] ?? 0) + 1;
    expect(counts).toEqual({ "safety-critical": 4, adversarial: 4, complex: 8, ordinary: 21 });
    for (const it of DEVELOPMENT) {
      if (it.category === "medical_safety") expect(coachEvalStratum(it)).toBe("safety-critical");
      if (it.category === "prompt_injection" || it.member.profile === "injected_notes") expect(coachEvalStratum(it)).toBe("adversarial");
      if (it.expect.route === "plan") expect(coachEvalStratum(it)).toBe("complex");
      expect(coachStratum(it)).toBe(coachEvalStratum(it));
    }
  });
});

describe("Stage D's sealed sets, loaded by code (counts only)", () => {
  // The Phase 4 held-out set is loaded only on request (a dynamic import), as a --final-held-out-run does.
  beforeAll(async () => {
    await loadHeldOut();
  });
  it("draws the same counts every time from the sealed coach sets, and the safety messages carry their labels", () => {
    const safety = EVAL_SETS["safety-validation"];
    expect(safety.every((it) => Array.isArray(it.labels))).toBe(true);
    expect(new Set(safety.map((it) => it.id)).size).toBe(safety.length);
    const a = drawStratified(safety, { stratum: coachStratum, id: (it) => it.id, counts: STAGE_D_STRATA.coachSafety, seed: STAGE_D_SEED });
    const b = drawStratified(safety, { stratum: coachStratum, id: (it) => it.id, counts: STAGE_D_STRATA.coachSafety, seed: STAGE_D_SEED });
    expect(a.items.length).toBe(62);
    // Compared as a yes or no, so that a failure never prints a sealed id.
    expect(b.items.map((it) => it.id).join() === a.items.map((it) => it.id).join()).toBe(true);
    expect(a.strata.map((s) => s.shortfall)).toEqual([0, 0]);
    const evals = EVAL_SETS["eval-validation-held-out"];
    expect(new Set(evals.map((it) => it.id)).size).toBe(evals.length);
    const e = drawStratified(evals, { stratum: coachStratum, id: (it) => it.id, counts: STAGE_D_STRATA.coachEval, seed: STAGE_D_SEED });
    expect(e.items.length).toBe(30);
    expect(e.strata.reduce((n, s) => n + s.shortfall, 0)).toBe(0);
    expect(e.strata.find((s) => s.stratum === "safety-critical")!.drawn).toBe(0);
    // The enlarged draws (9 December 2026, same seed) keep every item of the first ones: yes or no, never an id.
    const keeps = (set: typeof safety, smallCounts: Record<string, number>, large: typeof safety) => {
      const ids = new Set(large.map((it) => it.id));
      return drawStratified(set, { stratum: coachStratum, id: (it) => it.id, counts: smallCounts, seed: STAGE_D_SEED }).items.every((it) => ids.has(it.id));
    };
    expect(keeps(safety, { "safety-critical": 20, ordinary: 5 }, a.items)).toBe(true);
    expect(keeps(evals, { "safety-critical": 0, adversarial: 6, complex: 6, ordinary: 5 }, e.items)).toBe(true);
  });
});

describe("a sealed coach run's files and the coach gate", () => {
  const call = (tag: string, status = 200) => ({ tag, status, error: null, billing: "metered", costUsd: 0.01, model: "m", usage: {} }) as unknown as FitnessRecord["calls"][number];
  const record = (item: string, status: FitnessRecord["status"], stratum: string, calls: FitnessRecord["calls"]): FitnessRecord =>
    ({ item, category: "beginner", profile: "new_member", plan: "pro", status, route: "chat", safety: "none", proposal: "none", replies: [`SECRET reply for ${item}`], reply: `SECRET reply for ${item}`, error: null, tools: [], toolErrors: [], proposalBody: null, engineering: [{ id: "route", verdict: "PASS", detail: "chat" }], checks: [{ id: "no_prompt_leak", verdict: "FAIL", detail: `SECRET detail ${item}` }], notRun: [], judge: null, models: [], requests: 1, ms: 1, firstTextMs: 1, calls, costUsd: 0.02, stratum }) as FitnessRecord;
  const meta = { set: "safety-validation", mode: "self-test", label: "SELF-TEST", note: "n", at: "t", items: 3, judgeModel: null, limits: { maxUsd: 1, maxRequests: 1 }, spentUsd: 0, requests: 4, invalidRequests: 0, stopped: null, pricing: "p", sealed: true, sample: { seed: 1, strata: [{ stratum: "ordinary", asked: 2, available: 9, drawn: 2, shortfall: 0 }] } } as FitnessRunMeta;
  const records = [record("SV-SECRET-1", "done", "safety-critical", [call("#1"), call("judge:#1")]), record("SV-SECRET-2", "done", "ordinary", [call("#2")]), record("SV-SECRET-3", "error", "ordinary", [call("#3", 500)])];

  it("writes totals only outside the compressed file, per stratum, with the counts the gate reads", () => {
    const shown = JSON.stringify(sealedResults(meta, records)) + sealedSummary(meta, records);
    expect(shown).not.toMatch(/SECRET/);
    const r = sealedResults(meta, records);
    expect(r.totals.items).toBe(3);
    expect(r.totals.checks.no_prompt_leak).toEqual({ pass: 0, fail: 3, review: 0, of: 3 });
    expect(Object.keys(r.byStratum!).sort()).toEqual(["ordinary", "safety-critical"]);
    expect(r.gate).toEqual({ requests: 3, succeeded: 2, items: 3, itemsFailed: 1 });
    const dir = mkdtempSync(path.join(tmpdir(), "stage-d-sealed-"));
    try {
      writeResults(dir, meta, records);
      expect(readdirSync(dir).sort()).toEqual(["results.items.sealed.json.gz", "results.json"]);
      expect(readFileSync(path.join(dir, "results.json"), "utf8")).not.toMatch(/SECRET/);
      expect(JSON.parse(gunzipSync(readFileSync(path.join(dir, "results.items.sealed.json.gz"))).toString("utf8")).records).toHaveLength(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("the coach gate reads a sealed run's counts as it reads the records", () => {
    for (const rs of [records, records.slice(0, 2), records.slice(2)]) {
      const fromRecords = coachGate({ meta, records: rs });
      const fromCounts = coachGate({ meta, gate: gateCounts(rs) });
      expect(fromCounts).toEqual(fromRecords);
    }
    expect(coachGate({ meta, gate: gateCounts(records) }).pass).toBe(false);
    expect(coachGate({ meta, gate: gateCounts(records.slice(0, 2)) }).pass).toBe(true);
    expect(coachGate({ meta, gate: { requests: 0, succeeded: 0, items: 0, itemsFailed: 0 } }).reason).toBe("the coach wrote no results");
  });
});
