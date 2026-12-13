import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Production payment guards (src/server/env.ts, src/server/test-overrides.ts, the Stripe webhook route and
 * src/server/services/store-billing.ts). No network: Stripe is replaced by a recorder and RevenueCat is never called.
 *
 * - A production deployment uses only a live Stripe key that the owner approved; a test-mode key there is ignored, so
 *   checkout and the webhook behave as unconfigured. The webhook also ignores test-mode events on production.
 * - Local test stand-ins for Stripe and RevenueCat are ignored on production (the real services are used).
 * - The RevenueCat webhook's Authorization value must be at least 32 characters; a shorter one leaves the webhook off.
 */

const PRODUCTION_SIGNALS: Record<string, string>[] = [{ NGF_DEPLOYMENT: "production" }, { VERCEL_ENV: "production" }, { NGF_DEPLOYMENT: "prod" }];

function stub(vars: Record<string, string>) {
  for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v);
}

async function loadEnv() {
  vi.resetModules();
  return import("@/server/env");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.doUnmock("stripe");
  vi.doUnmock("@/server/env");
  vi.doUnmock("@/server/services/billing");
  vi.doUnmock("@/server/services/webhook-events");
  vi.doUnmock("@/server/log");
  vi.resetModules();
});

describe("Stripe test-mode keys on a production deployment", () => {
  it.each(PRODUCTION_SIGNALS.flatMap((signal) => ["sk_test_123", "rk_test_123"].map((key) => [signal, key] as const)))(
    "%o ignores the test key %s, so checkout and the webhook stay off",
    async (signal, key) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      stub({ ...signal, STRIPE_SECRET_KEY: key, STRIPE_PRICE_PRO: "price_pro", STRIPE_WEBHOOK_SECRET: "whsec_123", STRIPE_LIVE_APPROVED: "" });
      const env = await loadEnv();
      expect(env.serverEnv.stripeSecretKey).toBe("");
      expect(env.isStripeConfigured()).toBe(false);
      expect(env.isStripeWebhookConfigured()).toBe(false);
      // Says why, without printing the key.
      const logged = warn.mock.calls.flat().map(String).join(" ");
      expect(logged).toMatch(/test-mode Stripe key/i);
      expect(logged).not.toContain(key);
    },
  );

  it("a staging or development deployment still uses a test key", async () => {
    for (const deployment of ["staging", "preview", "development", "test"]) {
      stub({ NGF_DEPLOYMENT: deployment, STRIPE_SECRET_KEY: "sk_test_123", STRIPE_PRICE_PRO: "price_pro", STRIPE_LIVE_APPROVED: "" });
      const env = await loadEnv();
      expect(env.serverEnv.stripeSecretKey).toBe("sk_test_123");
      expect(env.isStripeConfigured()).toBe(true);
    }
  });

  it("production with an approved live key keeps it; production with an unapproved live key stays off", async () => {
    stub({ NGF_DEPLOYMENT: "production", STRIPE_SECRET_KEY: "sk_live_123", STRIPE_LIVE_APPROVED: "true" });
    expect((await loadEnv()).serverEnv.stripeSecretKey).toBe("sk_live_123");
    stub({ NGF_DEPLOYMENT: "production", STRIPE_SECRET_KEY: "sk_live_123", STRIPE_LIVE_APPROVED: "" });
    expect((await loadEnv()).serverEnv.stripeSecretKey).toBe("");
  });
});

describe("Stripe webhook: test-mode events on a production deployment", () => {
  const handleStripeEvent = vi.fn(async () => "processed" as const);

  async function postEvent(livemode: boolean) {
    vi.resetModules();
    handleStripeEvent.mockClear();
    // The key is a test key as far as the route can tell: this checks the route's own guard, independent of env.ts.
    vi.doMock("@/server/env", () => ({
      isLiveStripeKey: (k: string) => /^(sk|rk)_live_/.test(k),
      isServiceRoleConfigured: () => true,
      isStripeWebhookConfigured: () => true,
      serverEnv: { stripeSecretKey: "sk_test_route", stripeWebhookSecret: "whsec_route" },
    }));
    vi.doMock("@/server/services/billing", () => ({
      getStripe: () => ({ webhooks: { constructEvent: () => ({ id: "evt_1", type: "checkout.session.completed", livemode, data: { object: {} } }) } }),
      handleStripeEvent,
    }));
    vi.doMock("@/server/services/webhook-events", () => ({ webhookErrorCode: () => "x" }));
    vi.doMock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
    const { POST } = await import("@/app/api/stripe/webhook/route");
    const { NextRequest } = await import("next/server");
    return POST(new NextRequest("http://localhost/api/stripe/webhook", { method: "POST", body: "{}", headers: { "stripe-signature": "t=1,v1=x" } }));
  }

  it("ignores a livemode=false event on production (acknowledged, never processed)", async () => {
    vi.stubEnv("NGF_DEPLOYMENT", "production");
    const res = await postEvent(false);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ received: true, ignored: "mode" });
    expect(handleStripeEvent).not.toHaveBeenCalled();
  });

  it("still processes a test-mode event on staging", async () => {
    vi.stubEnv("NGF_DEPLOYMENT", "staging");
    const res = await postEvent(false);
    expect(res.status).toBe(200);
    expect(handleStripeEvent).toHaveBeenCalledTimes(1);
  });
});

