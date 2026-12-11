import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { SAMPLE_MEMBER_ZONE } from "./screen-checks";

/**
 * App Store screenshots of the real app in demo mode (sample data only), at the iPhone sizes App Store Connect asks
 * for (docs/app-store/SCREENSHOTS.md). Opt-in only: it is skipped unless E2E_STORE_SCREENSHOTS=1, and it needs a demo
 * server (`npm run demo`) with every AI feature switched off. Run it through scripts/ux/store-screenshots.sh, which
 * checks those conditions and cleans up afterwards.
 *
 * Nothing here is a mock-up: each picture is the app's own screen, drawn by the browser at the device's pixel size,
 * with the demo-only bar hidden. No screen with an AI feature is captured, and a picture whose visible text mentions
 * AI is refused, so a store screenshot can never advertise a feature members can't use at launch.
 *
 * Output: scripts/ux/out/store-screenshots/<size>/NN-name.png (git-ignored), or E2E_STORE_SCREENSHOTS_DIR.
 */
test.skip(process.env.E2E_STORE_SCREENSHOTS !== "1", "opt-in: run scripts/ux/store-screenshots.sh (E2E_STORE_SCREENSHOTS=1 with a demo server)");
test.describe.configure({ mode: "serial" });

interface StoreSize {
  /** Folder name and the label in SCREENSHOTS.md. */
  name: string;
  /** CSS pixels; times `scale` gives the required pixel size. */
  viewport: { width: number; height: number };
  scale: number;
  /** The exact pixel size the picture must have. */
  pixels: { width: number; height: number };
  userAgent: string;
}

/** The native shells append this token (capacitor.config.ts), so the server renders the screens as the iOS app sees them. */
const APP_TOKEN = "NarrowGateApp";
const IPHONE_UA = `Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 ${APP_TOKEN}`;
const IPAD_UA = `Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 ${APP_TOKEN}`;

/**
 * Sizes, checked against docs/app-store/SCREENSHOTS.md. Apple's current list must be confirmed before uploading
 * (App Store Connect Help, "Screenshot specifications"); change only these numbers if it moved.
 */
const STORE_SIZES: StoreSize[] = [
  { name: "iphone-6.9in", viewport: { width: 440, height: 956 }, scale: 3, pixels: { width: 1320, height: 2868 }, userAgent: IPHONE_UA },
  { name: "iphone-6.5in", viewport: { width: 428, height: 926 }, scale: 3, pixels: { width: 1284, height: 2778 }, userAgent: IPHONE_UA },
  // Needed only while the app also supports iPad (TARGETED_DEVICE_FAMILY "1,2"); opt-in with E2E_STORE_IPAD=1.
  ...(process.env.E2E_STORE_IPAD === "1"
    ? [{ name: "ipad-13in", viewport: { width: 1032, height: 1376 }, scale: 2, pixels: { width: 2064, height: 2752 }, userAgent: IPAD_UA }]
    : []),
];

/**
 * The screens, in the order they appear on the store page (at most 10 per size). All are features a member has at
 * launch with AI off; the Pro ones are labelled as Pro in the listing. No AI Coach, Biblical AI, Meal photo, label
 * reading or Friends screen is in this list, on purpose.
 */
const STORE_SCREENS: { name: string; address: string }[] = [
  { name: "home", address: "/home" },
  { name: "train", address: "/train" },
  { name: "exercise-demonstration", address: "/train/exercises/back-squat" },
  { name: "programs", address: "/train/programs" },
  { name: "nutrition", address: "/nutrition" },
  { name: "run", address: "/run" },
  { name: "sleep", address: "/progress/sleep" },
  { name: "faith", address: "/faith" },
  { name: "bible-reader", address: "/faith/bible/john/3" },
  { name: "badges", address: "/progress/badges" },
];

/**
 * Visible wording that would advertise an AI feature (close to AI_PROMISE in src/lib/domain/membership.ts). "AI" is
 * matched in capitals only, so the city of Ai in a Bible passage is not mistaken for it.
 */
const AI_WORDING = /\bAI\b|\bA\.I\.|[Aa]rtificial [Ii]ntelligence|[Cc]hatbot/;

