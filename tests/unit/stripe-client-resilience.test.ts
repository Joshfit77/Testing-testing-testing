// @vitest-environment node
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A Stripe that accepts connections but never answers used to hold the billing screen and "Manage billing" for about
 * four minutes: the Stripe library's own default is 80 seconds per attempt and two retries. The app's Stripe client
 * now gives up after 10 seconds per attempt with one retry, so a hung Stripe costs a page about 20 seconds at most and
 * the screen shows its "couldn't be read" state instead. The two Pro price reads are shared by every visitor who asks
 * while they are in flight (each visitor used to start their own), and a failed read is kept for 30 seconds rather than
 * the ten minutes a successful one is kept, so the screen recovers soon after Stripe does. Payments stay switched off:
 * nothing here charges anyone, and every request goes to a local stand-in.
 */
vi.mock("server-only", () => ({}));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

let server: Server;
let mode: "hang" | "price" | "error" = "price";
const hits: string[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    hits.push(req.url ?? "");
    if (mode === "hang") return; // accepts the connection, never answers
    const id = decodeURIComponent((req.url ?? "").split("/").pop() ?? "");
    setTimeout(() => {
      res.setHeader("content-type", "application/json");
      if (mode === "error") {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: { type: "invalid_request_error", message: "No such price" } }));
        return;
      }
      const year = id.includes("year");
      res.end(JSON.stringify({ id, object: "price", active: true, currency: "usd", unit_amount: year ? 14999 : 2499, recurring: { interval: year ? "year" : "month", interval_count: 1, usage_type: "licensed" } }));
    }, 50);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((ok) => server.close(() => ok()));
});

beforeEach(() => {
  hits.length = 0;
  mode = "price";
  vi.resetModules();
  vi.stubEnv("DEMO_MODE", "");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholder_for_a_local_stand_in");
  vi.stubEnv("STRIPE_PRICE_PRO", "price_local_month");
  vi.stubEnv("STRIPE_PRICE_PRO_YEARLY", "price_local_year");
  vi.stubEnv("STRIPE_API_BASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const billing = () => import("@/server/services/billing");

describe("the app's Stripe client", () => {
  it("is set to 10 seconds per attempt and at most one retry", async () => {
    const stripe = (await billing()).getStripe() as unknown as { getApiField(k: string): unknown; getMaxNetworkRetries(): number };
    expect(stripe.getApiField("timeout")).toBe(10_000);
    expect(stripe.getMaxNetworkRetries()).toBe(1);
  });

  it("against a Stripe that never answers, gives up within about 20 seconds after two attempts", async () => {
    mode = "hang";
    const { getStripe } = await billing();
    const started = Date.now();
    const err = await getStripe().prices.retrieve("price_never_answered").then(
      () => null,
      (e: unknown) => e as { type?: string },
    );
    const took = Date.now() - started;
    expect(err?.type).toBe("StripeConnectionError");
    expect(hits).toHaveLength(2);
    expect(took).toBeLessThan(25_000);
  }, 60_000);
});

describe("the Pro prices read from Stripe", () => {
  it("visitors who ask at the same time share one read of each price", async () => {
    const { stripeProPrices } = await billing();
    const all = await Promise.all([stripeProPrices(), stripeProPrices(), stripeProPrices()]);
    expect(hits.sort()).toEqual(["/v1/prices/price_local_month", "/v1/prices/price_local_year"]);
    for (const prices of all) {
      expect(prices.month?.unitAmount).toBe(2499);
      expect(prices.year?.unitAmount).toBe(14999);
    }
  });

  it("a failed read is kept for 30 seconds, then read again; a good read is kept for ten minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = new Date("2026-12-13T12:00:00Z").getTime();
    vi.setSystemTime(t0);
    const { stripeProPrices } = await billing();

    mode = "error";
    expect(await stripeProPrices()).toEqual({ month: null, year: null });
    expect(hits).toHaveLength(2);

    mode = "price";
    vi.setSystemTime(t0 + 29_000);
    expect(await stripeProPrices()).toEqual({ month: null, year: null });
    expect(hits).toHaveLength(2);

    vi.setSystemTime(t0 + 31_000);
    expect((await stripeProPrices()).month?.unitAmount).toBe(2499);
    expect(hits).toHaveLength(4);

    vi.setSystemTime(t0 + 31_000 + 9 * 60_000);
    expect((await stripeProPrices()).year?.unitAmount).toBe(14999);
    expect(hits).toHaveLength(4);

    vi.setSystemTime(t0 + 31_000 + 10 * 60_000 + 1_000);
    await stripeProPrices();
    expect(hits).toHaveLength(6);
  });
});
