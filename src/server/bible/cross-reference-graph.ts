import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { parseCompactReference } from "@/lib/bible/original-languages";
import { verseIds, verseIndex } from "./verse-index";

/**
 * The OpenBible.info cross references (data/cross-references, CC BY: voted links between verses, most votes first, at
 * most 12 per verse, every one checked against the BSB) as a graph over verse ids, for Biblical AI ranking:
 *
 * - `spread`: a question's search scores flow from the verses that match it to the verses those verses point to, so a
 *   passage that never uses the question's words but that matching verses keep pointing to (the central text on the
 *   subject) is found. General-purpose: no curated topics involved.
 * - `centrality`: how many verses point to a verse, a measure of how central readers have found it.
 *
 * Built once per process (about a quarter of a second; a few MB).
 */

interface Graph {
  offsets: Int32Array;
  targets: Int32Array;
  ranks: Uint8Array;
  indegree: Uint16Array;
}
let graph: Graph | null = null;

function build(): Graph {
  const ix = verseIndex();
  const raw = JSON.parse(gunzipSync(readFileSync(path.join(process.cwd(), "data", "cross-references", "cross-references.json.gz"))).toString("utf8")) as Record<string, string[]>;
  const lists: { t: number[]; r: number[] }[] = Array.from({ length: ix.size }, () => ({ t: [], r: [] }));
  const indegree = new Uint16Array(ix.size);
  for (const [from, tos] of Object.entries(raw)) {
    const src = ix.id.get(from);
    if (src === undefined) continue;
    tos.forEach((to, rank) => {
      const ref = parseCompactReference(to);
      if (!ref) return;
      // A range counts for its first few verses (the link is to the passage, which starts there).
      for (const n of verseIds(ref).slice(0, 3)) {
        lists[src]!.t.push(n);
        lists[src]!.r.push(rank);
        if (indegree[n]! < 65535) indegree[n] = indegree[n]! + 1;
      }
    });
  }
  let total = 0;
  for (const l of lists) total += l.t.length;
  const offsets = new Int32Array(ix.size + 1);
  const targets = new Int32Array(total);
  const ranks = new Uint8Array(total);
  let k = 0;
  lists.forEach((l, i) => {
    offsets[i] = k;
    for (let j = 0; j < l.t.length; j++) {
      targets[k] = l.t[j]!;
      ranks[k] = Math.min(255, l.r[j]!);
      k++;
    }
  });
  offsets[ix.size] = k;
  return { offsets, targets, ranks, indegree };
}

function g(): Graph {
  graph ??= build();
  return graph;
}

/** How many verses point to this one (0 for none). */
export function centrality(n: number): number {
  return g().indegree[n] ?? 0;
}

/**
 * Scores that flow from the `top` best-scoring verses to the verses they point to: each link passes on its source's
 * score times a weight that falls with the link's rank (the most-voted link first). Returns the spread scores (zero
 * where nothing arrived) and the verses that received any.
 */
export function spread(scores: Float32Array, touched: number[], top = 40): { spread: Float32Array; reached: number[] } {
  const gr = g();
  const out = new Float32Array(scores.length);
  const reached: number[] = [];
  const sources = touched
    .slice()
    .sort((a, b) => scores[b]! - scores[a]!)
    .slice(0, top);
  for (const u of sources) {
    const s = scores[u]!;
    if (s <= 0) continue;
    for (let k = gr.offsets[u]!; k < gr.offsets[u + 1]!; k++) {
      const v = gr.targets[k]!;
      if (out[v] === 0) reached.push(v);
      out[v] = out[v]! + s / (1 + 0.3 * gr.ranks[k]!);
    }
  }
  return { spread: out, reached };
}