/** Width and height from a PNG's header, so every picture is checked against the size the store requires. */
function pngSize(png: Buffer): { width: number; height: number } {
  if (png.length < 24 || png.toString("ascii", 1, 4) !== "PNG") throw new Error("not a PNG");
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

const outRoot = process.env.E2E_STORE_SCREENSHOTS_DIR ?? path.join("scripts", "ux", "out", "store-screenshots");

/** Hides the demo-only bar (sample-data notice, Free/Pro switch, preview version): it is not part of the member's app. */
const HIDE_DEMO_UI = `[data-testid="demo-bar"]{display:none!important}`;

async function enterDemo(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("demo-entry")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Explore with sample data" }).click();
  await page.waitForURL(/\/home/, { timeout: 30_000 });
  // The sample member starts on Pro; make sure, so every screen shows what a Pro member sees.
  const pro = page.getByTestId("demo-plan-pro");
  if ((await pro.getAttribute("aria-pressed")) !== "true") await pro.click();
  await expect(pro).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: "Demo membership" })).toHaveAttribute("aria-busy", "false");
}

for (const size of STORE_SIZES) {
  test.describe(`store screenshots at ${size.name} (${size.pixels.width}x${size.pixels.height})`, () => {
    test.use({
      viewport: size.viewport,
      deviceScaleFactor: size.scale,
      isMobile: true,
      hasTouch: true,
      userAgent: size.userAgent,
      timezoneId: SAMPLE_MEMBER_ZONE,
      locale: "en-US",
      contextOptions: { reducedMotion: "reduce" },
    });

    test("captures every store screen with sample data and no AI", async ({ page }) => {
      test.setTimeout(300_000);
      const dir = path.join(outRoot, size.name);
      mkdirSync(dir, { recursive: true });

      // Enter the demo first, with the demo bar showing: the Free/Pro switch lives inside it, and a hidden switch can be
      // neither found by its role nor clicked. Only then hide the bar, for every later navigation (the captures).
      await enterDemo(page);
      await page.addInitScript((css) => {
        const add = () => {
          const style = document.createElement("style");
          style.textContent = css;
          document.head.append(style);
        };
        if (document.head) add();
        else document.addEventListener("DOMContentLoaded", add);
      }, HIDE_DEMO_UI);

      const problems: string[] = [];
      const written: string[] = [];
      let n = 0;
      for (const screen of STORE_SCREENS) {
        n += 1;
        await page.goto(screen.address, { waitUntil: "load" });
        await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
        await page.waitForTimeout(800); // fonts, map tiles and entrance transitions settle
        // The bar must be gone from the picture; if the style did not apply, say so instead of capturing it.
        if (await page.getByTestId("demo-bar").isVisible()) {
          problems.push(`${screen.address}: the demo bar is still visible`);
          continue;
        }
        const at = new URL(page.url()).pathname;
        if (at !== screen.address) {
          problems.push(`${screen.address}: ended on ${at}`);
          continue;
        }
        if (await page.getByText("Something went wrong").count()) {
          problems.push(`${screen.address}: shows the error page`);
          continue;
        }
        const text = await page.locator("body").innerText();
        const ai = text.match(AI_WORDING);
        if (ai) {
          // Refused, not written: switch every AI feature off on the demo server and run again.
          problems.push(`${screen.address}: visible text mentions AI ("${ai[0]}"); is AI switched off on the demo server?`);
          continue;
        }
        const file = path.join(dir, `${String(n).padStart(2, "0")}-${screen.name}.png`);
        const png = await page.screenshot({ fullPage: false, animations: "disabled" });
        const got = pngSize(png);
        if (got.width !== size.pixels.width || got.height !== size.pixels.height) {
          problems.push(`${screen.address}: picture is ${got.width}x${got.height}, expected ${size.pixels.width}x${size.pixels.height}`);
          continue;
        }
        writeFileSync(file, png);
        written.push(path.basename(file));
      }
      writeFileSync(
        path.join(dir, "capture.json"),
        `${JSON.stringify({ size: size.name, pixels: size.pixels, capturedAt: new Date().toISOString(), sampleData: "demo mode (scripts/demo/seed-demo.ts)", written, problems }, null, 2)}\n`,
      );
      expect(problems, problems.join("\n")).toEqual([]);
    });
  });
}
