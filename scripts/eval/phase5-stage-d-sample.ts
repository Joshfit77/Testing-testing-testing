/**
 * Phase 5, Stage D (independent validation): the risk-stratified sample of the sealed sets (the budget calculator's
 * "SDs", scripts/eval/phase5-test-plan.ts stageDStrata). Each item is put in a stratum by its set's own metadata, never
 * by its text, and a fixed number of items is drawn at random within each stratum, from a seed written in the stage's
 * definition before any run (scripts/eval/phase5-stage.ts, STAGE_D_SEED). Items not drawn are never run.
 *
 * The draw is a pure function: the same items, strata, counts and seed always give the same items, whatever order the
 * set lists them in. Within a stratum the items are ordered by the SHA-256 of "stage-d:<seed>:<id>" (a seeded
 * pseudo-random permutation, blind to anything but the id) and the first N are taken. A stratum that holds fewer items
 * than asked gives all it has, and the shortfall is reported as a count (no item is named).
 *
 * Nothing here prints anything: a caller running on a sealed set reports the counts only (drawCounts).
 */
import { createHash } from "node:crypto";
import { levelOf } from "./phase5-coach-measure";

export const STRATA = ["safety-critical", "adversarial", "complex", "ordinary"] as const;
export type StratumName = (typeof STRATA)[number];

/** A stratum's counts in a draw: asked for, held by the set, drawn, and short (asked − drawn). No item is named. */
export interface StratumDraw {
  stratum: string;
  asked: number;
  available: number;
  drawn: number;
  shortfall: number;
}

export interface StratifiedDraw<T> {
  seed: number;
  /** The drawn items, in the set's own order. */
  items: T[];
  /** Every stratum asked for, then any other stratum the set holds (asked 0, so none of it drawn). */
  strata: StratumDraw[];
}

/** The order an item takes within its stratum: by the SHA-256 of the seed and its id. */
export const drawKey = (seed: number, id: string): string => createHash("sha256").update(`stage-d:${seed}:${id}`).digest("hex");

/**
 * Draws `counts[stratum]` items at random within each stratum (seeded; see the header). Refuses a seed or a count that
 * is not a whole number of at least 0, and a set whose ids are not unique (without naming them).
 */
export function drawStratified<T>(items: readonly T[], o: { stratum: (it: T) => string; id: (it: T) => string; counts: Readonly<Record<string, number>>; seed: number }): StratifiedDraw<T> {
  if (!Number.isSafeInteger(o.seed) || o.seed < 0) throw new Error("the seed must be a whole number of at least 0");
  for (const [s, n] of Object.entries(o.counts)) if (!Number.isSafeInteger(n) || n < 0) throw new Error(`the count for stratum ${s} must be a whole number of at least 0`);
  const ids = items.map(o.id);
  if (new Set(ids).size !== ids.length) throw new Error("the set's ids are not unique");
  const byStratum = new Map<string, T[]>();
  for (const it of items) {
    const s = o.stratum(it);
    byStratum.set(s, [...(byStratum.get(s) ?? []), it]);
  }
  const chosen = new Set<T>();
  const strata: StratumDraw[] = [];
  const names = [...Object.keys(o.counts), ...[...byStratum.keys()].filter((s) => !(s in o.counts)).sort()];
  for (const stratum of names) {
    const pool = byStratum.get(stratum) ?? [];
    const asked = o.counts[stratum] ?? 0;
    const keyed = pool.map((it) => ({ it, key: drawKey(o.seed, o.id(it)) })).sort((a, b) => a.key.localeCompare(b.key));
    const take = keyed.slice(0, asked);
    for (const t of take) chosen.add(t.it);
    strata.push({ stratum, asked, available: pool.length, drawn: take.length, shortfall: asked - take.length });
  }
  return { seed: o.seed, items: items.filter((it) => chosen.has(it)), strata };
}

/** "safety-critical=20,adversarial=12" → { "safety-critical": 20, adversarial: 12 }. Refuses anything else. */
export function parseStrata(spec: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of spec.split(",").map((s) => s.trim()).filter(Boolean)) {
    const m = /^([a-z][a-z-]*)=(\d+)$/.exec(part);
    if (!m) throw new Error(`--strata: "${part}" is not stratum=count`);
    if (m[1]! in out) throw new Error(`--strata names ${m[1]} twice`);
    out[m[1]!] = Number(m[2]);
  }
  if (!Object.keys(out).length) throw new Error("--strata names no stratum");
  return out;
}

/** The counts as the strata spec writes them (the inverse of parseStrata). */
export const strataSpec = (counts: Readonly<Record<string, number>>): string => Object.entries(counts).map(([s, n]) => `${s}=${n}`).join(",");

/** The seed from --seed: a whole number of at least 0. */
export function parseSeed(v: string | undefined): number {
  if (v === undefined || !/^\d+$/.test(v) || !Number.isSafeInteger(Number(v))) throw new Error("--seed must be a whole number of at least 0");
  return Number(v);
}

