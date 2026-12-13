# Private preview in GitHub Codespaces

The real Narrow Gate Fitness app, running in a private computer that GitHub starts for you, with its own throwaway
test database and sample data. Nothing is installed on your Mac or iPhone, nothing is deployed anywhere, and nothing
here touches production or payments. AI replies are simulated. Since 13 December the sample member stays simulated even with the
preview's own AI key, because it is a demo account; live answers go only through founder live testing, which is off
until the founder approves a spending limit: [docs/phase-5/FOUNDER-LIVE-TESTING.md](phase-5/FOUNDER-LIVE-TESTING.md).

## Open it

1. Sign in to GitHub and open
   <https://codespaces.new/Joshfit77/Testing-testing-testing/tree/claude/narrow-gate-biblical-ai?quickstart=1>.
2. Choose **Create codespace** (or **Resume this codespace** on later visits) and wait. The first start takes about
   10 to 15 minutes; later starts about 2.
3. A new browser tab opens with a waiting page that turns into the app by itself. If no tab opens (Safari may block
   it), click the address printed after **Open the app:** in the panel at the bottom of the page, or use the
   **Ports** tab there, where the row **Narrow Gate Fitness (3000)** has a globe icon.
4. The app opens on **Home**, already signed in as the sample member (Jordan, with about two months of history).
   Nothing has to be typed: no registration, email or password. This holds whichever of the preview's addresses is
   opened (a saved or restored tab on Create account or sign-in included) and whatever an earlier visit left in the
   browser: everything that isn't a deliberate sign-out leads to the sample member. The opening plays first, over
   Home: the gate waits with its door shut; tap the door (or Enter Narrow Gate) to go in, or Skip intro. It plays
   again on every reload.
5. Tap **Test guide** in the bar at the top of any screen: it lists every area of the app with a link to each
   screen, and says what is simulated, what needs the iPhone app and what isn't released yet.

**Free and Pro:** the **Free / Pro** buttons in the same bar switch the member's plan at once.

**Onboarding and Create account** are separate, optional flows: go to **You › Sign out**, then choose **Start as a
new member** or **Create account** on the sign-in screen. Opening the preview's address again returns to the sample
member's Home.

**On your iPhone:** while the codespace is running, open the same address as that tab in Safari and sign in to
GitHub when asked. The address looks like `https://<name>-3000.app.github.dev`; send it to yourself from the Mac.
Only your GitHub account can open it.

## If something stops

The preview repairs itself. When the codespace wakes, Docker's leftover lock files are cleared and Docker is started
if it didn't start by itself, the test database's old containers are cleared and started again; database changes that
came with an update are added to the test database the codespace already has; if the sample member can't sign in,
the sample data is loaded again; if the database can't be used at all, or an update's changes can't be added to it,
it is rebuilt and loaded (what was logged in the preview is lost in that one case). Each build of the app is checked before it is used: once (2
December 2026) a build finished without an error and still left one screen without one of its parts, so a build that
fails the check is thrown away and made again from nothing, which adds a few minutes on the waiting page. A start
that fails is tried again from the top, twice. While it runs, a watchdog restarts the front door, the app or the
database if one stops, and the waiting page shows what is happening.

If the waiting page says the preview couldn't start, it also shows a box of details (the failing step, the version,
the end of the start-up logs, with every key and password removed). Stop the codespace and open it again; if the
page comes back, select everything in that box and send it to Claude. The same details are at
`<the preview's address>/_preview/report` at any time.

## Update it after a fix

The preview takes the latest version of the branch by itself every time the codespace starts:

1. Open <https://github.com/codespaces>, find the codespace, open its **…** menu and choose **Stop codespace**.
2. Click the codespace's name to open it again. The waiting page shows while the app is rebuilt (about 5 minutes),
   then the app opens on Home. What you logged before is still there.

You never need a new codespace for an update. The same codespace takes the new version, adds the update's database
changes to its own test database, and rebuilds the app.

The **Test guide** (the button in the bar at the top of every screen) opens with **New in this update**: the screens
that changed, each with what to look for. Nothing you edited in the codespace is ever overwritten: if an edited file
stands in the way of an update, the update is skipped and the **Test guide** says so.

### Which version is running

Every screen of the preview carries a small chip, **Phase 2 · 1a2b3c4d**, in the bar at the top (on the welcome,
sign-in, create-account and onboarding screens it sits near the top of the page). Tap it for the four facts; the
**Test guide** shows them in full at the bottom:

- **Phase**: the development phase this code belongs to.
- **Branch** and **Commit**: the Git branch and the exact commit the running app was built from.
- **Built**: the date and time (UTC) that build was made.

These are written into the app when it is built, so they describe the build that is answering, not the newest commit
on GitHub. After an update the chip shows the new commit and a new build time. If it still shows the old commit, the
rebuild has not happened: stop the codespace and open it again.

The chip exists only in the preview. A build that is not a demo build carries no stamp, and the app shows it only
when it is running as the demo (`src/lib/demo/build-info.ts`, `tests/unit/preview-version.test.tsx`,
`e2e/production-no-demo.spec.ts`). The waiting page, shown before the app is built, names the version it is preparing.

