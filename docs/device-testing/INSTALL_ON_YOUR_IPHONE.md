# Installing Narrow Gate on your iPhone

A plain-English guide for testing Narrow Gate Fitness on your own iPhone. It follows the repository's current checklist (`docs/IPHONE_TESTFLIGHT_CHECKLIST.md`, Steps 0–22) and its longer companion (`docs/TESTFLIGHT_FIRST_BUILD_GUIDE.md`). Where those two disagree with older documents, these two are the ones to follow.

---

## Read this first: where things stand today

As of 11 December 2026, the repository says:

- **Nobody has installed or tested the app on a real iPhone yet.** All 138 device test rows are empty. Nothing in this guide has been proven on a phone.
- **Nothing is deployed.** There is no staging website or staging database yet. You build them in Stages 2 and 3.
- **The repository still records your Apple Developer account as "Blocked" (not done).** If you have already enrolled, skip those steps. *UNVERIFIED: the repository can't tell whether you have.*
- **The release branch is out of date.** The build can only run from the branch `claude/rc-testflight-1`. In the last local copy, that branch was 432 commits behind the latest code. So Step 0 (getting it updated) is a real requirement, not a formality. *UNVERIFIED: GitHub may have changed since 11 Dec 2026, 00:53 UTC.*
- **Payments and the AI coach are off on purpose in this first build.** You can't buy anything in it, and the AI coach shows "temporarily unavailable". That is expected, not a bug.

---

## 1. What you need

### A computer
- **Any computer with a web browser.** The app is built on a Mac that GitHub runs in the cloud, so for the TestFlight route you do **not** need your own Mac or Xcode.
- One step asks you to open a key file in a plain text editor. On a Mac that's **TextEdit**. On Windows it's **Notepad**.
- You only need your own Mac for the optional cable install (section 3).

### An iPhone
- **iOS 16 or later.** That's the oldest version the app supports.
- The test script asks for your main iPhone to be on the current iOS. A second iPhone on iOS 16.x is recommended but optional.
- An Apple Watch (or another app that writes sleep data to Apple Health) is needed only for the sleep tests. It isn't needed to install the app.

### Accounts
| Account | What it's for | Cost |
|---|---|---|
| Your Apple ID, with **two-factor authentication on** | Apple Developer Program, App Store Connect, TestFlight | Free |
| **Apple Developer Program** membership | Lets you send builds to TestFlight | **$99 a year** |
| GitHub (the account that owns the repository) | Builds the app | Free while the repository is public |
| Supabase | The staging database | Free plan |
| Vercel (sign in with GitHub) | The staging website the app loads | Free (Hobby) while the repository is public |
| A password manager | Somewhere safe for keys and passwords | — |

**Only your GitHub account can start a signed build.** The workflow names the repository owner's account. Nobody else can start the build, including a developer, unless the workflow file is changed and that change is reviewed.

### Enrolling in the Apple Developer Program
- Go to **developer.apple.com/programs/enroll**.
- **Individual / Sole Proprietor** is the fastest. The App Store then shows your personal legal name as the seller.
- **Organization** needs a registered company (for example an LLC) and a free D-U-N-S number first. The company's name is then the seller.
- Either works for a private test. If your company will exist within about two weeks, enrolling as an organization saves moving the app later. Ask your attorney or accountant about the company itself.
- Apple can take **from a few minutes to 2 days** to approve you. You can't continue until the welcome email arrives.

### Honest cost and time
| What | Cost |
|---|---|
| Apple Developer Program | **$99 a year** (the only required cost) |
| Supabase, Vercel, GitHub builds, TestFlight | Free while the GitHub repository is **public** |
| If you make the repository **private** | Vercel Pro, about **$20 a month**. GitHub's Mac build minutes count 10 times against 2,000 free minutes a month. One build uses about 100–300 of them. |
| AI and payments | $0 (switched off in this test) |

Vercel also notes that its free Hobby plan is meant for non-commercial use.

