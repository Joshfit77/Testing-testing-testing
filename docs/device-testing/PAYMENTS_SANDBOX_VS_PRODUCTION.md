# Payments: sandbox testing versus real transactions

This section explains how to test paying for Pro All Access on your iPhone without spending money. It also covers what to leave off until launch.

Abbreviations used below:
- **DTS** = `docs/device-testing/DEVICE_TEST_SCRIPT.md`
- **MB** = `docs/MOBILE_BILLING.md`
- **TF** = `docs/TESTFLIGHT.md`
- **TFG** = `docs/TESTFLIGHT_FIRST_BUILD_GUIDE.md`

### Read this first: the first TestFlight build has payments switched off

The current first-build guide (TFG lines 6-7 and 140-141) says to leave out every `STRIPE_…` and `REVENUECAT_…` setting. In its words, "payments stay off".

So on that first staging build:
- **DT-IAP-02 to DT-IAP-16 cannot run.** Mark them **Blocked**, with the reason "payments not configured on this deployment". DT-IAP-17 and DT-IAP-18 use the local StoreKit file from Xcode instead, but they too need a deployment with purchases set up for testing; without one, mark them Blocked with the same reason.
- **DT-IAP-01** can still be opened. Write down exactly what the Plans & billing screen shows. The sources do not say what it shows when the keys are missing.

Run the rest of this section only after the owner has done the "Owner setup" in MB lines 39-63 on a test deployment.

### What a sandbox purchase is

- Apple has a pretend shop called the **sandbox**. It works like the real App Store, but **no money is taken**.
- Every purchase from a TestFlight build, a build installed from Xcode, or Apple's App Review is a sandbox purchase. It is free (MB lines 67-68; DTS lines 59 and 2095).
- The Apple purchase sheet should say it is a sandbox or TestFlight purchase. **If it doesn't, tap Cancel and stop all subscription tests** (DTS lines 62-64 and 2097).
- A sandbox purchase only unlocks Pro in two cases (MB lines 71-74; DTS lines 59 and 2099-2100):
  - the Narrow Gate account is on the **sandbox tester allow-list**, or
  - the server's sandbox setting is on. This is only allowed on a separate test deployment.
- If neither is true, the purchase goes through but the plan stays Free. That is DT-IAP-03.

### Setting up a sandbox tester

**1. In the app's admin page (owner or administrator)**

Source: MB lines 92-97; DTS lines 100-103.
1. The tester creates their Narrow Gate Fitness account first.
2. Go to admin → Subscriptions → **Sandbox testers**.
3. Enter the account's email and a short note, for example "TestFlight: internal QA". You can add an end date if you want.
4. Tap **Add tester**.

Pro unlocks straight away for a sandbox purchase the tester has already made (MB line 97).

**2. In App Store Connect (owner)**

MB line 47 only says "Create **Sandbox tester** accounts." The repo does not give the clicks. From Apple's usual layout (not in the repo docs; Apple renames menus, so check on the day):
1. Go to App Store Connect → Users and Access → Sandbox → Testers → **+**.
2. Use an email address that is not already an Apple Account.

**3. On the iPhone**

- **TestFlight build:** the repo docs ask for no extra sign-in. DTS line 59 says TestFlight purchases go through Apple's sandbox and are not charged.
- **Development build installed from Xcode:** sign in with the sandbox Apple Account under **Settings → App Store → Sandbox Account** (MB line 124; DTS line 59).
  - On newer iOS versions this setting may have moved. Write down the path you used.
  - Do not sign the phone's main Apple Account out to use the sandbox one.

### Which DT-IAP tests use the sandbox

All of DT-IAP-01 to DT-IAP-12, DT-IAP-15 and DT-IAP-16 run on the iPhone, against the Apple sandbox (DTS lines 2093-2289 and `BEGINNER_CHECKLIST.md`). The others are different (DT-IAP-17 and 18 are described in `IOS_BACKUP_AND_STOREKIT.md`, section 2):
- **DT-IAP-13:** website subscriber W, using **Stripe test mode** with test card numbers (DTS lines 57 and 2291-2304).
- **DT-IAP-14:** you look at A's existing sandbox subscription on the website, on a computer (DTS lines 2306-2317).

