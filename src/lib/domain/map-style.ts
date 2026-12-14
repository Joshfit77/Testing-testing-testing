/**
 * Optional street-map background for the interactive route map (a MapLibre style document, vector tiles).
 *
 * Off unless the owner sets NEXT_PUBLIC_MAP_STYLE_URL. Without it the map draws the route from its own GPS points on a
 * plain background and nothing about a route leaves the app. With it, the member's device asks that host for the
 * style and for map tiles of the area on screen, so turning it on is a privacy-policy and provider-terms decision
 * (docs/premium-ux/MAP-PROVIDERS.md), and the Content-Security-Policy lets the browser connect to that one host
 * (src/lib/security-headers.ts). The style's tiles, fonts and icons must come from the same host as the style.
 */

/**
 * The provider the founders approved as the first street-map background (Phase 2, approval B): OpenFreeMap, read
 * through MapLibre GL JS. Free, no account and no key, commercial use allowed, no uptime guarantee.
 *
 * It is a setting, not a dependency. Nothing in the app names this host except this record: the map is switched on,
 * pointed at another provider or switched off by NEXT_PUBLIC_MAP_STYLE_URL alone, and the route is drawn by the app
 * whether or not a background loads. The private preview uses this value. Production stays off until the privacy
 * wording has been reviewed and the map has been checked on real phones (docs/premium-ux/MAP-PROVIDERS.md).
 */
export const APPROVED_MAP_PROVIDER = {
  name: "OpenFreeMap",
  styleUrl: "https://tiles.openfreemap.org/styles/dark",
  origin: "https://tiles.openfreemap.org",
  /** Shown on the map in full by the map library, from the provider's own style. */
  attribution: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap",
} as const;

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

/**
 * The map background's provider as the privacy texts name it: the approved provider's name while the setting points at
 * it, or while the background is off (it is the provider that would be switched on); otherwise the configured host, so
 * pointing the setting at another provider changes the name members are shown with it.
 */
export function mapBackgroundProviderName(style: MapStyleConfig | null = mapStyleFromEnv()): string {
  if (!style || style.origin === APPROVED_MAP_PROVIDER.origin) return APPROVED_MAP_PROVIDER.name;
  return new URL(style.origin).hostname;
}
