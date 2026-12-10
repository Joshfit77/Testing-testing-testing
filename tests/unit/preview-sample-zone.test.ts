import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The preview's browser checks run as the sample member, with the browser in that member's saved time zone
 * (SAMPLE_MEMBER_ZONE in e2e/screen-checks.ts explains why: in another zone Home refreshes itself at some hours of the
 * day, and the checks then pass or fail by the hour they run at). These tests keep the two in step.
 */
const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

describe("the preview's browser checks use the sample member's time zone", () => {
  const zone = /export const SAMPLE_MEMBER_ZONE = "([^"]+)";/.exec(read("e2e/screen-checks.ts"))?.[1];

  it("is the zone the sample member is saved with", () => {
    const saved = /^const TZ = "([^"]+)";$/m.exec(read("src/server/demo-seed.ts"))?.[1];
    expect(saved).toBeTruthy();
    expect(zone).toBe(saved);
  });

  it.each(["e2e/preview-tour.spec.ts", "e2e/preview-a11y.spec.ts", "e2e/preview-screens.spec.ts", "e2e/demo.spec.ts"])("%s gives the browser that zone", (spec) => {
    expect(read(spec)).toContain("test.use({ timezoneId: SAMPLE_MEMBER_ZONE });");
  });
});
