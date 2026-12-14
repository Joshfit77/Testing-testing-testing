# iPhone backups and local purchase testing (Mac)

You need a Mac with Xcode for both checks, and an iPhone for the first. Neither costs anything or charges anyone.
Claude wrote the code and the files. It could not compile the Swift here or run Xcode, so these results must come
from you or an iOS engineer. The free iOS check on GitHub compiles the Swift (job = `checks`).

## 1. The app's stored data stays out of backups (SEC-10, KI-21)

**What the code does.** `ios/App/App/AppDelegate.swift` (`WebDataBackupExclusion`) marks the web view's folders
`Library/WebKit` and `Library/Cookies` as excluded from iCloud and computer backups. It does this at launch and each
time the app goes to the background, because the web view creates those folders only when it first stores something.

Those folders hold:
- the sign-in session;
- unsent workout drafts;
- cached pages.

The recorded-route journal (`Library/Application Support/run-journal`) was already excluded. Caches are never backed up.

**What it costs the member.** After restoring a backup onto a phone, the member signs in again. A draft that had not
reached the account yet stays only on the old phone. Drafts are saved to the account as the member logs sets, so in
practice that is the last few seconds of a workout at most.

**How to check it:**
1. Install a build from this commit or later.
2. Sign in, start a workout, log two sets and leave it unfinished.
3. Send the app to the background (swipe home), then open it again.
4. Connect the iPhone to the Mac. In Finder, select the iPhone. Choose "Back up all of the data on your iPhone to
   this Mac", leave "Encrypt local backup" **off** for this test only, and click Back Up Now.
5. Open the backup with a backup browser (for example iMazing's free viewer, or `sqlite3` on the backup's `Manifest.db`).
   Look for the app's domain, `AppDomain-<bundle id>`.
6. **Expected:** no `Library/WebKit/...` or `Library/Cookies/...` entries, and no `run-journal` entries.
   `Library/Preferences/<bundle id>.plist` may appear; the app's own code writes no member data there.
7. Delete the unencrypted backup afterwards (Finder, Manage Backups, Delete).

Record the result in `device-test-results.csv` under DT-BACKUP-01 (and the restore onto a second iPhone under DT-BACKUP-02). If WebKit entries still appear, tell Claude which paths.
Some iOS versions keep web data under a different folder name, and Claude can add it.

## 2. Purchases in Xcode without App Store Connect (StoreKit file)

`ios/App/NarrowGateFitness.storekit` describes the two products exactly as App Store Connect will have them:
- one group, "Pro All Access";
- `ngf_pro_monthly` at $24.99 a month and `ngf_pro_yearly` at $149.99 a year;
- no trial and no offers.

`tests/unit/storekit-config.test.ts` keeps the file in line with the server's product ids and the approved prices.

**What it tests.**
- The purchase sheet, the paywall showing both prices, and Cancel.
- A failed purchase (Editor, Fail Transactions) and an Ask to Buy wait.
- Restore, and a renewal speeded up (Editor, Subscription Renewal Rate).

**What it does not test.**
- The member's plan on the account. Purchases made through this file never reach Apple's servers, so RevenueCat
  cannot verify them and the server never grants Pro.
- The full chain (store, RevenueCat, webhook, entitlement). That needs the sandbox test in
  `PAYMENTS_SANDBOX_VS_PRODUCTION.md` with a TestFlight build.

**Already set up in the repository.** The shared scheme `ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme`
uses `NarrowGateFitness.storekit` when Xcode runs the app (Product, Run), and only then. It is not used for an
archive, so TestFlight and App Store builds talk to the real App Store as before, and the file is not part of the app
target, so it never ships inside the app. The scheme switches nothing on: purchases stay off until the owner sets the
RevenueCat keys on the server the app loads (`docs/MOBILE_BILLING.md`). `tests/unit/storekit-scheme.test.ts` checks
all of this. The scheme has not been opened in Xcode yet: Claude cannot run Xcode, so the first person to open it on
a Mac should confirm step 2 below and tell Claude if Xcode shows something else.

**How to use it:**
1. Open `ios/App/App.xcodeproj` in Xcode (the project uses Swift Package Manager, so there is no workspace).
2. Check Product, Scheme, Edit Scheme, then Run, then Options: StoreKit Configuration should already read
   `NarrowGateFitness.storekit`. If it reads "None" (an Xcode version that resolves the path differently), choose the
   file there; Xcode then rewrites the scheme, and the changed `App.xcscheme` is worth sending to Claude.
3. The app loads a website, so point it at a server with purchases set up for testing (`docs/MOBILE_BILLING.md`, the
   sandbox settings). With purchases off on that server, the paywall shows no store prices, as intended.
4. Run on the Simulator or a connected iPhone. Open the paywall in the app and buy, cancel and restore. Watch
   Debug, StoreKit, Manage Transactions. Record results under DT-IAP-17 and DT-IAP-18 in `device-test-results.csv`.
