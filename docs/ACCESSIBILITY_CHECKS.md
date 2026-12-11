# Accessibility checks (E-28a)

Two halves: automated checks that run in CI on every pull request, and device checks with VoiceOver and larger text
that a person runs on an iPhone. Automated checks cannot judge whether a screen reader's reading order makes sense or
whether labels are meaningful; the device rows exist for that.

## Automated: `e2e/a11y-screens.spec.ts`

Runs with the rest of the browser suite in the CI job `browser` (`docs/operations/BROWSER_TESTS_IN_CI.md`), in Chromium
at Pixel 7 size (412 x 839 CSS pixels), against the production build. A fresh Free member is signed up and onboarded
once; the sign-in screen is checked signed out.

Screens: sign-in (`/login`), Home (`/home`), training hub (`/train`), Nutrition (`/nutrition`), Faith (`/faith`),
Progress (`/progress`), Profile (`/profile`), membership and plans (`/profile/billing`), Bible reader
(`/faith/bible/john/3`), settings (`/profile/preferences`).

| Check | What passes | Standard |
|---|---|---|
| axe-core 4.14 (`@axe-core/playwright`) | No violation of any rule tagged `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, other than the known ones below. Each screen must also have more than five rules that ran and passed, so an empty page cannot pass. | WCAG 2.1 A and AA (the rules axe can test automatically) |
| Text at 200% | With the root font size forced to 200% (what text-only zoom does), the page does not scroll sideways, and no primary (gold) button is off the screen or has its label spill out of it. | WCAG 1.4.4 Resize text |
| Reflow at 320 px | At 320 x 568 CSS pixels: no sideways scroll, no crash screen, nothing left under the tab bar at the end of the page (the phone sweep's checks, `e2e/screen-checks.ts`). | WCAG 1.4.10 Reflow |
| Keyboard focus on the main navigation | Tabbing from the top of Home reaches the five bottom tabs in order; each matches `:focus-visible`, shows a visible indicator that the unfocused tab does not have (an outline of at least 1 px with a non-transparent colour, or a painted shadow ring that differs from the unfocused one; transitions are run to their end before reading), and is on screen when focused. | WCAG 2.4.7 Focus visible |

Motion is reduced during the checks (`prefers-reduced-motion: reduce`) so that colours are measured as they finally
appear, not mid-animation.

The checks were shown to fail when they should: a temporary copy of the spec that added an unlabelled text box to every
screen and removed the focus outline failed the axe check on all ten screens (`label`, critical) and the focus check on
all five tabs; before the known violations below were listed, the 200% check failed on exactly those three buttons.
A second round of temporary copies (11 December 2026) checked the focus test against indicators that are there but
cannot be seen: a transparent focus outline, no outline with a permanent shadow on the tabs, and no outline with only
zero-size or transparent shadows. The earlier version of the focus test passed all three; the current one fails all
three on all five tabs, and still passes a real focus-only shadow ring and the app as it is.

### Known violations (accepted for now, listed in the spec)

Each is listed in `KNOWN` in `e2e/a11y-screens.spec.ts` with the screen, the check, the element and the reason. No rule
is switched off globally. When one is fixed, the spec adds a note "known violation no longer seen" to the test result;
then delete the entry here and in the spec.

None are listed now. The three that were listed (A11Y-K1 Home "Start today's workout", A11Y-K2 Faith "Choose a
journey", A11Y-K3 Preferences "Apply new schedule": long labels running past a fixed-height, one-line `Button` at 200%
text) were fixed on 11 December 2026 by letting those buttons wrap (`h-auto min-h-11 whitespace-normal py-2
text-center`, and `min-h-9 ... py-1.5` for the small Faith button; the Resume button on Home got the same change).
The entries were removed from `KNOWN` in the spec and from this table. **Not yet confirmed in a browser:** the fix still
needs `e2e/a11y-screens.spec.ts` to pass after the next build.

A broader fix (letting every `Button` wrap at large text sizes) would change many screens and needs a design check, so
it is not proposed here.

### Results (local run, 11 December 2026)

`bash scripts/e2e-mocked.sh e2e/a11y-screens.spec.ts` against a fresh production build and the local database: 4 tests
passed (axe, text at 200% with the three known entries that existed before the K1-K3 fix, reflow at 320 px, keyboard focus). axe found no WCAG 2.1 A or AA
violation on any of the ten screens. These are automated results only; they do not show that the app works well with
VoiceOver.

### What this does not cover

- Screen-reader experience (reading order, whether labels make sense, announcements of timers and changes): see the
  device rows below.
- iOS Dynamic Type: the app was not found to follow the iPhone's text size setting; see DT-A11Y-10 in the device rows.
- Contrast of text over images and gradients is only partly measurable by axe (it reports such cases as "needs
  review", which this check does not fail on).
- Screens other than the ten above. The phone sweep (`e2e/phone-sweep.spec.ts`) covers layout on every signed-in
  screen, and the private-preview check (`e2e/preview-a11y.spec.ts`, opt-in) runs axe on more screens in the preview.

## On a device: VoiceOver and larger text

The rows are in the beginner device checklist, `docs/device-testing/BEGINNER_CHECKLIST.md`, section "Accessibility:
VoiceOver and larger text" (DT-A11Y-01 to DT-A11Y-12). None has been run on a phone yet.
