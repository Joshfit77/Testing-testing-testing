/**
 * What the running preview was built from: the development phase, the Git branch, the exact commit and when the
 * build was made. Shown only in the private preview (src/components/demo/preview-version.tsx).
 *
 * The four PREVIEW_BUILD_* values are written into the compiled code by the build itself (next.config.ts), and only
 * when that build is a demo build (DEMO_MODE=true). They are not read from the environment when the app starts, and
 * not from GitHub. So the indicator describes the build that is answering, even if the folder has since been updated
 * and not yet rebuilt. A production build has none of them: there is nothing to show, and nothing is shown.
 */

import { demoModeOn } from "@/lib/demo/mode";

/** The development phase this code belongs to. Changed by hand when a phase begins. */
export const DEVELOPMENT_PHASE = { number: 2, name: "Christian identity, onboarding and Faith icons" } as const;

export interface PreviewBuildInfo {
  /** "Phase 2: Christian identity, onboarding and Faith icons" */
  phase: string;
  branch: string;
  /** The full 40-character commit the build was made from. */
  commit: string;
  /** The first eight characters, for the compact line. */
  shortCommit: string;
  /** ISO time the build was made (UTC). */
  builtAt: string;
  /** Files in the folder differed from the commit when it was built (someone edited the codespace). */
  modified: boolean;
}

const COMMIT = /^[0-9a-f]{40}$/;

/** The stamp, checked. Null unless every part is present and well formed. */
export function readBuildInfo(raw: { commit?: string; branch?: string; builtAt?: string; modified?: string }): PreviewBuildInfo | null {
  const commit = (raw.commit ?? "").trim();
  const branch = (raw.branch ?? "").trim();
  const builtAt = (raw.builtAt ?? "").trim();
  if (!COMMIT.test(commit) || !branch || branch.length > 200 || Number.isNaN(Date.parse(builtAt))) return null;
  return {
    phase: `Phase ${DEVELOPMENT_PHASE.number}: ${DEVELOPMENT_PHASE.name}`,
    branch,
    commit,
    shortCommit: commit.slice(0, 8),
    builtAt: new Date(builtAt).toISOString(),
    modified: raw.modified === "true",
  };
}

/**
 * The running build's stamp, or null (any build that is not a demo build). Each value is written out in full below
 * because the build replaces exactly these expressions with the stamped text.
 */
export function previewBuildInfo(env: Record<string, string | undefined> = process.env): PreviewBuildInfo | null {
  // Whoever calls this, a server that is not a demo (production above all) gets nothing.
  if (!demoModeOn(env)) return null;
  return readBuildInfo({
    commit: process.env.PREVIEW_BUILD_COMMIT,
    branch: process.env.PREVIEW_BUILD_BRANCH,
    builtAt: process.env.PREVIEW_BUILD_TIME,
    modified: process.env.PREVIEW_BUILD_MODIFIED,
  });
}

/** "2 Dec 2026, 15:20 UTC" */
export function formatBuiltAt(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  const time = d.toLocaleTimeString("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hour12: false });
  return `${date}, ${time} UTC`;
}