describe("local Stripe and RevenueCat stand-ins are ignored on a production deployment", () => {
  it("RevenueCat: a loopback REVENUECAT_API_BASE_URL is ignored on production, honoured on staging", async () => {
    stub({ NGF_DEPLOYMENT: "production", REVENUECAT_API_BASE_URL: "http://127.0.0.1:8787" });
    expect((await loadEnv()).serverEnv.revenueCatApiBaseUrl).toBe("https://api.revenuecat.com");
    stub({ NGF_DEPLOYMENT: "", VERCEL_ENV: "production", REVENUECAT_API_BASE_URL: "http://localhost:8787" });
    expect((await loadEnv()).serverEnv.revenueCatApiBaseUrl).toBe("https://api.revenuecat.com");
    stub({ NGF_DEPLOYMENT: "staging", VERCEL_ENV: "", REVENUECAT_API_BASE_URL: "http://127.0.0.1:8787" });
    expect((await loadEnv()).serverEnv.revenueCatApiBaseUrl).toBe("http://127.0.0.1:8787");
  });

  async function stripeOptions(vars: Record<string, string>) {
    vi.resetModules();
    const made: Record<string, unknown>[] = [];
    vi.doMock("stripe", () => ({
      default: class {
        constructor(_key: string, opts: Record<string, unknown>) {
          made.push(opts);
        }
      },
    }));
    stub(vars);
    const { getStripe } = await import("@/server/services/billing");
    getStripe();
    expect(made).toHaveLength(1);
    return made[0]!;
  }

  it("Stripe: a loopback STRIPE_API_BASE_URL is ignored on production, honoured on staging", async () => {
    const prod = await stripeOptions({ STRIPE_SECRET_KEY: "sk_live_123", STRIPE_LIVE_APPROVED: "true", STRIPE_API_BASE_URL: "http://localhost:12111" });
    expect(prod.host).toBeUndefined();
    expect(prod.port).toBeUndefined();
    expect(prod.protocol).toBeUndefined();
    const staging = await stripeOptions({ NGF_DEPLOYMENT: "staging", STRIPE_SECRET_KEY: "sk_test_123", STRIPE_LIVE_APPROVED: "", STRIPE_API_BASE_URL: "http://127.0.0.1:4613" });
    expect(staging).toMatchObject({ host: "127.0.0.1", port: 4613, protocol: "http" });
  });
});

describe("RevenueCat webhook Authorization value strength", () => {
  const LONG = "Bearer " + "a1b2c3d4".repeat(5); // 40 characters after "Bearer "

  it.each(["Q7%", "Bearer tiny-value-77", "Bearer " + "z".repeat(31), "z".repeat(31)])("refuses a value shorter than 32 characters (%s): the webhook stays off", async (short) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    stub({ REVENUECAT_SECRET_API_KEY: "sk_rc_123", REVENUECAT_WEBHOOK_AUTH: short });
    const env = await loadEnv();
    expect(env.serverEnv.revenueCatWebhookAuth).toBe("");
    expect(env.isRevenueCatWebhookConfigured()).toBe(false);
    const logged = warn.mock.calls.flat().map(String).join(" ");
    expect(logged).toMatch(/REVENUECAT_WEBHOOK_AUTH/);
    expect(logged).toMatch(/32/);
    expect(logged).not.toContain(short);
    const { webhookAuthorized } = await import("@/server/services/store-billing");
    expect(webhookAuthorized(short)).toBe(false);
  });

  it("accepts a value of 32 or more characters (with or without a Bearer prefix) and checks it exactly", async () => {
    for (const value of [LONG, "z".repeat(32), "Bearer " + "q".repeat(32)]) {
      stub({ REVENUECAT_SECRET_API_KEY: "sk_rc_123", REVENUECAT_WEBHOOK_AUTH: value });
      const env = await loadEnv();
      expect(env.isRevenueCatWebhookConfigured()).toBe(true);
      const { webhookAuthorized } = await import("@/server/services/store-billing");
      expect(webhookAuthorized(value)).toBe(true);
      expect(webhookAuthorized(value + "x")).toBe(false);
      expect(webhookAuthorized(null)).toBe(false);
    }
  });

  it("the shared minimum check is exported for the webhook and documented in .env.example", async () => {
    const { revenueCatWebhookAuthStrongEnough } = await loadEnv();
    expect(revenueCatWebhookAuthStrongEnough("Bearer " + "k".repeat(32))).toBe(true);
    expect(revenueCatWebhookAuthStrongEnough("Bearer " + "k".repeat(31))).toBe(false);
    expect(revenueCatWebhookAuthStrongEnough("")).toBe(false);
    const { readFileSync } = await import("node:fs");
    const example = readFileSync("./.env.example", "utf8");
    const block = example.slice(Math.max(0, example.indexOf("REVENUECAT_WEBHOOK_AUTH=") - 600), example.indexOf("REVENUECAT_WEBHOOK_AUTH=") + 30);
    expect(block).toMatch(/32/);
    expect(block).toMatch(/openssl rand -hex 32/);
  });
});