**A codespace created on 1 December 2026 may never update itself.** The copies sent that day only updated from a
folder nothing had touched, and the codespace tools put a file of their own there, so such a codespace keeps running
the old version (it opens on the sign-in screen instead of Home). The fix is a new codespace: open the link at the
top of this page and choose **Create new codespace**. It starts on the latest version, updates itself from then on
whatever is in its folder, and the old one can be deleted at <https://github.com/codespaces> (it holds only throwaway
sample data).

## What is real and what is simulated

| | |
|---|---|
| Screens, navigation, animations, the opening, exercise demonstrations, Bible reader, Faith section | The real app's code |
| Workouts, food, water, runs, sleep, prayer journal, progress, settings | Real: saved in the preview's own test database |
| Free and Pro | The demo bar at the top of every screen switches the member between Free and Pro All Access |
| Purchases | Off. Nothing can be bought or charged |
| AI Coach replies | Simulated by a script, and every reply says so. The sample member's replies stay simulated even with the preview's own key (it is a demo account); live answers need founder live testing (phase-5/FOUNDER-LIVE-TESTING.md), off until approved |
| Biblical AI | The search of the Berean Standard Bible, the checks, the limits and the screens are real. The wording of each answer and study is a fixed sample written by a script, and a notice on every answer says so. No AI model is called, unless the preview's own key is added: then the sample member's answers are live (no notice) and every other account's stay simulated. Biblical AI is switched on only inside this preview's test database |
| Friends, accountability partners, coach feedback | Built but not yet released: switched on in this preview's test database only |
| Sign-in and Create account | Real accounts in the test database. Create account works with any email address: no confirmation email is sent (a demo server delivers none), the account is created at once and goes straight into onboarding. No real member's data exists in the database |
| Apple Health, background GPS, App Store purchases, push notifications | Not in a browser preview; these need the iPhone app on a device |

**Reset demo** in the demo bar puts the sample member back to its starting state.

## Cost and housekeeping

- GitHub includes 120 core-hours and 15 GB of Codespaces storage a month with a free personal account. This preview
  uses a 4-core machine, so that is about 30 hours of use a month. Without a payment method on your GitHub account,
  a codespace stops when the allowance is used; it is not billed.
- The codespace sleeps after about 30 minutes without use (while its own page is open, the preview keeps it awake
  for up to three hours so it doesn't sleep while you are using the app in another tab). Wake it at <https://github.com/codespaces>; the app comes
  back by itself in about 2 minutes, with what you logged still there.
- When you have finished reviewing, delete the codespace at <https://github.com/codespaces> (the **…** menu) so it
  stops using storage. Deleting it removes the test database and everything in it.

## How it works (for engineers)

**Rebuilds and the build cache.** A codespace keeps Next.js's build cache between updates. Until 2 December 2026 a
rebuild that reused that cache after a change which only added style classes shipped the old stylesheet: the new
rules were missing, with no error. The cache is now keyed to the app's source (`src/lib/build-fingerprint.ts`,
`next.config.ts`), so a changed source always gets a clean cache and a rebuild of the same source still reuses it.
This applies to every production build, not only the preview's.

**A build made by hand in the same folder.** The preview keeps a note of the build it made (`.preview/built-id`, the
build's own identifier, beside `.preview/built-for`, the address and commit it was made for). If the build in `.next`
is not that one, for example because someone ran `npm run build` in the codespace, the preview builds its own again
when it next starts. Before 2 December 2026 it served the build it found: a production build with no preview in it.

`.devcontainer/devcontainer.json` starts `scripts/preview/start.sh` whenever the codespace starts. That script starts
the local Supabase stack in Docker, loads the sample member once (`scripts/demo/seed-demo.ts`), builds the app in demo
mode, checks the build (`scripts/preview/check-build.mjs`: every browser component a screen's own server bundle
registers must be in that screen's client reference manifest; a faulty build is made again from a clean folder, once)
and serves it on an internal port; `scripts/preview/lib.sh` holds its recovery steps and
`scripts/preview/watchdog.sh` keeps the three parts running. A page load of the preview's address without a session
is sent to `/demo/enter`, which signs in the sample member (demo servers only). `/preview-guide` is the in-app test
guide (`src/lib/demo/guide.ts`); `e2e/preview-tour.spec.ts` opens every link in it and every other screen. `scripts/preview/front-door.mjs` listens on port 3000, the only forwarded
port: it shows the waiting page, passes `/_sb/…` to the test database's API and everything else to the app, telling
the app its public address. The app's server reaches the database directly (`SUPABASE_INTERNAL_URL`,
`src/lib/supabase/internal.ts`). Port 3000 keeps Codespaces' default private visibility. Logs are in `.preview/`.

The front door also undoes what the forwarding does to requests: Codespaces can rewrite a request's `Origin` to the
local address, and the app refuses a form submission whose `Origin` isn't its own address ("Invalid Server Actions
request", shown as "Something went wrong"). `.preview/front-door.log` records the shape of the first requests.
`.github/workflows/preview-check.yml` starts the preview the same way behind a stand-in for that forwarding
(`scripts/preview/test-forwarding.mjs`) and walks through it in Chromium and WebKit.
