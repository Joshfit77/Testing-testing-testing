import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * A fingerprint of the app's source: every file under src/, by path and content.
 *
 * Used by next.config.ts as part of the build cache's version, for production builds. Why: the stylesheet is made by
 * reading the class names used across the source, but the cached copy of the stylesheet is not thrown away when only
 * those class names change. A build that reused its cache after such a change shipped the OLD stylesheet: a rule for
 * a newly used class was simply missing, with no error (found on 2 December 2026: a two-column row rendered as one
 * column). That is exactly what a codespace does when it updates itself, and what a host does when it keeps the
 * cache between deployments.
 *
 * With the fingerprint in the cache's version, a build whose source differs from the cached one starts from a clean
 * cache and reads every class again; a rebuild of the same source still reuses the cache. The cost is that a changed
 * source is always a full build, which is the correct trade: a wrong stylesheet is silent.
 *
 * Node only (file system); never imported by a screen.
 */
export function sourceFingerprint(dir: string = path.join(process.cwd(), "src")): string {
  const hash = createHash("sha256");
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        hash.update(path.relative(dir, full));
        hash.update("\0");
        hash.update(readFileSync(full));
        hash.update("\0");
      }
    }
  };
  walk(dir);
  return hash.digest("hex").slice(0, 32);
}
