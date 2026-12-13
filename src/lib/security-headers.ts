/**
 * HTTP security headers.
 *
 * The Content-Security-Policy is sent by the middleware (src/middleware.ts) with a new nonce for every request: only
 * scripts carrying that nonce run (Next.js adds it to its own scripts and inline hydration data, the root layout to
 * its two inline scripts), plus scripts they load ('strict-dynamic'). No 'unsafe-inline' for scripts, so injected
 * markup can't run code. Everything else is limited to this origin, Supabase, Stripe's hosted pages and the two video
 * hosts we embed, plus the one map-background host when the owner has configured one (src/lib/domain/map-style.ts).
 * Pictures load from this origin, data: and blob: (photos being taken or picked on the device), any https site (an
 * admin may link an exercise picture from another site), Supabase (stored photos and exercise media), Open Food Facts
 * product photos and, when switched on, the map-background host and the raster map-tile host. SEC-15 (dropping
 * "https:" so only the listed hosts remain) is open, awaiting the founder's decision: it needs the admin exercise-media
 * action to refuse image links at the same time (tests/unit/security-headers-img-src.test.ts guards that pairing).
 * The other headers are static and set in next.config.ts.
 */
import { parseMapStyleUrl } from "./domain/map-style";
import { isTileTemplate, tileConfigFromEnv } from "./domain/map-tiles";

export interface SecurityHeaderOptions {
  supabaseUrl?: string;
  /** Production build: no 'unsafe-eval' (only the dev server needs it). */
  production: boolean;
  /** Served over HTTPS: adds HSTS and upgrade-insecure-requests. */
  https: boolean;
}

function origin(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * The outside hosts the app shows pictures from, besides Supabase and the optional map hosts: Open Food Facts
 * product photos. The food reader keeps a product photo only when its host is openfoodfacts.org or a subdomain of it
 * (safeImageUrl, src/lib/food-quality.ts); the photos themselves come from images.openfoodfacts.org. A "*." source
 * matches subdomains only, so the bare host is listed too: every photo the reader keeps is one the policy allows.
 */
export const OUTSIDE_IMAGE_SOURCES = ["https://openfoodfacts.org", "https://*.openfoodfacts.org"] as const;

/**
 * The origin of the raster map-tile template (NEXT_PUBLIC_MAP_TILE_URL, src/lib/domain/map-tiles.ts), or null: only a
 * usable https template with a plain host name adds anything, and only its origin (never the path or the raw text).
 */
function tileOrigin(template: string | null | undefined): string | null {
  const raw = template?.trim();
  if (!raw || !isTileTemplate(raw)) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.username && !u.password && /^[a-z0-9.-]+$/i.test(u.hostname) ? u.origin : null;
  } catch {
    return null;
  }
}

/** A fresh nonce for one response: 16 random bytes, base64. */
export function generateNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function contentSecurityPolicy({
  supabaseUrl,
  production,
  https,
  nonce,
  captcha = false,
  mapStyleUrl,
  // Read from the environment when not given (the middleware doesn't pass it), so switching raster tiles on needs no
  // other change; tileConfigFromEnv reads the variables by their literal names, which Next.js inlines.
  mapTileUrl = tileConfigFromEnv()?.url ?? null,
  nativeApp = false,
}: SecurityHeaderOptions & {
  nonce?: string;
  captcha?: boolean;
  /**
   * The request comes from the iPhone or Android app shell (its user agent, src/lib/native-platform.ts). The app never
   * draws a video player's frame (src/components/train/embedded-video.tsx), so its pages allow none.
   */
  nativeApp?: boolean;
  /** NEXT_PUBLIC_MAP_STYLE_URL: when the owner has switched the map background on, its one host may be connected to. */
  mapStyleUrl?: string;
  /** NEXT_PUBLIC_MAP_TILE_URL: the raster tiles the route map draws as images (src/components/run/route-map.tsx). */
  mapTileUrl?: string | null;
}): string {
  const supabase = origin(supabaseUrl);
  // Only a valid https style URL adds anything, and only its origin: unset (the default), the policy is unchanged.
  const mapHost = parseMapStyleUrl(mapStyleUrl)?.origin ?? null;
  const tileHost = tileOrigin(mapTileUrl);
  const supabaseWs = supabase ? supabase.replace(/^http/, "ws") : null;
  const list = (...items: (string | null | false | undefined)[]) => items.filter(Boolean).join(" ");
  const directives: Record<string, string> = {
    "default-src": "'self'",
    "base-uri": "'self'",
    "object-src": "'none'",
    "frame-ancestors": "'none'",
    // Without a nonce (a response the middleware didn't see), no inline script runs at all.
    "script-src": list("'self'", nonce && `'nonce-${nonce}'`, nonce && "'strict-dynamic'", !production && "'unsafe-eval'"),
    "style-src": "'self' 'unsafe-inline'",
    // Fonts are bundled with the app (next/font/local): no font host is allowed.
    "font-src": "'self' data:",
    // "https:" (any https site) stays while admins can link exercise pictures from other sites (SEC-15 is open, awaiting
    // the founder's decision); the exact hosts after it are the places the app itself shows pictures from, kept so the
    // list is ready if "https:" is dropped together with the admin image-link refusal. Supabase serves stored photos
    // (signed links, also from a local http stack) and uploaded exercise media; data: covers inline icons and the admin
    // sign-in QR code; blob: photos being taken or picked before upload. The map hosts are here because the route map
    // (src/components/run/run-map-gl.tsx) sets refreshExpiredTiles: false, so the map library loads raster and raster
    // elevation tiles through an image element (new Image(), src = the tile URL) rather than a fetch: from the
    // background host when its style has such sources, from the raster tile host when tiles are on.
    "img-src": list("'self'", "data:", "blob:", "https:", supabase, ...OUTSIDE_IMAGE_SOURCES, mapHost, tileHost),
    "media-src": list("'self'", "blob:", supabase),
    // The map background's host (style, tiles, fonts and icons are fetched by the map library) only when configured.
    "connect-src": list("'self'", supabase, supabaseWs, "https://*.supabase.co", "wss://*.supabase.co", mapHost),
    // The bot check (Cloudflare Turnstile) draws in its own frame, only when a site key is configured (F-7). The video
    // players are allowed in a web browser only: in the phone app a frame shares the web view with the app's native
    // features, and the app shows a link to the video instead.
    "frame-src": list(!nativeApp && "https://www.youtube-nocookie.com https://player.vimeo.com", captcha && "https://challenges.cloudflare.com") || "'none'",
    // (blob: also covers the map library's worker, which it starts from a blob; nothing was added for the map here.)
    "worker-src": "'self' blob:",
    "manifest-src": "'self'",
    // Server actions redirect to Stripe Checkout and the billing portal after a form post.
    "form-action": "'self' https://checkout.stripe.com https://billing.stripe.com",
  };
  if (https) directives["upgrade-insecure-requests"] = "";
  return Object.entries(directives)
    .map(([k, v]) => (v ? `${k} ${v}` : k))
    .join("; ");
}

/** The fixed policy of the static offline Bible reader (public/bible-offline.html): its own scripts and the cached Bible only. */
export const OFFLINE_BIBLE_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none'";

/** The static headers for every response (next.config.ts). The CSP comes from the middleware, with its nonce. */
export function securityHeaders(opts: SecurityHeaderOptions): { key: string; value: string }[] {
  const headers = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // Location is for this app's own GPS recorder only (requested on Start); never for embedded frames.
    { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self)" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
  // HSTS only over real HTTPS deployments; on localhost it would pin the dev host to HTTPS.
  if (opts.https) headers.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" });
  return headers;
}
