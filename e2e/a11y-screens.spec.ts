import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Cookie, type Page } from "@playwright/test";
import { completeOnboarding, signUpAndConfirm, uniqueEmail } from "./helpers";
import { problems } from "./screen-checks";

/**
 * Accessibility checks of the main member screens at phone size (E-28a), run in CI with the rest of the browser suite
 * (.github/workflows/ci.yml, job "browser"). What each check means, and every known violation listed below with its
 * tracking note: docs/ACCESSIBILITY_CHECKS.md.
 *
 * 1. axe-core (WCAG 2.0 and 2.1, levels A and AA) on each screen.
 * 2. Text at 200%: the root font size doubled (what a browser's text-only zoom does). Nothing scrolls sideways and no
 *    primary (gold) button is pushed off the screen or has its label spill out of it.
 * 3. Reflow at 320 CSS pixels wide (WCAG 1.4.10): nothing scrolls sideways, no crash screen, nothing stuck under the
 *    tab bar (the same checks as the phone sweep, e2e/screen-checks.ts).
 * 4. Keyboard focus is visible on every tab of the main navigation.
 *
 * A known violation is listed here explicitly (screen, rule, the element it is on, why, and its tracking id); rules are
 * never switched off globally. A listed violation that no longer happens is reported as a note on the test, so the
 * entry can be removed.
 */

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

interface Screen {
  name: string;
  path: string;
  /** Checked signed out (the sign-in screen); every other screen is checked as a signed-in Free member. */
  signedOut?: boolean;
}

const SCREENS: Screen[] = [
  { name: "sign-in", path: "/login", signedOut: true },
  { name: "home", path: "/home" },
  { name: "training hub", path: "/train" },
  { name: "nutrition", path: "/nutrition" },
  { name: "faith", path: "/faith" },
  { name: "progress", path: "/progress" },
  { name: "profile", path: "/profile" },
  { name: "membership", path: "/profile/billing" },
  { name: "Bible reader", path: "/faith/bible/john/3" },
  { name: "settings", path: "/profile/preferences" },
];

interface Known {
  /** Screen name from SCREENS, or "*" for every screen. */
  screen: string;
  /** axe rule id, or for the layout checks "text-200" / "reflow-320". */
  rule: string;
  /** Matches the axe target selector (or the layout finding's text). */
  target: RegExp;
  reason: string;
  /** The row in docs/ACCESSIBILITY_CHECKS.md ("Known violations"). */
  tracking: string;
}

/**
 * Every violation that exists today and is accepted for now. Keep in step with docs/ACCESSIBILITY_CHECKS.md. Empty:
 * A11Y-K1, K2 and K3 (long button labels running past the button at 200% text) were fixed in the app components by
 * letting those buttons wrap (round 16); that fix still needs this spec to pass in a browser run.
 */
const KNOWN: Known[] = [];

const known = (screen: string, rule: string, text: string) =>
  KNOWN.find((k) => (k.screen === "*" || k.screen === screen) && k.rule === rule && k.target.test(text));

/** The computed styles a focus indicator can be drawn with. */
interface FocusStyle {
  outlineStyle: string;
  outlineWidth: string;
  outlineColor: string;
  outlineOffset: string;
  boxShadow: string;
}

/** Alpha of a computed CSS colour (rgb/rgba, or the "/ alpha" form of oklch(), lab(), color() and others). */
function colourAlpha(colour: string): number {
  const c = colour.trim().toLowerCase();
  if (c === "" || c === "transparent") return 0;
  const slash = c.match(/\/\s*([\d.]+)(%?)\s*\)\s*$/);
  if (slash) return parseFloat(slash[1] ?? "1") / (slash[2] ? 100 : 1);
  const rgba = c.match(/^rgba\(\s*[^,]+,[^,]+,[^,]+,\s*([\d.]+)(%?)\s*\)$/);
  if (rgba) return parseFloat(rgba[1] ?? "1") / (rgba[2] ? 100 : 1);
  return 1;
}

