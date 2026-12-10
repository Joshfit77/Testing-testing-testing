/**
 * Environment access. Public values (NEXT_PUBLIC_*) are inlined by Next.js at build time;
 * everything else must only ever be read on the server (see src/server/env.ts).
 */
export const publicEnv = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  siteUrl: (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  /** Cloudflare Turnstile site key (public): set together with CAPTCHA protection in Supabase (F-7); unset, no check. */
  turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "",
  /** Optional MapLibre style URL for the route map's background (src/lib/domain/map-style.ts); unset, no basemap. */
  mapStyleUrl: process.env.NEXT_PUBLIC_MAP_STYLE_URL ?? "",
};

export function isSupabaseConfigured(): boolean {
  return Boolean(publicEnv.supabaseUrl && publicEnv.supabaseAnonKey);
}
