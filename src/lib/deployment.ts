/**
 * Whether this deployment serves real members or real money (SEC-09, NEW-PROD).
 *
 * Three signals, any one of which is enough:
 * - NGF_DEPLOYMENT, the explicit setting that works on any host. "production" is production; so is any value this
 *   code does not recognise (a typo such as "prod" or "Production " must never turn production's safeguards off).
 *   Only "staging", "preview", "development" and "test" (or unset) are not.
 * - VERCEL_ENV=production (Vercel sets it on its production deployment).
 * - STRIPE_LIVE_APPROVED=true (approved for real charges).
 *
 * Production refuses demo mode, local test stand-ins and the free-purchase sandbox shortcut, and keeps sign-in rate
 * limits at their real level. Pure (no imports), so the middleware's edge runtime can use it too.
 */
const NON_PRODUCTION = new Set(["staging", "preview", "development", "test"]);

export function declaredDeployment(env: Record<string, string | undefined> = process.env): string | null {
  const raw = env.NGF_DEPLOYMENT;
  if (raw === undefined || raw.trim() === "") return null;
  const v = raw.trim().toLowerCase();
  return NON_PRODUCTION.has(v) ? v : "production";
}

export function isProductionDeployment(env: Record<string, string | undefined> = process.env): boolean {
  return declaredDeployment(env) === "production" || env.VERCEL_ENV === "production" || env.STRIPE_LIVE_APPROVED === "true";
}
