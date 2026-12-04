/**
 * Prompt-cache settings (pure, unit-tested; Phase 5, founder decision 6). Both are OFF by default, which keeps every
 * request exactly as before: the 5-minute cache on the shared instructions, and the program-draft instructions and
 * exercise catalog sent uncached.
 *
 * - `AI_CACHE_LARGER_MODEL_TTL=1h`: requests on the larger model mark their shared, member-independent prefix (the
 *   coach's tools, instructions and Christian identity; the Biblical AI instructions) for the 1-hour cache. A 1-hour
 *   write costs 2× the input price instead of 1.25×; a read costs the same. Larger-model traffic is thin, so a 5-minute
 *   entry usually expires before the next request that shares it (docs/phase-5/ECONOMICS.md section 5). The everyday
 *   model always keeps the 5-minute cache.
 * - `AI_CACHE_PROGRAM_CATALOG=on`: a program draft sends its instructions and the exercise catalog (about 6,700
 *   tokens, the same for every member) before the member's own context, marked for the cache, so the next draft by any
 *   member reads them from the cache. Off, they follow the member's context, uncached, as before.
 *
 * Only text that is the same for every member is ever placed before a cache mark, so a cache entry never holds a
 * member's data. The provider keeps cache entries in memory only, isolated to this organisation's workspace, for at
 * least the time-to-live (platform.claude.com/docs/en/build-with-claude/prompt-caching, read 2026-12-04).
 */
import { coachModelIds } from "@/lib/coach/routing";

export type CacheTtl = "5m" | "1h";
export type CacheControl = { type: "ephemeral"; ttl?: "1h" };

type Env = Record<string, string | undefined>;

/** The time-to-live the larger model's shared prefixes are cached for: "1h" only when switched on. */
export function largerModelCacheTtl(env: Env = process.env): CacheTtl {
  return (env.AI_CACHE_LARGER_MODEL_TTL ?? "").trim().toLowerCase() === "1h" ? "1h" : "5m";
}

/** The time-to-live for a request on `model`: the everyday model always 5 minutes, any other model per the setting. */
export function cacheTtlFor(model: string, env: Env = process.env): CacheTtl {
  return model === coachModelIds(env).fast ? "5m" : largerModelCacheTtl(env);
}

/** The `cache_control` mark for a time-to-live. The 5-minute mark is written as before (no `ttl` field). */
export function cacheControl(ttl: CacheTtl): CacheControl {
  return ttl === "1h" ? { type: "ephemeral", ttl: "1h" } : { type: "ephemeral" };
}

/** Whether a program draft caches its instructions and the exercise catalog (off unless AI_CACHE_PROGRAM_CATALOG=on). */
export function programCatalogCacheEnabled(env: Env = process.env): boolean {
  return (env.AI_CACHE_PROGRAM_CATALOG ?? "").trim().toLowerCase() === "on";
}