**Time, if nothing goes wrong:**
- Apple setup: about 1 hour of clicking, then up to 2 days of waiting.
- Supabase: about 20 minutes.
- Vercel: about 15 minutes.
- GitHub setup: about 10 minutes. Then each build takes about 20–30 minutes, and you run two (a practice and the real one).
- Apple processing: 10–30 minutes.
- On the iPhone: about 30 minutes.

Expect two or three sittings spread over one to three days. If something fails and needs a developer, it will take longer.

---

## 2. The realistic path: TestFlight

This is the recommended route.

1. You set up Apple, a staging database (Supabase) and a staging website (Vercel).
2. GitHub's cloud Mac builds the app, signs it with your Apple key and uploads it to Apple.
3. You install it on your iPhone with Apple's free **TestFlight** app.

**How the app works:** the iPhone app is a shell that opens your staging website. So the website must be live, and it must run exactly the same code version as the build. If it doesn't, the build stops on purpose.

---

## 3. Could you install it straight from a Mac with a cable instead?

Yes, but only in some cases, and it isn't the easy option for you.

- **What it needs:** a Mac with **Xcode 26 or later**, the project set up on that Mac (developer tools such as Node 22), **Developer Mode** turned on on the iPhone (Settings → Privacy & Security), and a deployed staging website for the app to load.
- **The repository's instructions are thin.** They're a short "optional" note in `docs/TESTFLIGHT.md`, and that file is marked as replaced by the current guide. Its branch names and secret names are out of date.
- **UNVERIFIED:** whether a free Apple account (without the $99 membership) can install this app by cable. The app uses Apple Health, which may need the paid membership.
- **When it makes sense:** when a developer is sitting with you, or doing day-to-day testing of changes on their own Mac. For you on your own, TestFlight is the simpler and better-documented route.
- **If you want the cable route,** ask a developer to do it. This guide doesn't cover it step by step, because the repository doesn't.

---

## 4. Step by step

**Golden rule:** never paste a password, key or the text of the `.p8` key file into any chat or email, including chats with Claude or a developer. Each one goes only into the website the step names. If something fails, share only the **step number** and the **error words** you see.

### Stage 0: get the release branch updated (2 minutes for you)

**Step 0. Approve the release branch update.**
- **Where:** your chat with Claude (or ask your developer).
- **Type:** "Yes, update the release candidate."
- **Why:** every later step uses the branch `claude/rc-testflight-1`. Right now it's far behind the latest code (see "Read this first"). Nothing is deployed or merged into `main`.
- **It worked if:** you get a reply saying `claude/rc-testflight-1` was updated, with the commit named.

### Stage 1: Apple

**Step 1. Turn on two-factor authentication.**
- **Where:** iPhone → **Settings** → your name at the top → **Sign-In & Security**.
- **Tap:** **Two-Factor Authentication** → **Turn On**. Skip this if it already says On.
- **It worked if:** it shows **Two-Factor Authentication: On**.

**Step 2. Join the Apple Developer Program.**
- **Where:** **developer.apple.com/programs/enroll** on your computer (or the **Apple Developer** app on your iPhone).
- **Click:** **Start your enrollment** → sign in with your Apple ID → **Individual / Sole Proprietor** (or Organization; see section 1).
- **Type:** your legal name, address and phone number, exactly as on your ID.
- **Pay:** $99 a year.
- **It worked if:** Apple emails you a welcome to the Apple Developer Program. This can take up to 2 days.

**Step 3. Write down your Team ID.**
- **Where:** **developer.apple.com/account** → **Membership details**.
- **Do:** copy the **Team ID** (10 letters and numbers) into your password manager.
- **It worked if:** you have a 10-character code saved.

**Step 4. Register the app's ID.**
- **Where:** developer.apple.com/account → **Certificates, IDs & Profiles** → **Identifiers**.
- **Click:** the blue **+** → **App IDs** → **App** → **Continue**.
- **Type:**
  - Description: `Narrow Gate Fitness`
  - Bundle ID: choose **Explicit**, then type `com.narrowgatefitness.app` exactly.
  - Capabilities: tick **HealthKit** and nothing else.
