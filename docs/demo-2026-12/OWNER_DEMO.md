# Narrow Gate Fitness: the owner's private demo (December 2026)

The real application, not a mock-up, running in a private GitHub Codespace that only your GitHub account can open.
It has its own throwaway database full of made-up sample data. Purchases are off, every AI reply is simulated and labelled,
and nothing is deployed anywhere.

| | |
|---|---|
| Demo branch | `claude/jolly-planck-rhqs7o` (this branch; the development and preview branches are untouched) |
| Source commit | `f97a5f52` from `claude/sharp-cray-8y0uuv` ("Body map: the address keeps the selected region after the page refreshes", 12 Dec 2026), plus the demo commit(s) on this branch |
| Codespace settings | `.devcontainer/devcontainer.json` → `DEMO_MEMBER_NAME=Josh`, `DEMO_ADMIN_ACCOUNT=on`, `PREVIEW_AI_SIMULATED_ONLY=1` |

## 1. Open it on your MacBook (no Terminal)

1. Sign in to GitHub in Safari or Chrome.
2. Open **https://codespaces.new/Joshfit77/Testing-testing-testing/tree/claude/jolly-planck-rhqs7o?quickstart=1**
3. Choose **Create codespace** (or **Resume this codespace** on later visits). The first start takes 10–15 minutes,
   later starts about 2. A waiting page turns into the app by itself.
4. If no tab opens, click the address printed after **Open the app:** at the bottom of the page, or use the **Ports**
   tab: the row **Narrow Gate Fitness (3000)** has a globe icon.
5. The app opens on **Home** as the sample member: **"Good morning, Josh"** (afternoon or evening by the clock).

The app's address looks like `https://<codespace-name>-3000.app.github.dev`. Keep it: it is also your iPhone link.

## 2. Open it on your iPhone

1. While the codespace is running, send the address from step 5 to yourself (AirDrop, Notes or Messages) and open it in
   **Safari**.
2. Sign in to GitHub when asked. Only your account can open it: the port is private.
3. **Add to Home Screen:** tap the **Share** button, then **Add to Home Screen**, keep the name **Narrow Gate**, and
   tap **Add**. The gold gate icon opens the app full-screen (standalone, no Safari bars, black status bar).
4. The first time the Home Screen app opens, it may ask you to sign in to GitHub again: iOS keeps a Home Screen
   app's sign-ins separate from Safari's.

The codespace sleeps after about 30 minutes without use (up to three hours while its page is open). If the app stops
answering, open **https://github.com/codespaces** and click the codespace to wake it; it is back in about 2 minutes,
with what you logged still there.

## 3. Accounts

| Account | How to get there | What it is |
|---|---|---|
| Sample member ("Josh") | Opening the address | About two months of made-up history: workouts, records, food, water, runs, sleep, Bible reading, prayer, journal, badges |
| Free / Pro | **Free / Pro** buttons in the demo bar at the top of every screen | The same member switched between Free and Pro All Access by a server-held test entitlement. Prices shown are the approved $24.99/month and $149.99/year; nothing can be bought |
| New member (onboarding) | **You › Sign out**, then **Start as a new member** (or **Create account** with any made-up email) | A brand-new empty account through the opening, onboarding and the first plan |
| Demo administrator | **Test guide** (demo bar) › **Administrator** › *Open the admin dashboards as the demo administrator* | A separate account with the admin role. Admin tools ask for a code from an authenticator app first, as in production: the first time, scan the QR code with the iPhone **Passwords** app (or Google Authenticator), then enter the 6-digit code. Opening the preview's address again returns to the sample member |

**Reset demo** (demo bar) puts the sample member back to its starting state in about 10 seconds.

No password has to be typed for the sample member or the administrator, and none is written in this repository: they are
made at random inside your codespace.

## 4. What is real, simulated, or needs something else

See `VERIFICATION_REPORT.md` in this folder for the full classification and test evidence.

## 5. Updating the demo after the engineering session finishes

The codespace takes the newest version of **this branch** every time it starts. To move the demo to a newer verified
commit:

1. Ask Claude: *"Update the owner demo branch `claude/jolly-planck-rhqs7o` to commit `<sha>` (or the head of
   `<branch>`) once its checks are green."* Claude merges that commit into this branch, keeps the demo settings, and
   reruns the preview check.
2. Then, at **https://github.com/codespaces**: the codespace's **…** menu › **Stop codespace**, and click it again to
   open it. The waiting page shows while it rebuilds (about 5 minutes). The version chip in the demo bar shows the new
   commit.

## 6. Cost and housekeeping

- Codespaces: a free personal GitHub account includes 120 core-hours a month; this 4-core codespace uses about 30 hours
  of that. Without a payment method on the account it stops when the allowance is used; it is not billed.
- Delete the codespace at https://github.com/codespaces when you are done (it holds only made-up sample data).
