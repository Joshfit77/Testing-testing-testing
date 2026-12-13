import { execFileSync } from "node:child_process";

/**
 * The iOS privacy manifest and purpose strings must declare what the app collects. Prayer and faith journals and
 * Biblical AI questions are religious-belief data (Apple's Sensitive Info); client error reports, when switched on
 * (ERROR_REPORTING=on), are crash data (not linked to the member: no account id is sent); and the camera is also used
 * for meal and label photos that are sent to the AI provider for analysis (behind their own permission and switch).
 * Parsed with Python's plistlib (as scripts/ios-verify/check-archive.py reads the built app), so the files stay valid.
 */
const parsePlist = (file: string): unknown =>
  JSON.parse(execFileSync("python3", ["-I", "-c", "import json, plistlib, sys; print(json.dumps(plistlib.load(open(sys.argv[1], 'rb'))))", file], { encoding: "utf8" }));
type Entry = { NSPrivacyCollectedDataType: string; NSPrivacyCollectedDataTypeLinked: boolean; NSPrivacyCollectedDataTypeTracking: boolean; NSPrivacyCollectedDataTypePurposes: string[] };
const manifest = parsePlist("ios/App/App/PrivacyInfo.xcprivacy") as { NSPrivacyTracking: boolean; NSPrivacyCollectedDataTypes: Entry[] };
const info = parsePlist("ios/App/App/Info.plist") as Record<string, unknown>;
const entry = (kind: string) => manifest.NSPrivacyCollectedDataTypes.find((t) => t.NSPrivacyCollectedDataType === `NSPrivacyCollectedDataType${kind}`);

describe("iOS privacy declarations", () => {
  it("declares religious-belief data as Sensitive Info, linked to the member, for app functionality, not tracking", () => {
    expect(entry("SensitiveInfo")).toEqual({
      NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypeSensitiveInfo",
      NSPrivacyCollectedDataTypeLinked: true,
      NSPrivacyCollectedDataTypeTracking: false,
      NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"],
    });
  });

  it("declares crash data (client error reports), not linked, not tracking", () => {
    expect(entry("CrashData")).toMatchObject({ NSPrivacyCollectedDataTypeLinked: false, NSPrivacyCollectedDataTypeTracking: false });
  });

  it("keeps every earlier declaration and no tracking", () => {
    expect(manifest.NSPrivacyTracking).toBe(false);
    for (const k of ["Health", "Fitness", "PreciseLocation", "PhotosorVideos", "EmailAddress", "Name", "UserID", "PurchaseHistory", "ProductInteraction", "OtherUserContent"]) expect(entry(k)).toBeTruthy();
    for (const t of manifest.NSPrivacyCollectedDataTypes) expect(t.NSPrivacyCollectedDataTypeTracking).toBe(false);
  });

  it("the camera purpose string says meal and label photos are sent to the AI provider for analysis", () => {
    const why = String(info.NSCameraUsageDescription);
    expect(why).toMatch(/meal/i);
    expect(why).toMatch(/label/i);
    expect(why).toMatch(/AI/);
    expect(why).toMatch(/sent to our AI provider/);
    // The barcode, progress and Body Scan uses are still named.
    for (const use of [/barcodes/, /progress/, /Body Scan/]) expect(why).toMatch(use);
  });
});
