# Signing-job hardening (E-14a)

Written 11 December 2026 for `.github/workflows/ios.yml`. It covers the `testflight` job, which holds the App Store
Connect API key, and the `archive-check` job, which rehearses the same build without any Apple account. Section 7
(added 13 December 2026) applies the same rules to the Android Play bundle job in `android-play.yml`.

**Status: changed in the workflow file and checked by text tests only.** The signed job has never run with these
changes. A TestFlight run is not authorised, so nothing here is proven on a real signed build. The unsigned
rehearsal (`archive-check`, run by hand with job = `checks`) covers most of it and should be run first. The checklist in
section 5 lists what the person doing the first real signed run must confirm.

## 1. What changed

| Change | Job | Why |
|---|---|---|
| `npm ci --ignore-scripts` instead of `npm ci` | `testflight` and `archive-check` | `npm ci` runs every dependency's install scripts. The signing job holds the key, so no third-party install code should run in it. The rehearsal installs the same way, so a checks run shows whether the signed build works without install scripts. |
| New step "Fetch the Swift packages" (`xcodebuild -resolvePackageDependencies`) before the key is written | `testflight` and `archive-check` | Capacitor's Swift package comes from GitHub (`ios/App/CapApp-SPM/Package.swift`). Fetching it happens before the key exists, not during the signed archive. |
| `-disableAutomaticPackageResolution` on the archive command | `testflight` and `archive-check` | The archive may only use the packages fetched in the step above. It must not resolve or fetch anything itself while the key is on disk. The rehearsal uses the same flag, so a checks run proves the archive works with it. |
| Key directory `chmod 700` (in addition to `umask 077`) | `testflight` | The key file and its folder in `RUNNER_TEMP` can be read only by the runner's user. |
| "Remove the key" also deletes `ExportOptions.plist` | `testflight` | The export options file holds the team ID. It is removed with the key and the exported build, in a step that runs `if: always()`. |
| Comments and guard tests | both | The order of steps, where secrets appear and the runner type are pinned in `tests/unit/release-workflows.test.ts`. |

These were already right before this change and are kept unchanged: the key is written to `$RUNNER_TEMP/asc` under
`umask 077`; secrets are set only in a step's `env:`; the job runs only by hand (`workflow_dispatch`), only for the
owner, and only in the protected GitHub environment `testflight`; the website check runs before anything is signed;
actions are pinned to full commit IDs; checkout keeps no credentials; there is no shared npm cache in the signing job.
Triggers, environment gating, job conditions, the build itself and the upload behaviour are unchanged.

## 2. Packages with install scripts (from `package-lock.json`)

`--ignore-scripts` skips every one of these. Each was reviewed for the signing job. None is needed, so none is run
again by hand. The test "the packages with install scripts are the reviewed ones" fails if this list changes. It also
fails if this document does not name each package.

| Package | What its install script does | Needed to sign? |
|---|---|---|
| The app itself (`postinstall` and `prebuild`: `react-hydration-replay-fix.mjs`) | Patches the copy of React that Next.js bundles, to fix a hydration error on the website (`docs/HYDRATION_418.md`) | No. The signing job builds no web bundle: the iPhone app loads the deployed site at `server_url`. `cap sync` does not use the patched files. |
| `esbuild` | Installs a native binary for the build tool | No. It is a development dependency, used by `vite`/`vitest` and `tsx`. The job runs no tests and no TypeScript scripts. |
| `unrs-resolver` | Installs a native binary for module resolution | No. It is a development dependency of `eslint-import-resolver-typescript` (lint only). |
| `fsevents` | Native macOS file-watching module (optional) | No. It is an optional development dependency of `vite` and `tsx`, used only to watch files. |

These need no install scripts and are used by the job: `@capacitor/cli` (`npx cap sync` reads `capacitor.config.ts`
using the `typescript` package, which is plain JavaScript); the Capacitor plugin packages that
`ios/App/CapApp-SPM/Package.swift` points at in `node_modules` (their Swift sources are compiled by Xcode); and
`capacitor-swift-pm`, which Xcode fetches from GitHub.

If a later dependency adds an install script that the signed build does need, run only that script, by name, in its
own step before the key is written. Record the decision in the table above and in the test. Do not remove
`--ignore-scripts`.

## 3. What runs while the key is on disk

The key exists from "Write the App Store Connect key" until "Remove the key". In that window the job runs only:

1. `xcodebuild ... archive`: Apple's tools. It compiles the app and the Capacitor plugin sources from `node_modules`,
   the same code that ships in the app. With `-disableAutomaticPackageResolution` it should resolve and fetch nothing.
2. `scripts/ios-verify/check-archive.py`: this repository's own script, run with the Mac's `python3`.
3. `xcodebuild -exportArchive`: Apple's tools (signs, and uploads only when upload = true).

No action (`uses:`), npm, npx, node, package manager or download tool runs in that window. The tests pin this.

Secrets: the private key text (`TF_ASC_KEY_P8`) goes only to the presence check and to the step that writes the file.
The key ID, issuer ID and team ID go only to the steps that need them, through `env:`. No secret is set at workflow or
job level or written into a `run:` script.

## 4. What still relies on the hosted runner

- **No temporary keychain.** The job imports no certificate, so it creates no keychain of its own to delete.
- **The login keychain.** Automatic signing with `-allowProvisioningUpdates` may create a signing certificate. If it
  does, Xcode keeps that certificate's private key in the runner's login keychain. The job does not delete it. It is
  removed only because a GitHub-hosted runner is a fresh machine thrown away after each job. The test "runs on a
  GitHub-hosted Mac" therefore requires `runs-on` to be a GitHub `macos-*` label and forbids `self-hosted`. **Never move
  this job to a self-hosted Mac** without first adding a temporary keychain and deleting it in the cleanup step.