| Test | What it checks | Environment | Money involved | Who can run it |
|---|---|---|---|---|
| DT-IAP-01 | Plans & billing screen, prices, terms | Apple sandbox / TestFlight | None | Any tester |
| DT-IAP-02 | Buy Pro monthly | Apple sandbox | None | A tester the owner has put on the allow-list |
| DT-IAP-03 | Purchase that isn't counted | Apple sandbox | None | A tester on an account the owner has **not** allow-listed. Otherwise Blocked |
| DT-IAP-04 | Close the purchase sheet without buying | Apple sandbox | None | Any tester |
| DT-IAP-05 | Switch monthly to yearly | Apple sandbox | None | Allow-listed tester |
| DT-IAP-06 | Turn off auto-renew | Apple sandbox | None | Allow-listed tester |
| DT-IAP-07 | Subscription runs out, nothing is deleted | Apple sandbox | None | Allow-listed tester (has to wait for the shortened period) |
| DT-IAP-08 | Restore after reinstalling | Apple sandbox | None | Allow-listed tester, plus a second sandbox Apple Account that never bought |
| DT-IAP-09 | Restore on another iPhone | Apple sandbox | None | Allow-listed tester with a second iPhone. Otherwise Blocked |
| DT-IAP-10 | Restore while signed in as account B | Apple sandbox | None | Tester with accounts A and B |
| DT-IAP-11 | Refund | Apple sandbox tools / Xcode StoreKit testing | None | Tester or owner, only if a sandbox refund tool is available. Otherwise Blocked |
| DT-IAP-12 | Billing problem | Apple sandbox | None | Tester whose sandbox account offers the "billing problem" option. Otherwise Blocked |
| DT-IAP-13 | Website (Stripe) subscriber inside the iPhone app | Stripe **test mode** + iPhone | None (test cards only) | Tester with account W. The owner sets up Stripe test mode |
| DT-IAP-14 | App Store subscriber on the website | Website on a computer + Apple sandbox | None | Any tester with A's sandbox subscription |
| DT-IAP-15 | Switch yearly to monthly | TestFlight test purchase or Apple sandbox | None | Allow-listed tester |
| DT-IAP-16 | Interrupted purchase | Apple sandbox, development build from Xcode | None | Allow-listed tester with a Mac and a Sandbox Apple Account |
| DT-IAP-17 | Both products, prices, buy and cancel, from the local StoreKit file | Xcode StoreKit testing (never reaches Apple) | None | Anyone with a Mac and Xcode |
| DT-IAP-18 | Ask to Buy, a failed purchase and Restore, from the local StoreKit file | Xcode StoreKit testing (never reaches Apple) | None | Anyone with a Mac and Xcode |

### The prices you should see

- Pro All Access monthly: **$24.99**. Pro All Access yearly: **$149.99**.
  - MB lines 43-44 (App Store products `ngf_pro_monthly`, `ngf_pro_yearly`)
  - MB line 48 (Google Play)
  - `docs/MEMBERSHIPS.md` lines 10-11
  - `docs/pro/PRICING_UPDATE_2026-11-27.md` lines 21-23 (founder approval 2026-11-27)
- **I found no mismatch between these sources.**
- The DT-IAP section itself (DTS lines 2093-2320) contains **no dollar amounts**. The app never sets its own price on the iPhone. It shows whatever price App Store Connect returns, in local currency (DTS lines 2116-2118; MB line 63). So $24.99 and $149.99 only appear if the owner created the App Store products at those prices. Outside the US, Apple shows a converted local price.
- Older prices were $17.99 / $119.99, $19.99 / $149.99 and $24.99 / $249.99 (MEMBERSHIPS.md lines 16-17). **If you see any of these, the store products are out of date.** Report it as an S1 "wrong money" problem (DTS line 135).

### Things you must NOT do before launch

- **Do not use a real card anywhere.** In the app: TestFlight or sandbox only. On the website: Stripe test mode and test card numbers only (DTS lines 62-64 and 2095-2097).
- **No real-money purchases.** Cancel any Apple sheet that doesn't say sandbox or TestFlight (DTS lines 63-64).
- **No live payment keys.** Website deployments use Stripe test keys only (`sk_test_…`). Leave `STRIPE_LIVE_APPROVED=false` (TF line 44). The first build leaves out all Stripe and RevenueCat settings and `STRIPE_LIVE_APPROVED` (TFG lines 140-141).
- **Do not turn on live payments.** "Nothing charges anyone until the owner creates the store products, sets the keys … and approves going live" (MB line 7). "Live billing stays off" (`PRICING_UPDATE_2026-11-27.md` line 15).
- **Keep the sandbox and test-store settings off on production.** Keep `REVENUECAT_ALLOW_SANDBOX=false` on production and use the allow-list instead. Never set `REVENUECAT_ALLOW_TEST_STORE=true` in production (MB lines 60-61 and 136).

