import "server-only";
import type { User } from "@supabase/supabase-js";
import { demoModeOn } from "@/lib/demo/mode";

/**
 * Demo mode: a private, isolated preview of the real app for the owner to click through.
 *
 * It is switched on only by the server environment (`DEMO_MODE=true`) of a deployment that uses its own throwaway
 * Supabase project (or the local stack), seeded by `scripts/demo/seed-demo.ts`. In demo mode:
 *   - payments are off: Stripe and RevenueCat keys are ignored (src/server/env.ts), so nothing can be charged;
 *   - demo accounts are marked in `app_metadata.demo`, which only the service role can set (members can't edit it);
 *   - a demo account can switch itself between Free and Pro through a server-held entitlement (source `admin`);
 *   - AI replies come from the scripted stand-in (src/lib/demo/simulated-ai.ts), in-process; the deployment's AI key is
 *     ignored. The one exception is the founder's own account in the private preview once the founder has added the
 *     preview's own key there (src/lib/demo/preview-live-ai.ts; answerSourceFor in src/server/services/ai-live-testers.ts).
 * Nothing here exists in a deployment without DEMO_MODE=true: every demo action and route checks it first. It is also
 * refused on a production or real-money deployment even when DEMO_MODE=true is set (src/lib/demo/mode.ts).
 */
export function isDemoMode(): boolean {
  return demoModeOn();
}

/** A demo account: marked by the server when the seed script or "Try onboarding" created it. */
export function isDemoUser(user: Pick<User, "app_metadata"> | null | undefined): boolean {
  return Boolean(user && (user.app_metadata as Record<string, unknown> | undefined)?.demo === true);
}

/** The seeded demo account's sign-in (server-only; set by the seed script's output, never committed). */
export function demoAccount(): { email: string; password: string } | null {
  const email = process.env.DEMO_ACCOUNT_EMAIL ?? "";
  const password = process.env.DEMO_ACCOUNT_PASSWORD ?? "";
  return isDemoMode() && email && password ? { email, password } : null;
}

/**
 * In demo mode AI replies are simulated by a script and no AI provider is called, except for the founder's own account
 * while live AI is switched on in the private preview: per account, ask answerSourceFor (ai-live-testers.ts).
 */
export function demoAiSimulated(): boolean {
  return isDemoMode();
}

/**
 * The separate demo administrator's sign-in (server-only; written by the seed script when DEMO_ADMIN_ACCOUNT=on, never
 * committed). Demo servers only. Signing in with it is only the first step: every admin screen and the database still
 * require the authenticator code (requireAdmin, migration 085).
 */
export function demoAdminAccount(): { email: string; password: string } | null {
  const email = process.env.DEMO_ADMIN_EMAIL ?? "";
  const password = process.env.DEMO_ADMIN_PASSWORD ?? "";
  return isDemoMode() && email && password ? { email, password } : null;
}
