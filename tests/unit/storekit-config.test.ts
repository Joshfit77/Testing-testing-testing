import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The StoreKit configuration file Xcode uses for local purchase testing must offer exactly what the store will: the
 * Pro All Access products the server recognises by default, at the approved prices, with no trial or offer.
 */
const config = JSON.parse(readFileSync("ios/App/NarrowGateFitness.storekit", "utf8"));
const billingSource = readFileSync("src/server/services/store-billing.ts", "utf8");

describe("StoreKit configuration file", () => {
  const groups = config.subscriptionGroups as { name: string; subscriptions: Record<string, unknown>[] }[];
  const subs = groups.flatMap((g) => g.subscriptions);

  it("has one group with the two Pro All Access subscriptions at the approved prices", () => {
    expect(groups).toHaveLength(1);
    const byId = Object.fromEntries(subs.map((s) => [s.productID as string, s]));
    expect(Object.keys(byId).sort()).toEqual(["ngf_pro_monthly", "ngf_pro_yearly"]);
    expect(byId.ngf_pro_monthly).toMatchObject({ displayPrice: "24.99", recurringSubscriptionPeriod: "P1M", type: "RecurringSubscription", groupNumber: 1 });
    expect(byId.ngf_pro_yearly).toMatchObject({ displayPrice: "149.99", recurringSubscriptionPeriod: "P1Y", type: "RecurringSubscription", groupNumber: 1 });
  });

  it("offers no trial, discount or other product", () => {
    for (const s of subs) {
      expect(s.introductoryOffer).toBeNull();
      expect(s.adHocOffers).toEqual([]);
      expect(s.codeOffers).toEqual([]);
    }
    expect(config.products).toEqual([]);
    expect(config.nonRenewingSubscriptions).toEqual([]);
  });

  it("uses the product ids the server recognises by default", () => {
    for (const s of subs) expect(billingSource).toContain(s.productID as string);
  });

  it("carries no team or app identifiers", () => {
    expect(config.settings._developerTeamID).toBe("");
    expect(config.settings._applicationInternalID).toBe("");
  });
});
