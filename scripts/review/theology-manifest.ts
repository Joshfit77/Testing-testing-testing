/**
 * Reads the Biblical AI review manifest (src/lib/biblical-ai/review-manifest.ts) against the code: each item's current
 * text and fingerprint, and what is wrong with docs/biblical-ai/REVIEW-MANIFEST.json. Shared by the unit test
 * (tests/unit/biblical-ai-review-manifest.test.ts) and the packet script (scripts/review/theology-packet.ts).
 */
import { readFileSync } from "node:fs";
import { MANIFEST_PATH, REVIEW_ITEMS, type DeclarationReader, type Manifest, type ReviewItem } from "@/lib/biblical-ai/review-manifest";
import { recordProblems } from "@/lib/review/approval";
import { declarationCode, sha256 } from "./source-scan";

export const sourceReader: DeclarationReader = {
  declarationCode,
  readFile: (path) => readFileSync(path, "utf8"),
};

export interface LiveItem {
  item: ReviewItem;
  text: string;
  fingerprint: string;
}

/** Every item's text as the code has it now, and its fingerprint. */
export function liveItems(items: readonly ReviewItem[] = REVIEW_ITEMS, read: DeclarationReader = sourceReader): LiveItem[] {
  return items.map((item) => {
    const text = item.text(read);
    return { item, text, fingerprint: sha256(text) };
  });
}

export function readManifest(path: string = MANIFEST_PATH): Manifest {
  return JSON.parse(readFileSync(path, "utf8")) as Manifest;
}

/** Everything wrong with the manifest: a changed text, a missing or extra item, a status that doesn't follow. */
export function manifestProblems(manifest: Manifest, live: readonly LiveItem[]): string[] {
  const problems: string[] = [];
  const recorded = new Map(manifest.items.map((r) => [r.id, r]));
  if (recorded.size !== manifest.items.length) problems.push("The manifest lists an item twice.");
  for (const l of live) {
    const r = recorded.get(l.item.id);
    if (!r) {
      problems.push(`${l.item.id}: not in ${MANIFEST_PATH}. Add it with status "pending-review".`);
      continue;
    }
    if (r.title !== l.item.title) problems.push(`${l.item.id}: title in the manifest differs from review-manifest.ts.`);
    problems.push(...recordProblems(l.item.id, r, l.fingerprint));
  }
  for (const id of recorded.keys()) if (!live.some((l) => l.item.id === id)) problems.push(`${id}: in the manifest but no longer a review item.`);
  return problems;
}
