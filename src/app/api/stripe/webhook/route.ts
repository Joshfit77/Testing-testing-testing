import { NextResponse, type NextRequest } from "next/server";
import { getStripe, handleStripeEvent } from "@/server/services/billing";
import { isLiveStripeKey, isServiceRoleConfigured, isStripeWebhookConfigured, serverEnv } from "@/server/env";
import { isProductionDeployment } from "@/lib/deployment";
import { logError } from "@/server/log";
import { readCapped } from "@/server/read-capped";
import { webhookErrorCode } from "@/server/services/webhook-events";

export const dynamic = "force-dynamic";

/** Stripe's event payloads are a few kilobytes; anything far larger isn't a genuine event. */
const MAX_BODY_BYTES = 512 * 1024;

/**
 * Stripe webhook. The signature is verified against the raw body before anything is processed. Answers:
 *   200 — processed now, or already processed before (duplicate delivery);
 *   409 — another delivery of the same event is being processed right now (Stripe retries later);
 *   400 — missing or invalid signature, or a malformed body; 413 — too large;
 *   500 — processing failed and was recorded; Stripe retries. Error bodies never carry details.
 */
export async function POST(request: NextRequest) {
  if (!isStripeWebhookConfigured() || !isServiceRoleConfigured()) {
    return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  }
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing signature" }, { status: 400 });
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return NextResponse.json({ error: "Too large" }, { status: 413 });
  // Read in chunks and stopped at the cap, so a chunked body with no content-length can't be held in memory in full.
  const body = await readCapped(request, MAX_BODY_BYTES);
  if (body === null) return NextResponse.json({ error: "Too large" }, { status: 413 });
  let event;
  try {
    event = getStripe().webhooks.constructEvent(body, signature, serverEnv.stripeWebhookSecret);
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }
  if (!event || typeof event.id !== "string" || typeof event.type !== "string" || !event.data?.object) {
    return NextResponse.json({ error: "Invalid event" }, { status: 400 });
  }
  // A test-mode event must never change anything on a live-key deployment, nor a live event on a test one (a webhook
  // endpoint pointed at the wrong deployment, or a shared signing secret). Acknowledged so Stripe stops retrying, logged,
  // and ignored. A production deployment only ever acts on live-mode events (env.ts also refuses a test key there).
  const wrongMode = typeof event.livemode === "boolean" && event.livemode !== isLiveStripeKey(serverEnv.stripeSecretKey);
  if (wrongMode || (isProductionDeployment() && event.livemode !== true)) {
    logError("stripe.webhook_mode_mismatch", new Error("event mode doesn't match the configured key"), { type: event.type, livemode: event.livemode });
    return NextResponse.json({ received: true, ignored: "mode" });
  }
  try {
    const outcome = await handleStripeEvent(event);
    if (outcome === "busy") return NextResponse.json({ error: "Event is being processed" }, { status: 409, headers: { "Retry-After": "60" } });
    return NextResponse.json({ received: true, duplicate: outcome === "duplicate" });
  } catch (err) {
    logError("stripe.webhook", err, { type: event.type, code: webhookErrorCode(err) });
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
