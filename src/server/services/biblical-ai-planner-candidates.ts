import "server-only";
import { formatReference, parseReference } from "@/lib/bible/reference";
import { findScriptureReferences } from "@/lib/biblical-ai/references";
import type { CategoryId, Depth } from "@/lib/biblical-ai/config";
import { getPassage } from "@/server/bible/text";
import { retrieveScripture } from "@/server/services/biblical-ai-retrieval";

/**
 * Search candidates for the hybrid passage planner (an evaluated variant, not used by the app; PlannerVariant in
 * biblical-ai-passage-planner.ts). Deterministic and free: retrieval runs with the planner off and a wider room, and its
 * ranked passages become a short menu of references the planner may pick from.
 *
 * Built only from the app's canonical reference strings, never from the member's words, so the menu cannot carry an
 * injection. Crisis and eating-care holds apply as in retrieval itself (the same `crisis` flag), so a passage retrieval
 * would hold back never appears on the menu.
 *
 * Phase 5 set K, free measurement on 10 December 2026: a top-15 menu contained 25% of the key passages the planner never
 * suggested, a ceiling of about +8 points of recall if the planner picked every one.
 */
export const MAX_CANDIDATES = 15;
/** Retrieval's room is multiplied by this for the menu (the measurement above used 10). */
export const CANDIDATE_ROOM_SCALE = 10;

function verseKeys(ref: string): Set<string> {
  const p = parseReference(ref);
  return new Set(p ? getPassage(p).map((v) => `${p.bookId} ${v.chapter}:${v.verse}`) : []);
}

export function plannerCandidates(question: string, o: { depth: Depth; areas: CategoryId[]; previous?: string[]; crisis?: boolean }): string[] {
  const ranked = retrieveScripture(question, { depth: o.depth, areas: o.areas, previous: o.previous ?? [], crisis: o.crisis, roomScale: CANDIDATE_ROOM_SCALE }).references;
  // The planner already sees what the member names; the menu is for what they did not.
  const named = new Set(findScriptureReferences(question).flatMap((r) => [...verseKeys(formatReference(r))]));
  const out: string[] = [];
  const taken: Set<string>[] = [];
  for (const raw of ranked) {
    const ref = parseReference(raw);
    if (!ref) continue;
    const f = formatReference(ref);
    const keys = verseKeys(f);
    if (!keys.size) continue;
    if ([...keys].every((k) => named.has(k))) continue;
    // A passage inside one already listed adds nothing.
    if (taken.some((t) => [...keys].every((k) => t.has(k)))) continue;
    out.push(f);
    taken.push(keys);
    if (out.length >= MAX_CANDIDATES) break;
  }
  return out;
}
