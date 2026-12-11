import { isProductionDeployment } from "@/lib/deployment";

/**
 * Whether this server runs the interactive demo (sample accounts, a Free/Pro switch, scripted AI, payments off).
 *
 * It needs DEMO_MODE=true, and it is refused on any deployment that serves real members or real money, whatever its
 * environment says: one declared as production (NGF_DEPLOYMENT, which works on any host), Vercel's production
 * environment (VERCEL_ENV=production) or a deployment approved for live Stripe charges (STRIPE_LIVE_APPROVED=true). There, a stray DEMO_MODE would otherwise open demo sign-ups and the Pro switch
 * to the public, switch real members' AI to the script and stop the payment webhooks. The demo's own hosting (a
 * protected Vercel preview, or a computer running `npm run demo`) is neither, so it is unaffected.
 */
export function demoModeOn(env: Record<string, string | undefined> = process.env): boolean {
  if (env.DEMO_MODE !== "true") return false;
  if (isProductionDeployment(env)) return false;
  return true;
}

/** DEMO_MODE=true was set where it isn't allowed (so it is being ignored). */
export function demoModeRefused(env: Record<string, string | undefined> = process.env): boolean {
  return env.DEMO_MODE === "true" && !demoModeOn(env);
}

/**
 * A password for an account the demo creates itself ("Start as a new member"). The suffix keeps every one inside the
 * sign-in policy (a lower-case letter, an upper-case letter and a digit each): a random string alone has no digit about
 * once in two hundred times, and the account then couldn't be created ("Couldn't start a new demo account").
 */
export function demoPassword(random: string): string {
  return `${random}aZ9`;
}

/**
 * Set when a demo visitor signs out: they are at the sign-in screen on purpose (to try "Start as a new member" or
 * Create account). The private preview's front door otherwise sends every signed-out arrival straight to the sample
 * member's Home; the demo entry clears it. scripts/preview/front-door.mjs uses the same name.
 */
export const DEMO_FLOWS_COOKIE = "ngf_preview_flows";