- **Click:** **Continue** → **Register**.
- **It worked if:** `com.narrowgatefitness.app` appears in the Identifiers list.

**Step 5. Create the app in App Store Connect.**
- **Where:** **appstoreconnect.apple.com** → **Apps**.
- **Click:** **+** → **New App**.
- **Type:**
  - Platform: **iOS**
  - Name: `Narrow Gate Fitness`. If the name is taken, add a word. You can change it later.
  - Language: **English (U.S.)**
  - Bundle ID: pick `com.narrowgatefitness.app`
  - SKU: `NGF001`
  - Access: **Full Access**
- **Click:** **Create**.
- **It worked if:** the app's page opens and has a **TestFlight** tab.

**Step 6. Make your testing group.**
- **Where:** your app → **TestFlight** → **Internal Testing** (left side).
- **Click:** **+** next to Internal Testing.
- **Type:** group name `Josh and John`, then add yourself.
- **To add your co-tester (John):** first invite him under **Users and Access** → **+**, with the **Developer** role. He must accept the email before you can add him to the group.
- **If your account type doesn't offer this,** add him later as an *external* tester. Apple then reviews the build briefly, usually within a day.
- **It worked if:** the group lists your name (and John's once he accepts).

**Step 7. Create the upload key for GitHub.**
- **Where:** App Store Connect → **Users and Access** → **Integrations** → **App Store Connect API** → **Team Keys**. The first time, click **Request Access** and accept.
- **Click:** **+**.
- **Type:** Name `GitHub TestFlight`. Access: **Admin**. Admin is needed so the build can create its own signing certificate.
- **Click:** **Generate**, then **Download API Key**.
  - **Apple lets you download this file only once.** It's named like `AuthKey_ABC123XYZ.p8`.
  - Keep it in a private folder. Not in email. Not in the repository.
- **Copy** the **Key ID** (next to the key) and the **Issuer ID** (top of the page) into your password manager.
- **It worked if:** you have the `.p8` file, a Key ID and an Issuer ID.

### Stage 2: Supabase, the staging database (about 20 minutes)

**Step 8. Create a separate staging project.**
- **Where:** **supabase.com** → sign in or sign up → **New project**.
- **Type:**
  - Name: `narrowgate-staging`
  - Database password: click **Generate a password** and save it in your password manager.
  - Region: the one nearest you.
  - Plan: **Free**.
- **It worked if:** the project dashboard appears after a minute or two.

**Step 9. Create the app's tables. Run this only once, only in this new project.**
- **Find the file on GitHub:**
  1. Open your repository.
  2. Change the branch selector from `main` to `claude/rc-testflight-1`.
  3. Open the `supabase` folder → `setup-all.sql` → click **Raw**.
  4. Press **⌘A** then **⌘C** to copy all of it.
- **Run it in Supabase:**
  1. **SQL Editor** → **New query**.
  2. Click in the editor and press **⌘V**.
  3. Click **Run**.
  The file is large (about 6 MB), so give it a minute or two.
- **It worked if:** it says **Success. No rows returned**.
- **Then check the photo upload limits:**
  1. **New query**.
  2. Paste: `select tgname from pg_trigger where tgname in ('progress_photos_quota', 'body_scan_photos_quota') order by 1;`
  3. Click **Run**.
  4. You should see **two rows**: `body_scan_photos_quota` and `progress_photos_quota`.
- **If you see only one row,** stop and tell your developer. This is what you'd see if Step 0 wasn't done: the old branch has only `progress_photos_quota`.
- **If you see an error,** don't run it again. Send the exact error words. You'll get a version split into smaller parts, or another way to run it.

**Step 10. Sign-in settings.**
- **Where:** Supabase → **Authentication**.
- **Sign In / Providers → Email:**
  - **Secure password change:** on
  - **Email OTP expiration:** `1800`
  - **Email OTP length:** `8` (if offered)
  - **Minimum password length:** `8`
  - Click **Save**.
- **Multi-Factor:** make sure **TOTP (App Authenticator)** is enabled.
- **Skip "Email Templates".** The guide says new free projects can't change them, and the app works without them. *UNVERIFIED: this is a claim about Supabase's own rules that hasn't been checked independently.*
- **Invite John:** your organization (top left) → **Team** → **Invite**, using the email he'll sign up with. If Supabase asks for payment, stop and ask.
- **It worked if:** your values still show after saving, and John appears under Team once he accepts.

**Step 11. Copy three connection values into your password manager.**
- **Where:** Supabase → **Project Settings** (gear icon) → **API Keys**, and **Data API** for the URL.
- **Copy:**
  1. The **Project URL** (starts `https://`, ends `.supabase.co`).
  2. The **Publishable key** (starts `sb_publishable_`). Older projects call it **anon public**.
  3. The **Secret key** (starts `sb_secret_`; click to reveal). Older projects call it **service_role**.
- **The Secret key is a master key.** It goes only into Vercel in Step 12, nowhere else.
- **It worked if:** you have three values saved.

### Stage 3: Vercel, the staging website the app opens (about 15 minutes)

**Step 12. Put the staging website online.**
- **Where:** **vercel.com** → **Sign Up / Log In** → **Continue with GitHub**.
- **Click:** **Add New** → **Project** → find `Testing-testing-testing` → **Import**.
- **Before you click Deploy,** open **Environment Variables** and add exactly these five:

  | Name | Value |
  |---|---|
  | `NEXT_PUBLIC_SUPABASE_URL` | the Project URL |
  | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the Publishable (or anon public) key |
  | `SUPABASE_SERVICE_ROLE_KEY` | the Secret (or service_role) key; tick **Sensitive** |
  | `ERROR_REPORTING` | `on` |
  | `NEXT_PUBLIC_ERROR_REPORTING` | `on` |

- **Add nothing else.** No AI key. No Stripe or RevenueCat key. Leaving these out is what keeps AI and payments off.
- **Click:** **Deploy**.
- **It worked if:** Vercel shows "Congratulations" and an address like `https://testing-testing-testing-xxxx.vercel.app`.

**Step 13. Point the website at the release branch, and tell each side the address.**
1. **Use the release branch:**
   - Vercel → your project → **Settings** → **Git** (on some accounts **Environments** → **Production**) → **Production Branch**.
   - Type `claude/rc-testflight-1` → **Save**.
   - **Deployments** → the newest one → **⋯** → **Redeploy**.
2. **Tell the site its own address:**
   - Copy the address from **Domains**.
   - **Settings** → **Environment Variables** → add `NEXT_PUBLIC_SITE_URL` = that address.
   - **Redeploy** again.
3. **Tell Supabase the address:**
   - Supabase → **Authentication** → **URL Configuration** → **Site URL** = the address.
   - **Redirect URLs** → **Add URL** → the address followed by `/**` → **Save**.
- **It worked if:**
  - In Safari on your iPhone, `https://<your address>/api/health` shows `"app":"narrow-gate-fitness"` and a `commit` value.
  - The address itself shows the Narrow Gate opening.
- **Use the main address, not a "preview" address.** Vercel's preview addresses ask visitors to log in to Vercel, and that would block the app.

### Stage 4: GitHub builds the app (about 10 minutes, then about 30 minutes of waiting per build)

**Step 14. Create the protected "testflight" environment and add the four secrets.**
- **Where:** **github.com** → the repository `Testing-testing-testing` → **Settings** → **Environments**.
- **Click:**
  1. **New environment** → name it `testflight` → **Configure environment**.
  2. **Required reviewers:** tick it and add yourself.
     - Leave **Prevent self-review** *unticked*. Otherwise you couldn't approve your own builds.
     - *Untick* **Allow administrators to bypass configured protection rules**.
     - Click **Save protection rules**.
  3. **Deployment branches and tags:** choose **Selected branches and tags** → **Add deployment branch or tag rule** → type `claude/rc-testflight-1` → **Add rule**.
  4. **Environment secrets** → **Add environment secret**, four times. Use these exact names:

  | Secret name (type exactly) | What to paste |
  |---|---|
  | `TF_APPLE_TEAM_ID` | your Team ID (Step 3) |
  | `TF_ASC_KEY_ID` | the Key ID (Step 7) |
  | `TF_ASC_ISSUER_ID` | the Issuer ID (Step 7) |
  | `TF_ASC_KEY_P8` | the whole text of the `.p8` file (see below) |

- **For `TF_ASC_KEY_P8`:**
  1. Right-click the `.p8` file → **Open With** → **TextEdit**.
  2. Press **⌘A**, then **⌘C**.
  3. Paste all of it, including the `-----BEGIN PRIVATE KEY-----` and `-----END PRIVATE KEY-----` lines.
  4. Don't convert it to "base64". Older documents say base64 still works; it doesn't any more.
- **Put these only here.** Never under **Settings → Secrets and variables → Actions**. If you ever saved Apple secrets there (named `APPLE_TEAM_ID` or `ASC_…`), delete them. Those older names are out of date.
- **It worked if:** the `testflight` environment shows 1 protection rule, 1 branch rule and 4 secrets. GitHub never shows a secret's value again after you save it. That's normal.

**Step 15. Practice build: signed, but not sent to Apple.**
- **Where:** the repository → **Actions** → **iOS** (left list).
- **Click:**
  1. **Run workflow** (right side).
  2. **Branch:** choose `claude/rc-testflight-1` **first**. The boxes below then match that branch.
  3. **job:** `testflight`
  4. **server_url:** your Vercel address, starting `https://`
  5. **upload:** leave it **unticked**.
  6. Click the green **Run workflow**.
  7. The run shows **Waiting for review**. Open it → **Review deployments** → tick `testflight` → **Approve and deploy**. Nothing is signed before you approve.
- **It worked if:** after about 20–30 minutes the run shows a **green check**. Nothing went to Apple. This proves your secrets and Apple signing work.

**Step 16. The real build: signed and uploaded to TestFlight.**
- **Do:** the same as Step 15, including **Approve and deploy**, but this time **tick upload**.
- **This is the step that sends the app to Apple.** Only you start it and approve it.
- **It worked if:** the run is green and its last lines say "Uploaded build … It appears in App Store Connect > TestFlight after Apple finishes processing."

### Stage 5: on your iPhone (about 30 minutes)

**Step 17. Wait for Apple.**
- **Where:** App Store Connect → your app → **TestFlight**.
- **It worked if:** the build shows **Ready to Test**. This usually takes 10–30 minutes after Step 16.
- You shouldn't be asked about export compliance; the app already answers it. If you are asked anyway, note it and tell your developer.

**Step 18. Give the build to your group, then install it (see section 6).**

**Step 19. Create your account in the app.**
1. Open Narrow Gate Fitness → **Enter Narrow Gate** → **Create an account**.
2. Type your email and a password of at least 8 characters.
3. Tap the link in the confirmation email. Safari opens and says the link was processed.
4. Go back to the app and **sign in**.
- **It worked if:** you reach the first onboarding screen.

**Step 20 (optional). Make yourself admin and give yourself Pro, without paying.**
- **Where:** Supabase → **SQL Editor** → **New query**.
- **Do:** paste the SQL from "Admin and Pro for testing" in `docs/TESTFLIGHT_FIRST_BUILD_GUIDE.md`, put your email in place of `you@example.com`, then click **Run**.
- **It worked if:** it says `UPDATE 1` and `INSERT 0 1`, and Pro features open in the app.
- The first time you open **Admin** in the app, set up an authenticator app. Follow `docs/security/ADMIN_MFA.md`.
- This SQL was tested on a local copy only, not on your staging project.

**Step 21. Run the 18 checks and write down what happens.**
- **Where:** "What to test on the iPhones" in `docs/TESTFLIGHT_FIRST_BUILD_GUIDE.md`.
- **For each check:** write **pass** or **fail**.
- **For each failure, also write:** what you did, what you expected, what happened, your iPhone model and iOS version. Take a screenshot.
- **Password reset:** start it in **Safari** on the staging address, not in the app (see section 7).
- **Don't buy anything.** Purchases are off in this build.

**Step 22. Close the door behind you.**
- **Where:** Supabase → **Authentication** → **Sign In / Providers**.
- **Do:** turn off **Allow new users to sign up** → **Save**. Do this only after you and John have both created accounts.
- **It worked if:** signing up with a new email is refused.

---

## 5. How to know each stage worked (quick list)

| Stage | Sign of success |
|---|---|
| Apple | Welcome email; 10-character Team ID; bundle ID in Identifiers; app page with a TestFlight tab; `.p8` file, Key ID and Issuer ID saved |
| Supabase | "Success. No rows returned"; the trigger check shows **two** rows |
| Vercel | `/api/health` shows `"app":"narrow-gate-fitness"`; the address shows the Narrow Gate opening |
| GitHub | Environment shows 1 protection rule, 1 branch rule, 4 secrets; practice run green; real run green with "Uploaded build …" |
| iPhone | Build says "Ready to Test"; the app is on your home screen with an orange dot; you reach onboarding |

---

## 6. Installing the TestFlight build on your iPhone

1. **On your computer:** App Store Connect → your app → **TestFlight** → **Internal Testing** → `Josh and John` → **Builds** → **+** → pick the build. It may already be there.
2. **On your iPhone:** open the **App Store** → search **TestFlight** → **Get**.
3. Open the TestFlight invitation email on the iPhone, or just open the TestFlight app.
4. Tap **Accept** → **Install**.
5. **It worked if:** **Narrow Gate Fitness** is on your home screen with a small orange dot. The dot marks a TestFlight (beta) app.

---

## 7. What commonly goes wrong, and what to do

**Apple**
- **No welcome email yet.** Apple can take up to 2 days. Wait. You can't skip ahead.
- **App name taken.** Add a word to the name. You can change it later.
- **Lost the `.p8` file.** Apple won't let you download it again. Stop and ask a developer what to do.
- **Can't add John as an internal tester.** He must first accept the Users and Access invitation (Developer role). If that isn't possible, use an external tester. That needs a short Apple review.

**Supabase**
- **Error when running `setup-all.sql`.** Don't run it again. Send the exact error words.
- **The trigger check shows one row, not two.** The release branch is probably still the old one. Tell your developer before going on.
- **Emails don't arrive.** The free email sender delivers only to people in your Supabase team, and only about 2 emails an hour for the whole project. Space out sign-ups and password resets. Check that John was invited under Team.
- **Password reset doesn't work from inside the app.** This is known. Start the reset in **Safari** on your staging address → **Sign in** → **Forgot password?** Open the email on the same iPhone, set the new password in Safari, then sign in with it in the app.

**Vercel**
- **The app asks for a Vercel login.** You used a preview address. Use the main (production) address.
- **`/api/health` doesn't show `narrow-gate-fitness`.** Check the Production Branch is `claude/rc-testflight-1` and that you redeployed.

**GitHub build turns red.** Open the run, find the red step, and send its **name** and **error line**. No secrets are ever printed in the log. Common red steps:

| Red step | Likely cause | What to do |
|---|---|---|
| "Check secrets (environment "testflight")" | A secret is missing, misspelled, or saved under repository secrets instead of the environment | Check the four `TF_…` names in **Settings → Environments → testflight** |
| "Check the deployed app the iPhone app will load…" | The website isn't running the same code as the build, or the address is wrong | Vercel → **Deployments** → newest → **⋯** → **Redeploy**. Wait for it to finish, then run the build again. Check `server_url` starts with `https://`. |
| "Write the App Store Connect key" | The `.p8` text was pasted incompletely or as base64 | Paste the whole file again, including the BEGIN and END lines |
| "Xcode and the iOS SDK meet App Store Connect's minimum" | GitHub's cloud Mac has the wrong Xcode | Needs a developer |
| Any other step | — | Send the step name and error line to a developer |

**Other GitHub problems**
- **The run sits on "Waiting for review".** That's normal. Open it → **Review deployments** → **Approve and deploy**.
- **The testflight job doesn't run at all.** Check that you chose branch `claude/rc-testflight-1` and job `testflight`, and that you started it from the owner's GitHub account.
- **Running the build again after a failure.** **Re-run jobs** is fine. Each attempt gets its own build number, so Apple won't reject it as a repeat.

**On the iPhone**
- **The AI coach says "temporarily unavailable".** Expected. No AI key is set.
- **Purchases are unavailable.** Expected in this first build.

---

## 8. Apple sandbox tester account (for purchase tests, with no real money)

**Important: you can't run purchase tests on the first build.** No payment keys are set and no products exist yet, so all 14 purchase tests (DT-IAP) will be marked **Blocked**. You can create the sandbox account now. It will only be useful after a developer sets up payments (see section 10).

**The rules**
- **Never use a real card anywhere.** Purchases in a TestFlight build go through Apple's "sandbox" (Apple's practice store). They're free, and subscriptions renew faster than normal.
- **If an Apple purchase sheet does not say it's a sandbox or TestFlight purchase, cancel it and stop.**

