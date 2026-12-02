/**
 * Optional street-map background for the interactive route map (a MapLibre style document, vector tiles).
 *
 * Off unless the owner sets NEXT_PUBLIC_MAP_STYLE_URL. Without it the map draws the route from its own GPS points on a
 * plain background and nothing about a route leaves the app. With it, the member's device asks that host for the
 * style and for map tiles of the area on screen, so turning it on is a privacy-policy and provider-terms decision
 * (docs/premium-ux/MAP-PROVIDERS.md), and the Content-Security-Policy lets the browser connect to that one host
 * (src/lib/security-headers.ts). The style's tiles, fonts and icons must come from the same host as the style.
 */

export interface MapStyleConfig {
  /** The https URL of the style document. */
  url: string;
  /** Its origin (scheme and host), the only thing added to the Content-Security-Policy. */
  origin: string;
}

/**
 * A usable style URL, or null: https only, a real URL, no credentials in it, and nothing that could break out of the
 * Content-Security-Policy header it ends up in (the origin is taken from the parsed URL, never from the raw text).
 */
export function parseMapStyleUrl(value: string | null | undefined): MapStyleConfig | null {
  const raw = value?.trim();
  if (!raw || !/^https:\/\/[^\s"'<>;,]+$/.test(raw)) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password || !u.hostname) return null;
    return { url: u.toString(), origin: u.origin };
  } catch {
    return null;
  }
}

/** The style configured in the environment, or null when the map background is off. */
export function mapStyleFromEnv(
  // Read by its literal name so Next.js inlines it into the browser bundle as well.
  env: Record<string, string | undefined> = { NEXT_PUBLIC_MAP_STYLE_URL: process.env.NEXT_PUBLIC_MAP_STYLE_URL },
): MapStyleConfig | null {
  return parseMapStyleUrl(env.NEXT_PUBLIC_MAP_STYLE_URL);
}
