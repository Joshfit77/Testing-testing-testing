# The opening (Narrow Gate intro)

The app's entrance. It plays every time the app is opened fresh: it shows the narrow gate with its door shut and
waits until you tap the door. The door then swings open on its hinge, the camera moves through the doorway into the
light, and the app appears. Nothing here is deployed.

**Status:** built at the founder's request (December 2026). The founder's written approval of this exact behaviour
is not yet recorded (`docs/decisions/DECISIONS.md`, section 3); the earlier automatic opening, the last approved one,
is recoverable from git (`docs/OPENING.md` at commit `07ff1f5d`).

## What you see

| Time | |
| --- | --- |
| 0 s | Black. |
| 0.15 s | The Narrow Gate Fitness logo fades in. |
| 0.45 s | The scene fades up out of the dark: a dark stone wall, a tall narrow arched doorway with a moulded bronze-and-gold architrave (keystone, plinths), a polished threshold and floor. The door is shut; a thin line of white light leaks round it and spills under it onto the threshold. The camera drifts slowly forward until about 4 s. A few motes of dust catch the leaking light. |
| 1.7 s | Matthew 7:13–14 (BSB) fades in below the doorway; at 2.15 s, **Tap the door to enter** and **Enter Narrow Gate**. |
| then | **It waits.** Nothing moves on by itself, however long it is left. |

**Tapping the door** (or Enter or Space on it, or **Enter Narrow Gate**):

| After the tap | |
| --- | --- |
| 0–1.6 s | The door swings open on its hinge, inward, in real 3D. Soft white light pours out (0.05–1.7 s): it lights the reveal, the floor and the inside edge of the mouldings, glows in the haze (0.3–2.1 s) and is reflected by the floor. Mist drifts through the light. |
| 1.6–2.55 s | The open, lit doorway holds for a moment (0.95 s) while the light and the haze finish brightening. |
| 2.55 s | The camera moves forward through the doorway, the light fills the screen, and the page beyond fades in: the camera pushes in for 0.9 s, the white light floods the screen from 0.25 s to 0.8 s, and the opening fades away from 0.8 s to 1.2 s. The app is in about 3.75 s after the tap. |

From the tap on, this is the approved automatic opening's own timeline from its swing (1.3 s) on: the swing, the
pause on the open doorway (it was open at 2.9 s and the move began at 3.85 s), the same push, light and fade.

The door is a real button ("Open the narrow gate"), laid exactly over the door leaf (a little larger, so it is easy
to hit on the smallest iPhone), with the gold focus ring. **Enter Narrow Gate** is the same choice: it plays the door
too. Once the door has started to open, further taps (on the door or Enter) do nothing more. If the end of the swing
is never observed, the script moves on 2.8 s after the tap (the swing, the hold and a margin) and first finishes
opening the door and brightening its light from wherever they are, so the camera never moves through a half-open
door. When the opening ends, focus moves to the page's main region, so a keyboard or screen-reader user carries on
from there.