**Create the sandbox tester**
1. **Where:** App Store Connect → **Users and Access** → **Sandbox**.
2. Add a tester for each person who will test purchases.
3. Use an email address that is **not already an Apple Account**.
4. **It worked if:** the tester is listed under Sandbox.

**Sign in on the iPhone**
1. **Where:** iPhone **Settings** → **App Store** → **Sandbox Account**.
2. Sign in with the sandbox tester.
3. Sign in only in this Sandbox Account spot. Don't replace the main Apple ID at the top of Settings.

*UNVERIFIED:*
- The repository gives the Settings path above. On your iOS version this option may be somewhere else, or may not show until later. If you can't find it, ask a developer rather than guessing.
- The device test script says the sandbox account is needed for builds installed from Xcode, and that TestFlight purchases are sandbox purchases anyway. The setup guide says to sign in on each iPhone. Which applies to you hasn't been tested.

**Two different accounts. Don't mix them up.**
- The **sandbox Apple account** is for Apple's practice store.
- Your **Narrow Gate app account** (the email you sign up to the app with) is separate.
- A sandbox purchase only unlocks Pro if your **app account** is on the server's "Sandbox testers" allow-list. An admin adds it in the app: **Admin → Subscriptions → Sandbox testers** → enter the account's email → **Add tester**.

