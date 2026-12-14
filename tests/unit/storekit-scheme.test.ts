// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The shared Xcode scheme (ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme) lets anyone with a Mac test
 * purchases locally with ios/App/NarrowGateFitness.storekit, without setting it up by hand. It must build exactly the
 * app target the CI jobs build with `-scheme App`, use the StoreKit file only when Xcode runs the app (never for an
 * archive), keep the StoreKit file out of the app bundle, and switch nothing on: payments stay off in the app's
 * configuration, which this scheme does not touch.
 */
const SCHEME = "ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme";
const STOREKIT = "ios/App/NarrowGateFitness.storekit";
const scheme = existsSync(SCHEME) ? readFileSync(SCHEME, "utf8") : "";
const pbxproj = readFileSync("ios/App/App.xcodeproj/project.pbxproj", "utf8");

/** The text of one scheme action, e.g. <LaunchAction ...>...</LaunchAction>. */
const action = (name: string) => scheme.match(new RegExp(`<${name}\\b[\\s\\S]*?</${name}>`))?.[0] ?? "";
const attr = (block: string, name: string) => block.match(new RegExp(`\\b${name} = "([^"]*)"`))?.[1];

describe("shared Xcode scheme with the StoreKit configuration", () => {
  it("exists and is well-formed XML", () => {
    expect(scheme, `${SCHEME} is missing`).not.toBe("");
    expect(scheme.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<Scheme')).toBe(true);
    // Every element that opens is closed, in order (the scheme has no self-closing elements).
    const stack: string[] = [];
    for (const m of scheme.matchAll(/<(\/?)([A-Za-z]+)\b[^>]*?>/g)) {
      if (m[0].startsWith("<?")) continue;
      if (m[1]) expect(stack.pop(), `</${m[2]}>`).toBe(m[2]);
      else stack.push(m[2]!);
    }
    expect(stack).toEqual([]);
    for (const a of ["BuildAction", "TestAction", "LaunchAction", "ProfileAction", "AnalyzeAction", "ArchiveAction"]) expect(action(a), a).not.toBe("");
  });

  it("builds the app target of the project, as the CI jobs' -scheme App expects", () => {
    const target = pbxproj.match(/(\w{24}) \/\* App \*\/ = \{\s*isa = PBXNativeTarget;[\s\S]*?productReference = \w{24} \/\* (\S+) \*\//);
    expect(target, "the App target in project.pbxproj").not.toBeNull();
    const refs = [...scheme.matchAll(/<BuildableReference[\s\S]*?>/g)].map((m) => m[0]);
    expect(refs.length).toBe(3); // build, run, profile
    for (const ref of refs) {
      expect(attr(ref, "BlueprintIdentifier")).toBe(target![1]);
      expect(attr(ref, "BuildableName")).toBe(target![2]);
      expect(attr(ref, "BlueprintName")).toBe("App");
      expect(attr(ref, "ReferencedContainer")).toBe("container:App.xcodeproj");
    }
    const ios = readFileSync(".github/workflows/ios.yml", "utf8");
    const schemes = [...ios.matchAll(/-project ios\/App\/App\.xcodeproj[^\n]*?-scheme (\S+)/g)].map((m) => m[1]);
    expect(schemes.length).toBeGreaterThan(0);
    for (const s of schemes) expect(`${s}.xcscheme`).toBe(path.basename(SCHEME));
  });

  it("runs from Xcode with the StoreKit file, in Debug; profiles and archives in Release without it", () => {
    const launch = action("LaunchAction");
    expect(attr(launch, "buildConfiguration")).toBe("Debug");
    const id = launch.match(/<StoreKitConfigurationFileReference\s+identifier = "([^"]+)">/)?.[1];
    expect(id, "StoreKit configuration in the Run action").toBeDefined();
    // Xcode resolves the path from the project's xcshareddata folder.
    expect(path.resolve(path.dirname(path.dirname(SCHEME)), id!)).toBe(path.resolve(STOREKIT));
    expect(existsSync(STOREKIT)).toBe(true);
    expect(scheme.match(/StoreKitConfigurationFileReference/g)?.length).toBe(2); // one element, opened and closed
    expect(attr(action("ArchiveAction"), "buildConfiguration")).toBe("Release");
    expect(attr(action("ProfileAction"), "buildConfiguration")).toBe("Release");
    for (const a of ["ArchiveAction", "ProfileAction", "TestAction", "BuildAction"]) expect(action(a), a).not.toContain("StoreKit");
  });

  it("keeps the StoreKit file out of the app and switches nothing on", () => {
    // Not a resource of the app target, so it never ships in a TestFlight or App Store build.
    expect(pbxproj).not.toContain("NarrowGateFitness.storekit");
    // No launch arguments or environment variables: the scheme cannot turn payments (or anything else) on.
    expect(scheme).not.toMatch(/EnvironmentVariables|CommandLineArguments|EnvironmentBuildable/);
    // The file still describes only the approved products and prices (also checked in storekit-config.test.ts).
    const config = JSON.parse(readFileSync(STOREKIT, "utf8")) as { subscriptionGroups: { subscriptions: { productID: string; displayPrice: string }[] }[] };
    const prices = Object.fromEntries(config.subscriptionGroups.flatMap((g) => g.subscriptions).map((s) => [s.productID, s.displayPrice]));
    expect(prices).toEqual({ ngf_pro_monthly: "24.99", ngf_pro_yearly: "149.99" });
  });
});
