import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * SEC-23: the Android FileProvider shares only the folders the app needs. Its one user is Capacitor's web view, which
 * puts a camera photo for <input type="file" capture> in the app's own Pictures folder (or, without external storage,
 * the cache) and hands the camera app a one-time URI for it. The old `external-path "."` covered all shared storage.
 */
const FILE_PATHS = "android/app/src/main/res/xml/file_paths.xml";
const MANIFEST = "android/app/src/main/AndroidManifest.xml";
const CHROME_CLIENT = "node_modules/@capacitor/android/capacitor/src/main/java/com/getcapacitor/BridgeWebChromeClient.java";

const parse = (path: string) => {
  const doc = new DOMParser().parseFromString(readFileSync(path, "utf8"), "application/xml");
  expect(doc.getElementsByTagName("parsererror"), `${path} is well-formed XML`).toHaveLength(0);
  return doc;
};

describe("Android FileProvider paths (SEC-23)", () => {
  const root = parse(FILE_PATHS).documentElement;
  const entries = Array.from(root.children).map((e) => ({ tag: e.tagName, name: e.getAttribute("name"), path: e.getAttribute("path") }));

  it("shares exactly the app's own Pictures folder and its cache, nothing else", () => {
    expect(root.tagName).toBe("paths");
    expect(entries).toEqual([
      { tag: "external-files-path", name: "my_images", path: "Pictures/" },
      { tag: "cache-path", name: "my_cache_images", path: "." },
    ]);
  });

  it("never shares shared storage, the device root or other apps' media", () => {
    for (const broad of ["external-path", "root-path", "external-media-path", "files-path"]) {
      expect(entries.map((e) => e.tag), broad).not.toContain(broad);
    }
    // No entry climbs out of its folder.
    for (const e of entries) expect(e.path ?? "", e.tag).not.toMatch(/\.\./);
  });

  it("the provider stays private: not exported, per-URI grants only, and it uses this file", () => {
    const provider = Array.from(parse(MANIFEST).getElementsByTagName("provider")).find((p) => p.getAttribute("android:name") === "androidx.core.content.FileProvider");
    expect(provider).toBeDefined();
    expect(provider!.getAttribute("android:exported")).toBe("false");
    expect(provider!.getAttribute("android:grantUriPermissions")).toBe("true");
    expect(provider!.getAttribute("android:authorities")).toBe("${applicationId}.fileprovider");
    const meta = Array.from(provider!.getElementsByTagName("meta-data")).find((m) => m.getAttribute("android:name") === "android.support.FILE_PROVIDER_PATHS");
    expect(meta?.getAttribute("android:resource")).toBe("@xml/file_paths");
  });

  it("still covers where Capacitor writes the camera photo (fails if a Capacitor update moves it)", () => {
    const java = readFileSync(CHROME_CLIENT, "utf8");
    // The photo file: the app's external files dir, Pictures subfolder (matches external-files-path "Pictures/").
    expect(java).toMatch(/getExternalFilesDir\(Environment\.DIRECTORY_PICTURES\)/);
    expect(java).toMatch(/File\.createTempFile\(imageFileName, "\.jpg", storageDir\)/);
    // Handed out under this app's provider authority.
    expect(java).toMatch(/getPackageName\(\) \+ "\.fileprovider"/);
  });
});