---

## 9. Finding the build number to record

The build number has the form **run number.attempt**, for example **57.1**. A re-run of the same run becomes **57.2**. The version is **1.0.0**.

**Where to find it:**
- **The GitHub run:** the last lines of a successful upload say "Uploaded build **57.1** (version 1.0.0)".
- **App Store Connect** → your app → **TestFlight:** the build listed as "Ready to Test".

**Where to record it:** the "Build to test" table in `docs/device-testing/DEVICE_TEST_SCRIPT.md`. Fill in:
- TestFlight build number
- App version (expected 1.0.0)
- Deployed site address (your Vercel address)
- Deployed commit: open `https://<your address>/api/health` and copy the `commit` value
- Whether sandbox purchases count for this tester (for the first build: no, purchases are off)
- Tester; main device model and iOS version; second device; Apple Watch or sleep source; test dates

Record the build number **and** the deployed commit with every result. A fix to the website can reach the app without a new build, so both numbers matter. Only results from a real iPhone count. Simulator and browser results don't.

---

## 10. What you can't do yourself (needs a developer)

- **Step 0:** updating the release branch `claude/rc-testflight-1`. You only approve it.
- **Fixing a red build step** beyond the redeploy and secret checks in section 7.
- **A `setup-all.sql` error,** or the trigger check showing one row.
- **Letting anyone else start a signed build.** The workflow file must be changed and reviewed.
- **The cable install from Xcode** (section 3).
- **Everything needed for purchase tests:**
  - the App Store subscription products (`ngf_pro_monthly`, `ngf_pro_yearly`)
  - the RevenueCat project, offering and webhook
  - the payment keys on the staging website
  - deciding whether the build needs an In-App Purchase capability added