/** A visible outline as a comparable string, or "" when none would be painted (no style, under 1px, or transparent). */
function visibleOutline(s: FocusStyle): string {
  if (s.outlineStyle === "none" || s.outlineStyle === "hidden" || !(parseFloat(s.outlineWidth) >= 1)) return "";
  if (colourAlpha(s.outlineColor) <= 0) return "";
  return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`;
}

/**
 * The painted shadows as a comparable string: shadows with a transparent colour, or with no offset, blur or spread
 * (Tailwind's ring-0 / ring-transparent placeholders), are left out, since they draw nothing.
 */
function visibleShadows(boxShadow: string): string {
  if (!boxShadow || boxShadow === "none") return "";
  const shadows: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < boxShadow.length; i++) {
    const ch = boxShadow[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      shadows.push(boxShadow.slice(start, i));
      start = i + 1;
    }
  }
  shadows.push(boxShadow.slice(start));
  return shadows
    .map((sh) => sh.trim())
    .filter((sh) => {
      const colour = sh.match(/(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)/i)?.[0] ?? (/\btransparent\b/i.test(sh) ? "transparent" : "");
      if (colour && colourAlpha(colour) <= 0) return false;
      const lengths = sh.replace(colour, " ").match(/-?[\d.]+px/g) ?? [];
      return lengths.some((l) => parseFloat(l) !== 0);
    })
    .join(", ");
}

/**
 * Whether keyboard focus adds an indicator a sighted keyboard user can see: a visible outline, or a visible shadow
 * ring, that is not already there when the element is not focused (a permanent shadow or outline does not count).
 */
function focusIndicatorShown(unfocused: FocusStyle, focused: FocusStyle): boolean {
  const outline = visibleOutline(focused);
  const ring = visibleShadows(focused.boxShadow);
  return (outline !== "" && outline !== visibleOutline(unfocused)) || (ring !== "" && ring !== visibleShadows(unfocused.boxShadow));
}

let memberCookies: Cookie[] = [];

test.describe("accessibility of the main member screens (phone size)", () => {
  test.beforeAll(async ({ browser }, testInfo) => {
    testInfo.setTimeout(180_000);
    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL, storageState } = testInfo.project.use;
    const context = await browser.newContext({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL, storageState });
    const page = await context.newPage();
    await signUpAndConfirm(page, uniqueEmail("a11y"));
    await completeOnboarding(page);
    memberCookies = await context.cookies();
    await context.close();
  });

  /** Opens a screen as its check needs it (signed out or in), with motion reduced so colours are read as painted. */
  async function open(page: Page, screen: Screen) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (screen.signedOut) await page.context().clearCookies();
    else if (!(await page.context().cookies()).some((c) => c.name.includes("auth"))) await page.context().addCookies(memberCookies);
    const res = await page.goto(screen.path);
    expect(res?.status() ?? 0, `${screen.name}: HTTP status`).toBeLessThan(400);
    if (!screen.signedOut) expect(new URL(page.url()).pathname, `${screen.name}: stayed signed in`).toBe(screen.path);
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => null);
    await page.waitForTimeout(300);
  }

  function noteStale(found: Set<string>, rules: string[]) {
    for (const k of KNOWN.filter((x) => rules.includes(x.rule))) {
      if (!found.has(k.tracking)) test.info().annotations.push({ type: "known violation no longer seen", description: `${k.tracking}: ${k.screen} ${k.rule} ${k.target}` });
    }
  }

  test("axe finds no WCAG 2.1 A or AA violations beyond the listed known ones", async ({ page }) => {
    test.setTimeout(300_000);
    const found: string[] = [];
    const seenKnown = new Set<string>();
    for (const screen of SCREENS) {
      await open(page, screen);
      const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      // Not a vacuous pass: axe ran its rules against real content on this screen.
      expect(result.passes.length, `${screen.name}: axe rules that ran and passed`).toBeGreaterThan(5);
      for (const v of result.violations) {
        for (const node of v.nodes) {
          const target = node.target.join(" ");
          const k = known(screen.name, v.id, target);
          if (k) seenKnown.add(k.tracking);
          else found.push(`${screen.name} (${screen.path}): ${v.id} [${v.impact}] on ${target}: ${node.failureSummary?.split("\n").slice(0, 2).join(" ") ?? v.help}`);
        }
      }
    }
    noteStale(seenKnown, [...new Set(KNOWN.map((k) => k.rule))].filter((r) => r !== "text-200" && r !== "reflow-320"));
    expect(found, found.join("\n")).toEqual([]);
  });

  test("text at 200%: nothing scrolls sideways and no primary button is cut off", async ({ page }) => {
    test.setTimeout(300_000);
    const found: string[] = [];
    const seenKnown = new Set<string>();
    for (const screen of SCREENS) {
      await open(page, screen);
      await page.evaluate(() => document.documentElement.style.setProperty("font-size", "200%", "important"));
      const issues = await page.evaluate(async () => {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const out: string[] = [];
        const vw = window.innerWidth;
        const label = (el: Element) => `${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
        const scroll = document.documentElement.scrollWidth;
        if (scroll > vw + 1) {
          const leaves = [...document.querySelectorAll("body *")]
            .filter((el) => el.getBoundingClientRect().right > vw + 0.5 && getComputedStyle(el).position !== "fixed")
            .filter((el) => ![...el.children].some((c) => c.getBoundingClientRect().right > vw + 0.5))
            .slice(0, 3)
            .map((el) => `${label(el)} → ${Math.round(el.getBoundingClientRect().right)} px`);
          out.push(`page is ${scroll} px wide in a ${vw} px window: ${leaves.join("; ")}`);
        }
        // Primary buttons: the gold buttons (Button's default variant, and links styled as one).
        const primaries = [...document.querySelectorAll("main .bg-gold-gradient, form .bg-gold-gradient")].filter((el) => {
          if (!(el instanceof HTMLElement) || !el.matches("button, a, [role=button], input[type=submit]")) return false;
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && !el.closest("details:not([open]) > :not(summary), [aria-hidden=true], [role=dialog]");
        }) as HTMLElement[];
        for (const el of primaries) {
          const r = el.getBoundingClientRect();
          if (r.left < -1 || r.right > vw + 1) out.push(`primary button off the screen: ${label(el)} spans ${Math.round(r.left)}–${Math.round(r.right)} px`);
          else if (el.scrollWidth > el.clientWidth + 1) out.push(`primary button label cut off or spilling out: ${label(el)} (${el.scrollWidth} px of text in ${el.clientWidth} px)`);
        }
        return out;
      });
      for (const issue of issues) {
        const k = known(screen.name, "text-200", issue);
        if (k) seenKnown.add(k.tracking);
        else found.push(`${screen.name} (${screen.path}): ${issue}`);
      }
    }
    noteStale(seenKnown, ["text-200"]);
    expect(found, found.join("\n")).toEqual([]);
  });

  test("reflow at 320 CSS pixels: nothing scrolls sideways, nothing hidden under the tab bar", async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 320, height: 568 });
    const found: string[] = [];
    const seenKnown = new Set<string>();
    for (const screen of SCREENS) {
      await open(page, screen);
      for (const issue of await problems(page, 320)) {
        const k = known(screen.name, "reflow-320", issue);
        if (k) seenKnown.add(k.tracking);
        else found.push(`${screen.name} (${screen.path}): ${issue}`);
      }
    }
    noteStale(seenKnown, ["reflow-320"]);
    expect(found, found.join("\n")).toEqual([]);
  });

  test("keyboard focus is visible on every tab of the main navigation", async ({ page }) => {
    await open(page, SCREENS.find((s) => s.name === "home")!);
    const nav = page.locator('nav[aria-label="Main sections"]').filter({ visible: true });
    await expect(nav).toHaveCount(1);
    const tabs = nav.getByRole("link");
    const count = await tabs.count();
    expect(count).toBe(5);

    // Tab from the top of the page until the first tab of the bar has focus (keyboard focus, so :focus-visible applies).
    await page.locator("body").focus();
    // Each tab's look before any of them has focus, so the indicator is judged by what focus adds.
    const unfocused: FocusStyle[] = [];
    for (let i = 0; i < count; i++) {
      unfocused.push(
        await tabs.nth(i).evaluate((el) => {
          if (el === document.activeElement) (el as HTMLElement).blur();
          // The end state, not mid-transition: the tabs fade their colours (transition-colors includes outline-color).
          for (const anim of el.getAnimations()) anim.finish();
          const s = getComputedStyle(el);
          return { outlineStyle: s.outlineStyle, outlineWidth: s.outlineWidth, outlineColor: s.outlineColor, outlineOffset: s.outlineOffset, boxShadow: s.boxShadow };
        }),
      );
    }
    let reached = false;
    for (let i = 0; i < 120 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = await tabs.first().evaluate((el) => el === document.activeElement);
    }
    expect(reached, "the first navigation tab can be reached with the Tab key").toBe(true);

    const missing: string[] = [];
    for (let i = 0; i < count; i++) {
      const tab = tabs.nth(i);
      if (i > 0) await page.keyboard.press("Tab");
      const state = await tab.evaluate((el) => {
        // Read what is finally painted: a focus colour that transitions to transparent would otherwise pass mid-fade.
        for (const anim of el.getAnimations()) anim.finish();
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return {
          name: (el.textContent ?? "").trim(),
          focused: el === document.activeElement,
          focusVisible: el.matches(":focus-visible"),
          style: { outlineStyle: s.outlineStyle, outlineWidth: s.outlineWidth, outlineColor: s.outlineColor, outlineOffset: s.outlineOffset, boxShadow: s.boxShadow },
          onScreen: r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth,
        };
      });
      const before = unfocused[i];
      if (!before) throw new Error(`no unfocused style recorded for tab ${i + 1}`);
      if (!state.focused) missing.push(`tab ${i + 1} ("${state.name}") did not receive focus in order`);
      else if (!state.focusVisible || !focusIndicatorShown(before, state.style))
        missing.push(
          `tab ${i + 1} ("${state.name}") has no visible focus indicator (focused outline "${visibleOutline(state.style) || "none"}", ring "${visibleShadows(state.style.boxShadow) || "none"}"; unfocused outline "${visibleOutline(before) || "none"}", ring "${visibleShadows(before.boxShadow) || "none"}")`,
        );
      else if (!state.onScreen) missing.push(`tab ${i + 1} ("${state.name}") is focused off the screen`);
    }
    expect(missing, missing.join("\n")).toEqual([]);
  });
});
