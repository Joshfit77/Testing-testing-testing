import { describe, expect, it } from "vitest";
import { declaredDeployment, isProductionDeployment } from "@/lib/deployment";
import { demoModeOn, demoModeRefused } from "@/lib/demo/mode";

/** SEC-09 / NEW-PROD: an explicit production setting that works on any host, and that fails safe on a typo. */
describe("NGF_DEPLOYMENT", () => {
  it("only the four known non-production names (or unset) are not production", () => {
    for (const v of [undefined, "", "  "]) expect(isProductionDeployment({ NGF_DEPLOYMENT: v }), String(v)).toBe(false);
    for (const v of ["staging", "preview", "development", "test", " Staging "]) {
      expect(isProductionDeployment({ NGF_DEPLOYMENT: v }), v).toBe(false);
      expect(declaredDeployment({ NGF_DEPLOYMENT: v })).toBe(v.trim().toLowerCase());
    }
  });
  it("production, and anything unrecognised, is production", () => {
    for (const v of ["production", "Production ", "prod", "live", "prodution"]) {
      expect(isProductionDeployment({ NGF_DEPLOYMENT: v }), v).toBe(true);
      expect(declaredDeployment({ NGF_DEPLOYMENT: v })).toBe("production");
    }
  });
  it("the older signals still count on their own", () => {
    expect(isProductionDeployment({ VERCEL_ENV: "production" })).toBe(true);
    expect(isProductionDeployment({ STRIPE_LIVE_APPROVED: "true" })).toBe(true);
    expect(isProductionDeployment({ VERCEL_ENV: "preview", NGF_DEPLOYMENT: "staging" })).toBe(false);
  });
  it("demo mode is refused on a host declared production, even outside Vercel", () => {
    expect(demoModeOn({ DEMO_MODE: "true", NGF_DEPLOYMENT: "production" })).toBe(false);
    expect(demoModeRefused({ DEMO_MODE: "true", NGF_DEPLOYMENT: "production" })).toBe(true);
    expect(demoModeOn({ DEMO_MODE: "true", NGF_DEPLOYMENT: "preview" })).toBe(true);
  });
});
