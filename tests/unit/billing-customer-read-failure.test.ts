// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Checkout looks up the member's Stripe customer and creates one only when there is none. A lookup that failed (no
 * answer within the read deadline, a network error, a 5xx) was read as "no customer": a new Stripe customer was created
 * and the member's mapping replaced, which after the idempotency key's 24 hours leaves their existing customer (and any
 * subscription on it) behind. A failed lookup now stops the checkout before anything is created or written.
 */
const customersCreate = vi.fn(async () => ({ id: "cus_new" }));
const sessionsCreate = vi.fn(async () => ({ url: "https://checkout.stripe.com/c/pay/cs_new" }));
vi.mock("stripe", () => ({
  default: class {
    prices = {
      retrieve: async (id: string) => {
        const year = id.includes("year");
        return { id, unit_amount: year ? 14999 : 2499, currency: "usd", recurring: { interval: year ? "year" : "month" }, active: true };
      },
    };
    customers = { create: customersCreate };
    subscriptions = { list: async () => ({ data: [] }) };
    checkout = { sessions: { list: async () => ({ data: [] }), expire: vi.fn(), create: sessionsCreate } };
  },
}));
vi.mock("@/server/env", () => ({
  isServiceRoleConfigured: () => true,
  serverEnv: { stripeSecretKey: "sk_test_x", stripePricePro: "price_pro_month", stripePriceProYearly: "price_pro_year", stripePricePlus: "", stripePricePlusYearly: "", stripeLegacyPricesPro: [], stripeLegacyPricesPlus: [] },
  publicEnv: { siteUrl: "http://localhost:3000" },
}));
vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "http://localhost:3000" } }));
let lookup: { data: unknown; error: unknown; status: number } = { data: null, error: null, status: 200 };
const upsert = vi.fn(async () => ({ error: null }));
vi.mock("@/lib/supabase/server", () => ({
  getServiceSupabase: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => lookup }) }), upsert }),
  }),
}));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/server/services/webhook-events", () => ({ claimWebhookEvent: vi.fn(), processClaimedEvent: vi.fn() }));
vi.mock("@/server/services/sandbox-testers", () => ({ sandboxPurchasesAllowed: vi.fn(async () => false) }));

beforeEach(() => {
  vi.resetModules();
  customersCreate.mockClear();
  sessionsCreate.mockClear();
  upsert.mockClear();
});

describe("checkout when the member's Stripe customer can't be looked up", () => {
  const failures: [string, { error: unknown; status: number }][] = [
    ["no answer (the read deadline)", { error: { message: "AbortError: The database read took longer than 8000 ms", details: "", hint: "", code: "" }, status: 0 }],
    ["a 5xx", { error: { message: "Service Unavailable", code: "PGRST000" }, status: 503 }],
  ];
  for (const [what, failure] of failures) {
    it(`${what}: no new Stripe customer, no change to the mapping, no checkout`, async () => {
      lookup = { data: null, ...failure };
      const { createCheckoutSession } = await import("@/server/services/billing");
      await expect(createCheckoutSession("u1", "a@example.test", "pro", "month")).rejects.toBeTruthy();
      expect(customersCreate).not.toHaveBeenCalled();
      expect(upsert).not.toHaveBeenCalled();
      expect(sessionsCreate).not.toHaveBeenCalled();
    });
  }

  it("unchanged when there really is no customer yet: one is created and mapped", async () => {
    lookup = { data: null, error: null, status: 200 };
    const { createCheckoutSession } = await import("@/server/services/billing");
    await expect(createCheckoutSession("u1", "a@example.test", "pro", "month")).resolves.toContain("checkout.stripe.com");
    expect(customersCreate).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith({ user_id: "u1", stripe_customer_id: "cus_new" }, { onConflict: "user_id" });
  });
});
