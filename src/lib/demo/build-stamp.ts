import { execFileSync } from "node:child_process";

/**
 * Works out the preview's build stamp. Called by next.config.ts while a demo build (or the demo's dev server) is
 * being made, never by the running app. Kept apart from build-info.ts so no screen imports child_process.
 *
 * Returns nothing at all unless DEMO_MODE=true: a production build is given no stamp to carry.
 */
export function previewBuildStamp(env: Record<string, string | undefined> = process.env, now: Date = new Date(), cwd: string = process.cwd()): Record<string, string> {
  if (env.DEMO_MODE !== "true") return {};
  const git = (...args: string[]): string => {
    try {
      return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }).trim();
    } catch {
      return "";
    }
  };
  // A hosted preview build has no Git folder but is told its commit and branch.
  const commit = git("rev-parse", "HEAD") || (env.VERCEL_GIT_COMMIT_SHA ?? "");
  if (!/^[0-9a-f]{40}$/.test(commit)) return {};
  const named = git("rev-parse", "--abbrev-ref", "HEAD");
  const branch = (named && named !== "HEAD" ? named : "") || env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME || env.VERCEL_GIT_COMMIT_REF || "no branch (a single commit is checked out)";
  // Tracked files only: the preview's own folders (.preview, .next) are not part of the code.
  const modified = git("status", "--porcelain", "--untracked-files=no") !== "";
  return {
    PREVIEW_BUILD_COMMIT: commit,
    PREVIEW_BUILD_BRANCH: branch,
    PREVIEW_BUILD_TIME: now.toISOString(),
    PREVIEW_BUILD_MODIFIED: modified ? "true" : "false",
  };
}