**Skip intro** (top right, from 0.3 s) and **Escape** fade it out at once, while it waits or while the door is
opening. With Reduce Motion on (the iPhone setting or the app's own), nothing moves: the scene and the words fade in
with the door shut and it waits in the same way. Tapping the door or Enter shows the door open with its light on,
still (the picture Reduce Motion showed before the gate waited for a tap), and it fades out (0.4 s), without the swing
or the move into the light.

The verse text comes from the verified BSB file (`src/data/bsb-passages.json` via `scriptureText`), never typed by
hand.

## Design lineage

On 17 October 2026 the offline edition's intro showed the gate and Matthew 7:13–14 and waited for a tap on **Enter
the narrow gate**, which flew through a glowing gate into white light and on to sign-up. From 24 October 2026 the web
app's opening, with the rendered gate and its hinged door, played automatically, with Enter Narrow Gate as an
optional shortcut. In December 2026, at the founder's request, the opening waits for a tap again, and the door itself
is the control. The rendered gate, the hinged swing, the pause on the open doorway, the move into the light, the
colours, the verse and the typography are unchanged: the tap starts the automatic opening's timeline from its swing
on. The offline edition (`standalone/`) and the published iPhone demo
(`scripts/demo/iphone-demo/`) keep their own earlier copies of the opening; this change does not alter them.

## One gate

The opening is the app's only gate. The welcome page (`src/app/page.tsx`) used to draw the same gate again, still and
open, with the brand and the verse: when the opening walked through its doorway into the light, a second, identical
door appeared behind it. The welcome page now draws no gate. It is the place beyond the doorway: dark, with the light
settling from above (`.beyond-gate`), the brand, Matthew 7:13–14 and Start free / Sign in. `NarrowGateArt` has no
"still" form any more, and only the opening renders it.

**The native launch screen (2026-11-03).** On a phone there was still a gate before the opening. The iOS and
Android launch screens showed a gold arch (a doorway), and Capacitor's splash held it for 1.5 s
(`SplashScreen.launchShowDuration: 1500`) before the web view, and the opening's own gate, appeared. Browser tests
can't see this; only a native launch shows it. The arch also appeared at different sizes in the 1x and 3x iOS images,
and three unused stock Capacitor splash images sat in the iOS image set. Now:
- every launch image (6 iOS, 26 Android) is plain `#090909`, the app's black;
- the unused images are removed;
- the splash hands over at once (`launchShowDuration: 0`), on the same black as the web view (`backgroundColor`) and
  the opening's first frame.

A launch therefore reads as black, then the one gate, waiting at its shut door. `scripts/native/blank-splash.mjs` rewrites the images
if anything regenerates the native assets. `tests/unit/native-splash.test.ts` fails if any splash image is not plain,
if the iOS image set and its files disagree, or if the hold comes back. Run `npx cap sync` before a native build so the
native projects pick up the new `launchShowDuration`.

## Where a launch goes

A launch is the full page load of `/` (the iPhone app's start address, a typed address or a bookmark).
`src/lib/supabase/middleware.ts` sends it where the person belongs before anything is drawn, with the session checked
against Supabase Auth (`getUser()`), never trusted from the cookie:

| Who | Where the launch goes |
| --- | --- |
| New on this device | the welcome page |
| Signed in on this device before, signed out now | sign-in (`/login`) |
| Signed in | Home, and from there onboarding if it isn't finished (the `(app)` layout) |

"Signed in here before" is the `ngf_member` cookie (httpOnly, one year), set the first time a signed-in request is
seen and removed when the account is deleted. It is a hint for where to go, not a credential: a signed-in page is only
ever shown once the session has been validated.

The launch response carries `ngf_gate=1` (30 seconds, readable by the page). The head script reads and removes it, so
the opening plays over the page the launch ends on (sign-in or onboarding included) exactly once; that page, reloaded
or reached again, does not play it. The app's own navigations and fetches are never launches (no HTML document is
asked for). A launch the service worker passes on still counts (Chromium sends it with mode "navigate" but
destination "empty").

The private preview's front door (`scripts/preview/front-door.mjs`) answers `/` itself and sends each arrival to
`/demo/enter`, which signs in the sample member and goes Home, where the opening plays on every full load. If that
sign-in fails, `/demo/enter` sends the arrival to sign-in with the same `ngf_gate=1` mark, so the opening still plays
there once (`src/app/demo/enter/route.ts`, `tests/unit/demo-enter-launch.test.ts`).

## When it plays

`src/lib/opening.ts` decides, in an inline script in `<head>`, before the first paint, so neither the app nor the intro
ever flashes:

- **Plays** on every full load of the app: a fresh launch, a reload, reopening after the app was closed (in the
  iPhone/Android app, relaunching reloads the page). It is in the root layout, which stays mounted while you move
  around, so switching between Home, Train, Run, Food and Faith (or any in-app link) never replays it.
- **Does not play** on sign-in, sign-up, password, legal, onboarding and admin pages, unless a launch ended there; when reloading straight into a
  live activity (the workout logger, the GPS recorder, the body-scan camera, the barcode scanner, the smart alarm);
  whenever a workout or a GPS recording is in progress on the device, whatever the page; or in a background
  browser tab. (Inside the iPhone/Android app a page load always means the app was opened, relaunched or reloaded,
  so it plays even if the web view still reports "hidden" while the app starts up.)
- Browser tests and demo captures set `ngf.e2e.noIntro` in local storage to keep it out of the way.
- The demo and the private preview (`DEMO_MODE`) follow the same rule: it plays on every full load. (They used to
  play it once per browser tab; that rule was removed in December 2026.)

The script also handles the door, Enter, Skip and Escape, so the intro works even before the page's JavaScript has
loaded, or without it. It never ends by itself. The page beneath is inert while it shows (anything added to the page
while it waits, such as the route announcer, is made inert too); focus starts on the dialog
(so no focus ring is drawn at launch) and Tab moves between its three controls: Skip intro, the door, Enter Narrow
Gate. Escape, Skip, the door and Enter always lead out, so the keyboard is never trapped. The dialog's description is
the verse and "Tap the door to enter", so a screen reader says what to do.

**Slow or missing pictures.** The script loads and decodes the gate pictures itself (`new Image()`, `decode()`). While
they arrive, the whole sequence waits on black (`html[data-intro-art="loading"]` pauses every animation), at most
1.2 s; then it goes on regardless, so a slow phone or a poor connection never freezes on a half-drawn door. If a
picture fails to load (`data-intro-art="missing"`), a drawn gate takes its place: a lit arch with the same proportions
and a dark bronze door that opens the same way when tapped. The pictures arriving never open the door: it still waits
for a tap.

**Leaving the app.** While the gate is waiting, leaving the app and coming back keeps the wait: the gate is still
there with its door shut, and only a tap (or Enter, Skip or Escape) ends it. If the app goes to the background for more
than a second while the door is opening (the swing or the hold on the open doorway), it fades away on return, so
coming back never resumes a half-played swing. A shorter interruption (a notification banner) leaves it running.

**Android Back.** Back is not one of the gate's ways out: at the waiting gate it does what it does on any first screen
(it leaves the app), as it did before the gate waited for a tap. Skip intro is the way past the gate without the door.

**No sound.** The opening has no audio of any kind.

## The gate pictures

The gate is not a drawing: `scripts/opening/render_gate.py` renders it with a small physically based renderer (numpy):
real geometry (the wall, the doorway and its reveal, the threshold, the floor), the white light beyond the doorway
treated as an area light (with the open door's shadow), single scattering in the haze, film-like tone mapping and a
little bloom. It writes four pictures to `public/opening/` and the camera numbers the CSS needs to
`src/components/common/gate-geometry.json`:

| File | Size | What it is |
| --- | --- | --- |
| `gate-base.webp` | 1800 × 2700 | the scene with the door shut (only the leaking light) |
| `gate-light.webp` | 1800 × 2700 | the light the open door adds; laid on top in proportion to how far it has opened |
| `gate-door.webp` | door leaf, 2× its drawn size | the leaf; turned about its hinge with the renderer's own perspective, so it lines up |
| `gate-haze.webp` | 768 × 768 | a tileable mist texture drifted through the light |

They are only downloaded on loads where the gate is shown, by the head script as soon as it decides the intro will
play (the three that matter for the first frames; the haze follows as a CSS background). Re-render with `python3 scripts/opening/render_gate.py` (about ten minutes;
`--preview` for a quick half-size look).

## Tests

- `tests/unit/opening.test.ts` runs the real inline script against its situations (pages, launches, activities in
  progress, storage blocked, background tab) and checks that it waits: every timer scheduled before a tap is the art
  wait, and running them all leaves it waiting. It checks the door and Enter (the swing, the hold on the open
  doorway, then the move into the light, finishing a half-open door, the fallback timer, repeated taps), reduced
  motion (the door marked open, no swing, no Web Animation), Skip, Escape, the launch mark used once, slow and failed
  pictures, and leaving the app while waiting (it keeps waiting) or while the door opens (it fades out).
- `tests/unit/opening-overlay.test.tsx` checks that the page beneath stays inert for the whole wait, including
  elements added after the overlay appeared, that each element gets back exactly what it had once the gate opens, and
  that focus then moves to the page's main region.
- `tests/unit/demo-presenter.test.ts` checks that nothing in the app turns the opening off for a demo (the old
  once-per-tab script and its key are gone).
- `tests/unit/launch-routing.test.ts` checks the middleware: what counts as a launch, new / returning / signed-in
  launches, the launch mark, the remembered device, and that protected pages still require sign-in.
- `e2e/opening-gate.spec.ts` (real browser): replays on reload and on a fresh window, never on the five tabs; after
  8 s with no tap the door is still shut and the app not entered; tapping the door swings it open (frames caught
  part-way, never swinging back, fully open before the camera moves), holds open and lit for most of a second, then
  the scene grows past 2.5× and the light covers the screen before the app appears, about 3.75 s after the tap; Enter
  and Space on the focused door (focus then lands in the page's main region) and Enter
  Narrow Gate all play the door; a double tap starts one entrance; Skip and Escape end it; on iPhone SE (both),
  iPhone 15, 15 Pro Max, landscape, iPad and desktop the door button lies over the leaf, taps reach it, it turns 80°
  about its hinge, and the verse and hint are fully on screen, legible and below the doorway, with the logo above the
  arch; reduced motion waits with the door shut and a tap shows the door open with its light, still, and fades
  straight in with nothing moving; the dialog is
  labelled, says what to do, keeps focus, shows the gold focus ring on the door, passes axe-core and leaves nothing
  inert; the welcome page has no gate of its own, with the title centred, the verse beneath and Start free / Sign in
  on the first screen.
- The "one gate" group films each launch in the page itself and asserts that at most one gate is ever in the page and
  none is left once the opening has ended: a new person (welcome page), a returning person (sign-in), a signed-in
  person (onboarding, then Home), six rapid taps on Enter, Enter while the door is opening, failed pictures (Enter
  and the drawn door), slow pictures, leaving the app while the gate waits (it keeps waiting) and while the door
  opens (it fades out).
- `e2e/demo.spec.ts` (demo server) and `e2e/preview-opening.spec.ts` (the private preview, in the preview check): the
  opening plays on every reload, waits with its door shut, and the door leads in.
- `tests/unit/native-splash.test.ts`: the native launch screens are plain `#090909` (no arch), the iOS image set lists
  exactly its files, and the splash hands over at once.
- `scripts/ios-verify/` (iOS Simulator, in the iOS workflow) films a fresh launch left alone for 8 s (the door must
  stay shut), then a tap on the door, and Enter Narrow Gate, and checks the order: the door open with its light, the
  light filling the screen, then the welcome page (dark, with no doorway of its own); the test and
  `contact-sheet.py` apply the same rule. A launch sent to the background while the gate waits must still be waiting
  on return.