- **Turning on the AI coach.** It needs an Anthropic key and your approval of the spending.
- **Setting up a proper email service** (SMTP) before inviting more testers.
- **Correcting the older documents,** which are now wrong (see below).

---

## 11. Out of date or unverified: be careful

**Older documents you should not follow.** These are `docs/TESTFLIGHT.md`, `docs/TESTFLIGHT_SETUP_GUIDE.md`, `docs/TESTFLIGHT_STEPS.md`, `docs/STAGING_ENVIRONMENT.md` and `docs/INSTALL.md`. Where they differ from this guide, they're wrong:
- **Secret names.** They say `APPLE_TEAM_ID` / `ASC_…` as repository secrets. The current names are the `TF_…` names, as environment secrets.
- **Base64.** They say "base64 still works". The current build rejects it.
- **Build branch.** They name `release/rc-2026-11-04` or `security/payment-hardening-prelaunch`. The current branch is `claude/rc-testflight-1`.
- **Code mismatch.** They say the build only warns if the website runs different code. It now fails.
- **Sandbox setting.** Two of them recommend setting `REVENUECAT_ALLOW_SANDBOX=true` on staging. Your staging site counts as a Vercel "production" site, and there the code ignores that setting. Only the sandbox tester allow-list works.
- **Old `ios.yml` on `main`.** Some warn that `main` has a dangerous old build file. That warning is now out of date.
- **Device test plan.** The device test script lists five places where the older device test plan is wrong:
  - the rest timer does send a notification;
  - "Sync Apple Health" is on My Progress, not Profile;
  - the export behaviour isn't defined;
  - the web-subscriber message wording is different;
  - the location permission order is different.

