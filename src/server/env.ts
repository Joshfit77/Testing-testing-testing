import "server-only";
import { demoModeOn, demoModeRefused } from "@/lib/demo/mode";
import { previewLiveAiKey } from "@/lib/demo/preview-live-ai";
import { isProductionDeployment, localStandIn } from "@/server/test-overrides";

if (demoModeRefused()) {
  console.warn("DEMO_MODE=true is ignored: this is a production or live-payments deployment (src/lib/demo/mode.ts).");
}

function listEnv(raw: string | undefined): string[] {
  return (raw ?? "").split(",").map((v) => v.trim()).filter(Boolean);
}

/**
 * Live Stripe keys stay switched off until the owner approves real charges with STRIPE_LIVE_APPROVED=true; until
 * then checkout and the webhook behave as unconfigured, so a test or TestFlight deployment can't take real money.
 * Test keys (sk_test_ / rk_test_) work on staging, preview and development deployments only: a production deployment
 * (src/lib/deployment.ts) ignores them, because Stripe's test cards would otherwise unlock Pro there for free.
 */
/** True for a live-mode Stripe key (secret or restricted); test keys start sk_test_ / rk_test_. */
export const isLiveStripeKey = (key: string) => /^(sk|rk)_live_/.test(key);

/**
 * A production deployment (Vercel production, NGF_DEPLOYMENT=production, or approved for real Stripe charges) is
 * production: there, blanket acceptance of free sandbox / Test Store purchases is ignored (anyone with a TestFlight
 * build could otherwise get Pro), and so is a Stripe test-mode key. Individual App Review and TestFlight accounts use
 * the per-account sandbox tester list (migration 052) instead.
 */
const realMoneyDeployment = isProductionDeployment();

function stripeSecretKey(raw: string | undefined): string {
  // A demo deployment (DEMO_MODE=true) never takes payments, whatever keys it was given.
  if (demoModeOn()) return "";
  const key = raw ?? "";
  if (!key) return "";
  if (!isLiveStripeKey(key)) {
    if (!realMoneyDeployment) return key;
    // The key itself is never printed.
    console.warn("STRIPE_SECRET_KEY is a test-mode Stripe key and is ignored on a production deployment; web checkout and the Stripe webhook stay off.");
    return "";
  }
  return process.env.STRIPE_LIVE_APPROVED === "true" ? key : "";
}

/**
 * The RevenueCat webhook's Authorization value must be at least this long, not counting a leading "Bearer ", so it
 * can't be guessed (generate it with `openssl rand -hex 32`). A shorter value leaves the webhook switched off.
 */
export const REVENUECAT_WEBHOOK_AUTH_MIN_CHARS = 32;

export function revenueCatWebhookAuthStrongEnough(value: string): boolean {
  return value.replace(/^bearer\s+/i, "").trim().length >= REVENUECAT_WEBHOOK_AUTH_MIN_CHARS;
}

/** Store-billing secrets are ignored in a demo deployment, so in-app purchases can't run there either. */
function storeSecret(raw: string | undefined): string {
  return demoModeOn() ? "" : (raw ?? "");
}

function revenueCatWebhookAuth(raw: string | undefined): string {
  const value = storeSecret(raw);
  if (!value || revenueCatWebhookAuthStrongEnough(value)) return value;
  // The value itself is never printed.
  console.warn(`REVENUECAT_WEBHOOK_AUTH is shorter than ${REVENUECAT_WEBHOOK_AUTH_MIN_CHARS} characters (not counting "Bearer ") and is ignored; the RevenueCat webhook stays off. Generate one with: openssl rand -hex 32`);
  return "";
}

