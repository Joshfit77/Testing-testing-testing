import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The Stripe webhook, the RevenueCat webhook and the browser error report each cap their request body while reading
 * it (src/server/read-capped.ts), so a chunked body with no content-length is stopped at the cap instead of being held
 * in memory in full. The error report also applies its per-address limit before it reads anything.
 */

const CHUNK = 64 * 1024;
const TOTAL = 8 * 1024 * 1024; // far over every cap here

/** A body of `total` bytes in 64 KiB chunks with no content-length; counts what the route actually pulled. */
function chunkedBody(total = TOTAL) {
  const stats = { pulled: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      if (stats.pulled >= total) return c.close();
      stats.pulled += CHUNK;
      c.enqueue(new Uint8Array(CHUNK).fill(120));
    },
    cancel() {
      stats.cancelled = true;
    },
  });
  return { stream, stats };
}

async function request(url: string, body: ReadableStream<Uint8Array>, headers: Record<string, string>) {
  const { NextRequest } = await import("next/server");
  return new NextRequest(url, { method: "POST", body, headers, duplex: "half" } as ConstructorParameters<typeof NextRequest>[1]);
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.doUnmock("@/server/env");
  vi.doUnmock("@/server/services/billing");
  vi.doUnmock("@/server/services/store-billing");
  vi.doUnmock("@/server/services/webhook-events");
  vi.doUnmock("@/server/rate-limit");
  vi.doUnmock("@/server/log");
});

describe("Stripe webhook body cap", () => {
  it("stops reading a chunked body past 512 KiB and answers 413 without verifying it", async () => {
    vi.resetModules();
    const constructEvent = vi.fn();
    vi.doMock("@/server/env", () => ({
      isLiveStripeKey: () => false,
      isServiceRoleConfigured: () => true,
      isStripeWebhookConfigured: () => true,
      serverEnv: { stripeSecretKey: "sk_test_cap", stripeWebhookSecret: "whsec_cap" },
    }));
    vi.doMock("@/server/services/billing", () => ({ getStripe: () => ({ webhooks: { constructEvent } }), handleStripeEvent: vi.fn() }));
    vi.doMock("@/server/services/webhook-events", () => ({ webhookErrorCode: () => "x" }));
    vi.doMock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
    const { POST } = await import("@/app/api/stripe/webhook/route");
    const { stream, stats } = chunkedBody();
    const res = await POST(await request("http://localhost/api/stripe/webhook", stream, { "stripe-signature": "x" }));
    expect(res.status).toBe(413);
    expect(stats.pulled).toBeLessThanOrEqual(512 * 1024 + 4 * CHUNK);
    expect(stats.cancelled).toBe(true);
    expect(constructEvent).not.toHaveBeenCalled();
  });
});

describe("RevenueCat webhook body cap", () => {
  it("stops reading a chunked body past 256 KB and answers 413", async () => {
    vi.resetModules();
    const handleRevenueCatEvent = vi.fn();
    vi.doMock("@/server/env", () => ({ isRevenueCatWebhookConfigured: () => true, isServiceRoleConfigured: () => true, serverEnv: {} }));
    vi.doMock("@/server/services/store-billing", () => ({ webhookAuthorized: (h: string | null) => h === "Bearer right", handleRevenueCatEvent }));
    vi.doMock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
    const { POST } = await import("@/app/api/revenuecat/webhook/route");
    const { stream, stats } = chunkedBody();
    const res = await POST(await request("http://localhost/api/revenuecat/webhook", stream, { authorization: "Bearer right" }));
    expect(res.status).toBe(413);
    expect(stats.pulled).toBeLessThanOrEqual(256_000 + 4 * CHUNK);
    expect(stats.cancelled).toBe(true);
    expect(handleRevenueCatEvent).not.toHaveBeenCalled();
  });
});

describe("browser error reports", () => {
  const limiter = { ok: true, calls: 0 };
  const logError = vi.fn();

  async function load() {
    vi.resetModules();
    vi.stubEnv("ERROR_REPORTING", "on");
    limiter.calls = 0;
    logError.mockClear();
    vi.doMock("@/server/rate-limit", () => ({
      clientIp: async () => "203.0.113.9",
      hashKey: (s: string) => `h:${s}`,
      rateLimit: async () => {
        limiter.calls += 1;
        return { ok: limiter.ok };
      },
    }));
    vi.doMock("@/server/log", () => ({ logError, logInfo: vi.fn() }));
    return (await import("@/app/api/client-errors/route")).POST;
  }

  it("stops reading a chunked report past 4 KB", async () => {
    limiter.ok = true;
    const POST = await load();
    const { stream, stats } = chunkedBody();
    const res = await POST(await request("http://localhost/api/client-errors", stream, { "content-type": "application/json" }));
    expect(res.status).toBe(204);
    expect(stats.pulled).toBeLessThanOrEqual(4 * CHUNK);
    expect(stats.cancelled).toBe(true);
    expect(logError).not.toHaveBeenCalled();
  });

  it("a rate-limited address has its report refused before any of the body is read", async () => {
    limiter.ok = false;
    const POST = await load();
    const { stream, stats } = chunkedBody();
    const res = await POST(await request("http://localhost/api/client-errors", stream, { "content-type": "application/json" }));
    expect(res.status).toBe(204);
    expect(limiter.calls).toBe(1);
    expect(stats.pulled).toBeLessThanOrEqual(CHUNK); // at most what the stream itself buffers ahead
    expect(logError).not.toHaveBeenCalled();
  });

  it("a normal report under the cap is still logged", async () => {
    limiter.ok = true;
    const POST = await load();
    const { NextRequest } = await import("next/server");
    const body = JSON.stringify({ kind: "error", name: "TypeError", message: "x is undefined", path: "/home" });
    const res = await POST(new NextRequest("http://localhost/api/client-errors", { method: "POST", body }));
    expect(res.status).toBe(204);
    expect(logError).toHaveBeenCalledTimes(1);
  });
});