### How sandbox renewal timing is shortened

- Apple speeds up sandbox subscriptions: "a month lasts minutes", so the subscription runs out "shortly after" you cancel (MB line 129).
- The test script says the periods are shortened and asks you to "record the real times you see" (DTS line 2110).
- Apple applies a monthly-to-yearly switch at the next renewal, so it shows up after the next shortened renewal (DTS lines 2181-2182; MB line 27).
- **Not in the repo docs (unverified; check Apple's current documentation):** TestFlight builds may renew on a different, slower schedule than Xcode sandbox builds. Apple has used about one renewal a day for TestFlight. If so, waiting for expiry in DT-IAP-07 could take days, not minutes. Write down the times you actually see.

### How to cancel and refund in the sandbox

- **Cancel:** Plans & billing → **Manage subscription**, then cancel in Apple's screen (DTS lines 2193-2194). Or go to Settings → Apple Account → Subscriptions (MB line 129).
  - Afterwards the app should say: "Your membership is set to cancel. You keep Pro All Access until <date> and won't be charged again." (DTS lines 2195-2196).
  - Deleting the app or your Narrow Gate account does **not** cancel it (DTS line 2119).
- **Refund:** "Request a refund through Apple's sandbox tools (or StoreKit testing in Xcode for a development build)" (DTS line 2268; MB line 131).
  - The sources don't name the exact tool or the taps. If nobody can give you one, mark DT-IAP-11 **Blocked**.
  - After a refund, Pro access should end and Plans & billing should show Free (DTS line 2270).

### A real-money check after App Store approval (not in the sources)

The sources have **no step for a real purchase**. MB line 155 lists "real purchases on a device, the real RevenueCat API and webhooks, App Review" as **not tested**. What follows is a suggestion that fits the sources. It is not an existing procedure, and it needs the owner's written go-ahead.

- **Who:** the owner only. Real money and real accounts belong to the account holder: TF lines 163-174 list "account, money, approval" under "Needs you". Testers never do it.
- **When:**
  - after Apple has approved the app and the subscriptions (TF line 186: "Products approved with the app (3.1.1)"), and
  - after the owner has chosen to switch on live billing.
- **What:**
  1. Make one real monthly purchase on the owner's own Apple Account.
  2. In RevenueCat, check that the event is marked **PRODUCTION**, not SANDBOX, and that it reached the webhook with a 200 response (MB lines 86-87 and 134).
  3. Check that Pro unlocked.
  4. Cancel auto-renew straight away.
  5. Ask Apple for a refund if wanted. Real refunds are Apple's decision (DTS line 2119: "Refunds are handled by Apple").
- The website's Stripe live check is separate and needs `STRIPE_LIVE_APPROVED`. Do it the same way: owner only, one purchase, then cancel.

### Out-of-date or conflicting points in the sources

1. **TF is superseded.** Its own header (TF line 3) says so as of 2026-11-23, and TFG is now the guide to follow. But DTS still cites "TF §1" for sandbox and Stripe test-mode setup (DTS lines 57, 59, 83 and 2095).
   - TF line 44 says to set Stripe test keys and RevenueCat on the deployment.
   - TFG lines 140-141 say to leave all of them out.
   - As a result, account W (DTS line 57) and all DT-IAP purchase tests can't run on the first build.
2. **The web-subscriber message in MB was out of date.** It was corrected on 11 December 2026 to match the app: "Your membership was purchased outside the App Store. Manage it where you subscribed; it works here too."
3. **MB's status line is old.** It is dated 2026-10-22 and names branch `claude/stage2-store-billing` (MB lines 3-5). DTS says its expected results come from branch `security/payment-hardening-prelaunch` (DTS line 8). Both agree that nothing has been tested on a device yet (MB line 3; DTS line 15).
4. **The sandbox account setting may have moved.** MB line 124 gives Settings → App Store → Sandbox Account. Newer iOS versions may put it elsewhere (unverified). Write down the path you used.
5. **RevenueCat's pricing note needs checking.** MB line 54 ("free up to $2,500 a month … then 1%") says to check it before launch.
6. **DT-IAP-01 cites an older plan.** It cites `IOS_DEVICE_TEST_PLAN.md` 6.1 (DTS line 2125). DTS lines 20-30 list several places where that plan is out of date. Wherever they differ, follow DTS.
7. **The Pro features checked differ slightly.** DT-IAP-02 checks Start run, Body Scan and the full program library (DTS lines 2139-2140). MB step 2 also lists meal planning and the AI Coach (MB line 127). The AI Coach is off on the first build anyway (TFG line 7).