/** Server-only secrets. Never import this module from client components. */
export const serverEnv = {
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  // Bearer secret for scheduled jobs (billing reconciliation). Unset: those endpoints refuse every call.
  cronSecret: process.env.CRON_SECRET ?? "",
  // A demo deployment never calls the AI provider, so its key is ignored there (see src/server/demo.ts).
  anthropicApiKey: demoModeOn() ? "" : (process.env.ANTHROPIC_API_KEY ?? ""),
  stripeSecretKey: stripeSecretKey(process.env.STRIPE_SECRET_KEY),
  stripeWebhookSecret: storeSecret(process.env.STRIPE_WEBHOOK_SECRET),
  /** Pro All Access: $24.99 a month and $149.99 a year (APPROVED_PRO_PRICE_CENTS; the only prices sold to new customers). */
  stripePricePro: process.env.STRIPE_PRICE_PRO ?? "",
  stripePriceProYearly: process.env.STRIPE_PRICE_PRO_YEARLY ?? "",
  /** Plus prices existing Plus subscriptions are on. Plus isn't sold any more; these only map renewals to Plus. */
  stripePricePlus: process.env.STRIPE_PRICE_PLUS ?? "",
  stripePricePlusYearly: process.env.STRIPE_PRICE_PLUS_YEARLY ?? "",
  /**
   * Earlier Stripe prices that existing subscriptions may still be on (comma-separated). When new prices are
   * created, move the old IDs here so renewals of existing subscriptions keep mapping to the right plan.
   */
  stripeLegacyPricesPlus: listEnv(process.env.STRIPE_PRICE_PLUS_LEGACY),
  stripeLegacyPricesPro: listEnv(process.env.STRIPE_PRICE_PRO_LEGACY),
  usdaApiKey: process.env.USDA_FDC_API_KEY ?? "",
  /** RevenueCat (App Store / Google Play). The secret key reads customers server-side; never send it to the app. */
  revenueCatSecretKey: storeSecret(process.env.REVENUECAT_SECRET_API_KEY),
  /** The exact Authorization header value set for the webhook in the RevenueCat dashboard ("" when under 32 characters). */
  revenueCatWebhookAuth: revenueCatWebhookAuth(process.env.REVENUECAT_WEBHOOK_AUTH),
  // A local stand-in in tests only (never on production); any other host is ignored so the secret key only ever goes
  // to RevenueCat.
  revenueCatApiBaseUrl: localStandIn(process.env.REVENUECAT_API_BASE_URL) ?? "https://api.revenuecat.com",
  revenueCatEntitlementPlus: process.env.REVENUECAT_ENTITLEMENT_PLUS || "plus",
  revenueCatEntitlementPro: process.env.REVENUECAT_ENTITLEMENT_PRO || "pro",
  /** Count purchases made with RevenueCat's Test Store (development builds only). Never enable in production. */
  revenueCatAllowTestStore: !realMoneyDeployment && process.env.REVENUECAT_ALLOW_TEST_STORE === "true",
  /** Count App Store / Play sandbox purchases (TestFlight and internal-testing builds). Never enable in production. */
  revenueCatAllowSandbox: !realMoneyDeployment && process.env.REVENUECAT_ALLOW_SANDBOX === "true",
  /** Public SDK keys for the native apps (safe to expose; they can't read or change other customers). */
  revenueCatPublicKeyIos: process.env.REVENUECAT_PUBLIC_KEY_IOS ?? "",
  revenueCatPublicKeyAndroid: process.env.REVENUECAT_PUBLIC_KEY_ANDROID ?? "",
};

/**
 * The private preview's own AI provider key (a GitHub Codespaces secret), only while live AI is switched on for the
 * founder's account there (src/lib/demo/preview-live-ai.ts); "" everywhere else. Read when asked, never at build time.
 */
export const previewAnthropicApiKey = () => previewLiveAiKey(process.env);

/** In demo mode AI features run against the scripted stand-in, so they count as configured. */
export const isAiConfigured = () => Boolean(serverEnv.anthropicApiKey) || demoModeOn();
/** Web checkout needs the secret key and the Pro All Access monthly price (Plus is no longer sold). */
export const isStripeConfigured = () => Boolean(serverEnv.stripeSecretKey && serverEnv.stripePricePro);
/** The Pro All Access yearly Stripe price is configured. */
export const isYearlyBillingConfigured = () => Boolean(isStripeConfigured() && serverEnv.stripePriceProYearly);
export const isStripeWebhookConfigured = () => Boolean(serverEnv.stripeSecretKey && serverEnv.stripeWebhookSecret);
export const isServiceRoleConfigured = () => Boolean(serverEnv.supabaseServiceRoleKey);
export const isRevenueCatConfigured = () => Boolean(serverEnv.revenueCatSecretKey);
export const isRevenueCatWebhookConfigured = () => Boolean(serverEnv.revenueCatSecretKey && serverEnv.revenueCatWebhookAuth);
export const isFoodSearchConfigured = () => Boolean(serverEnv.usdaApiKey);