**UNVERIFIED (not yet shown on a real device or checked):**
- Whether the release branch on GitHub has been updated since 11 Dec 2026.
- Whether you've already enrolled with Apple or built anything for staging.
- Whether a free Apple account can install this app by cable.
- Whether picking photos inside the app needs an extra permission message. The app has none for the photo library.
- Supabase's rule that new free projects can't change email templates.
- Where the Sandbox Account setting is on your iOS version.
- Whether the device test script's expected wording still matches the current app.
- The iOS Simulator check hasn't run on the current code (GitHub Mac capacity). It doesn't block the build, but it's an unchecked step.

---

## 12. Open questions

1. Has the branch `claude/rc-testflight-1` on GitHub been updated since the last local copy? Locally it was 432 commits behind, and its database file had only one of the two photo-limit triggers.
2. For purchase tests, should staging leave `REVENUECAT_ALLOW_SANDBOX` unset and rely only on the sandbox tester allow-list? On this kind of staging site, the code ignores `true`.
3. Does Apple's sandbox purchasing need the **Paid Apps agreement** (banking and tax forms) signed first? The documents contradict each other. It's the first thing to check if products don't load.
4. Does the build need an **In-App Purchase capability** added, or is it automatic? Only a sandbox purchase on a real iPhone can settle this.
5. Have you already enrolled in the Apple Developer Program, or created any staging setup? The repository still records both as not done.
6. Should the older documents and `docs/INSTALL.md` be corrected? Their secret names, base64 claim, branch names and `main` warning are wrong. Correcting them needs separate approval.

---

*Sources: `docs/IPHONE_TESTFLIGHT_CHECKLIST.md`, `docs/TESTFLIGHT_FIRST_BUILD_GUIDE.md`, `.github/workflows/ios.yml`, `docs/device-testing/DEVICE_TEST_SCRIPT.md` (setup and purchase sections), `docs/TESTFLIGHT.md` (cable-install note only), `docs/TESTFLIGHT_STEPS.md` (the "no Mac needed" and sandbox-tester sections only), and the research map dated 11 Dec 2026 (branch `claude/sharp-cray-8y0uuv`, commit 01b30fa0).*
