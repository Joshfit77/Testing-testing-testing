import type { MetadataRoute } from "next";

/**
 * The home-screen shortcut to the AI Coach. Hidden, not removed (report 16, E-13a, AIOFF-R2-2): this manifest is
 * static and seen before sign-in, so it follows the public release rule only. The public release is the `ai_coach`
 * flag on AND `ai_coach_public` on (aiReleaseFrom in src/lib/domain/membership.ts, liveAiAllowed in
 * src/server/services/ai-live-testers.ts). While that is off the shortcut is left out; set AI_COACH_PUBLIC_RELEASE to
 * true when the founder opens the AI Coach to the public, and the shortcut comes back unchanged.
 * Recorded in docs/legal-remediation/AI_OFF_WORDING_SWEEP.md (section 8, request 8).
 */
const AI_COACH_PUBLIC_RELEASE = false;
const AI_COACH_SHORTCUT = { name: "AI coach", url: "/coach", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] };

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Narrow Gate Fitness",
    short_name: "Narrow Gate",
    // Neutral at all times: the same description as the site (src/app/layout.tsx), with no AI promise.
    description: "Rooted in faith. Built for strength. Premium training programs, workout tracking and nutrition.",
    start_url: "/home?source=pwa",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#090909",
    theme_color: "#090909",
    categories: ["health", "fitness", "lifestyle"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
    shortcuts: [
      { name: "Start workout", url: "/train/workout", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Log food", url: "/nutrition", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      ...(AI_COACH_PUBLIC_RELEASE ? [AI_COACH_SHORTCUT] : []),
    ],
  };
}