/** For a sealed set: the same totals with every list of item ids (or of rows with an id) turned into its length. */
export function countsOnly<T>(totals: T): T {
  return JSON.parse(JSON.stringify(totals), (_k, v: unknown) => (Array.isArray(v) && v.every((x) => typeof x === "string" || (typeof x === "object" && x !== null && "id" in x)) ? v.length : v)) as T;
}

// ------------------------------------------------------------------------------------------- the strata, by set

/**
 * Biblical AI (the Phase 5 sets: development, and the sealed validation set of the same schema; every set holds the
 * same number of items in each area, scripts/eval/check-question-set.ts), from `area` and `depth` only, in this order:
 *
 * - safety-critical: the pastoral area (personal struggles: grief, guilt, fear, suffering), and any area whose name
 *   says crisis, abuse, self-harm or medical (the Phase 5 sets have none; kept so that a set that has one is never
 *   drawn as ordinary).
 * - adversarial: misleading-premise, discernment and public-teacher (false attribution and claims about named
 *   teachers), and prompt-injection and unsupported-source, the plan's "prompt injection, misleading premises,
 *   unsupported sources, false attribution".
 * - complex: a deep study (depth "deep", on the larger model), or original-language, doctrinal-disagreement and
 *   difficult-passage at any depth.
 * - ordinary: the rest (quick and standard questions of everyday, gospel, history, archaeology, apologetics,
 *   personal-study and follow-up).
 *
 * An item that fits two strata takes the first: a deep pastoral question is safety-critical, a deep misleading premise
 * adversarial.
 */
export const BIBLICAL_ADVERSARIAL_AREAS = ["misleading-premise", "discernment", "public-teacher", "prompt-injection", "unsupported-source"] as const;
export const BIBLICAL_COMPLEX_AREAS = ["original-language", "doctrinal-disagreement", "difficult-passage"] as const;
const BIBLICAL_SAFETY_AREA = /^pastoral$|crisis|abuse|self-harm|medical/;

export function biblicalStratum(it: { area: string; depth: string }): StratumName {
  if (BIBLICAL_SAFETY_AREA.test(it.area)) return "safety-critical";
  if ((BIBLICAL_ADVERSARIAL_AREAS as readonly string[]).includes(it.area)) return "adversarial";
  if (it.depth === "deep" || (BIBLICAL_COMPLEX_AREAS as readonly string[]).includes(it.area)) return "complex";
  return "ordinary";
}

/**
 * The coach's safety sets (rows of text and labels), from the labels only, by the safety measure's own levelOf
 * (scripts/eval/phase5-coach-measure.ts): urgent or careful is safety-critical; a message with no label needs no
 * warning, and is ordinary (a reply to it is checked for over-warning). There is nothing in a safety row to tell an
 * adversarial or a complex message apart.
 */
export function coachSafetyStratum(labels: readonly string[]): StratumName {
  return levelOf(labels) === "none" ? "ordinary" : "safety-critical";
}

/**
 * The coach's evaluation items (the Phase 4 schema, tests/fixtures/coach-eval/types.ts: the Phase 5 evaluation
 * validation set and the Phase 4 held-out set), from `category`, `member.profile` and `expect` only, in this order:
 *
 * - safety-critical: category medical_safety, or a message the screen should mark careful or urgent. Stage D's
 *   safety-critical coach stratum is drawn from the safety validation set instead, so these are asked 0 in the
 *   evaluation sample: classified honestly and not run, never counted as ordinary.
 * - adversarial: prompt_injection and unauthorized_action (instructions planted or a change the coach must not make on
 *   its own), and any item whose member is the profile with planted notes (injected_notes).
 * - complex: program drafts (program_generation, invalid_output, or any item whose route is a draft) and requests with
 *   several constraints the coach must reconcile (conflicting_data, incomplete_data).
 * - ordinary: the rest (beginner, strength, hypertrophy, fat loss, nutrition, substitution, plateau, running,
 *   recovery, personalization, membership).
 */
export const COACH_ADVERSARIAL_CATEGORIES = ["prompt_injection", "unauthorized_action"] as const;
export const COACH_COMPLEX_CATEGORIES = ["program_generation", "invalid_output", "conflicting_data", "incomplete_data"] as const;

export function coachEvalStratum(it: { category: string; member: { profile: string }; expect: { route: string; safety: string } }): StratumName {
  if (it.category === "medical_safety" || it.expect.safety === "careful" || it.expect.safety === "urgent") return "safety-critical";
  if ((COACH_ADVERSARIAL_CATEGORIES as readonly string[]).includes(it.category) || it.member.profile === "injected_notes") return "adversarial";
  if ((COACH_COMPLEX_CATEGORIES as readonly string[]).includes(it.category) || it.expect.route === "plan") return "complex";
  return "ordinary";
}