- **Certificates in the Apple account.** A certificate Xcode creates is also registered in the Apple Developer account
  and stays there after the runner is gone. Check for it after the first run (section 5).

## 5. First real signed run: checklist for the iOS professional

Run the unsigned rehearsal first: Run workflow, job = `checks`. Do not start the signed run until "Device archive check"
passes, including the archive step with `-disableAutomaticPackageResolution`.

On the first signed run (upload unticked is enough for most of these), confirm from the log and the Apple account:

1. "Install dependencies (no install scripts)" succeeds, and "Point the iPhone app at the deployed app" (`cap sync`)
   succeeds and prints the expected address.
2. "Fetch the Swift packages" downloads `capacitor-swift-pm`.
3. The archive succeeds. Its log shows **no** package fetch or resolution (no "Fetching" or "Resolving" lines for
   `github.com`). If the archive fails because a package is missing, fix the fetch step. Do not remove the flag.
4. The key text never appears in the log. At most the key file's path appears (in `xcodebuild` output), and the
   write step prints only its failure message if the secret is not a `.p8` key.
5. "Remove the key" ran, and it also runs on a failed or cancelled run. Cancel one deliberately during the archive to
   see this.
6. Developer account > Certificates: note whether the run created a new certificate, and of which type. If it did,
   record it. Decide whether to revoke certificates the runs no longer need, and whether to sign with a stored
   distribution certificate in a temporary keychain instead. That would be a later change, with its own cleanup.
7. With upload ticked (only when approved): the build appears in App Store Connect > TestFlight with the expected
   version and build number.

If any item fails, record the run number and what was seen, and leave the protections in place while it is fixed.

## 6. How this is checked today

- `npx vitest run --project unit tests/unit/release-workflows.test.ts`: text checks of the workflow. They check
  `--ignore-scripts` in both jobs, the reviewed install-script list, the step order (fetch, then key, then archive),
  `-disableAutomaticPackageResolution` on both archives, the always-run cleanup right after the last use of the key, no
  third-party code in the key window, secrets on steps only, and a GitHub-hosted `macos-*` runner.
- The `archive-check` job (run by hand) rehearses the install, sync, fetch and archive on a real Mac without signing.
- Not checked anywhere yet: the signed archive, export and upload. Section 5 is how they get checked.

## 7. The Android Play bundle (`android-play.yml`)

Added 13 December 2026. The `bundle` job holds the Play upload key (`ANDROID_UPLOAD_KEYSTORE_BASE64`) and its three
passwords, in the GitHub environment `android-release`. It now follows the same rules as the TestFlight job.

| Change | Why |
|---|---|
| `npm ci --ignore-scripts`, and `package-manager-cache: false` instead of `cache: npm` | No dependency install script runs in the job that signs, and no shared npm cache is restored into it. None of the install scripts in section 2 is needed: the job builds no web bundle (the online edition loads `server_url`, the offline edition is `standalone/index.html`), and `cap sync android` and Gradle use no install-script output. |
| Gradle builds an **unsigned** bundle and APK, with no secret anywhere in the job | Gradle runs build scripts from `node_modules` (each Capacitor plugin's `android/` project). Before, the key file and its passwords were in Gradle's environment while that code ran. Now nothing tells Gradle where a key is (`android/app/build.gradle` signs only when `ANDROID_UPLOAD_KEYSTORE` is set, and the workflow never sets it). |
| One step, "Sign the bundle with the upload key", after the build and the Play checks | It writes the keystore under `umask 077` into `$RUNNER_TEMP/upload-key` (mode 700), signs `app-release.aab` with the JDK's `jarsigner`, deletes the keystore at once and checks that the signature verifies (`jarsigner -verify` also exits 0 for an unsigned file, so its answer is read). The passwords reach `jarsigner` by environment name (`-storepass:env`, `-keypass:env`), never on its command line. Only the shell and `jarsigner` run while the key is on disk. |
| "Remove the upload key" (`if: always()`) right after it | Deletes the folder if signing failed or the run was cancelled. The artifact upload comes after it. |
| Signing only for the owner (`github.triggering_actor == 'Joshfit77'`) | As for TestFlight. Anyone else's run, once the environment lets it start, still builds and checks the bundle, but leaves it unsigned. |
| Secrets set only on the signing step | Never at workflow or job level, never inside `run:` text. |

What still holds and what is left:

- The APK built alongside is used only for the Play checks (`aapt2`, `zipalign`, `readelf`) and is not signed or kept.
- The unsigned build and the signing still share one runner. Code that ran earlier in the job (Gradle, `cap sync`)
  could in principle leave a background process running that waits for the key. Building in one job and signing in a
  second job that only downloads the bundle would close that; it needs `actions/download-artifact` pinned to a
  reviewed commit, which this repository does not use yet.
- `jarsigner` on JDK 21 signs with SHA-384 digests by default. Android and Play accept these; the first real signed
  run should confirm Play Console takes the bundle (below).

First real signed run (no upload to Play happens in the workflow): confirm that "Install dependencies (no install
scripts)", "Sync the web app into the Android project" and the Gradle build succeed; that "Sign the bundle" prints
"Bundle signed with the upload key."; that "Remove the upload key" ran; that the key and passwords never appear in the
log; and that Play Console accepts the downloaded bundle as signed with the registered upload key.

Checked by `tests/unit/release-workflows.test.ts` ("the Android Play signing job"): the install command and cache
setting, secrets on the signing step only, every install, sync, Gradle build and check before it, `jarsigner` with
`-storepass:env`, the owner condition, and the always-run cleanup right after it.
