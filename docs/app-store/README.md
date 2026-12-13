# App Store submission drafts (E-21a)

Drafts of everything the founder enters in App Store Connect for the first iOS submission, written from the code on
11 December 2026. **All of it is draft.** The founder decides the wording and counsel or the release professional
signs it off (dd-reports item E-21b) before anything is entered. Nothing here has been submitted, uploaded or
entered anywhere.

| File | What it is |
|---|---|
| [`DESCRIPTION.md`](DESCRIPTION.md) | App name options, subtitle, promotional text, description (with the subscription disclosure), keywords, What's New, other listing fields; character counts computed by script |
| [`REVIEW_NOTES.md`](REVIEW_NOTES.md) | Notes for App Review: demo account (placeholders only), where to buy and restore, account deletion, permission explanations matching `Info.plist`, AI switched off, faith content, server-switched features |
| [`PRIVACY_ANSWERS.md`](PRIVACY_ANSWERS.md) | App Privacy ("nutrition label") answers per data type, with evidence paths and items for counsel |
| [`AGE_RATING.md`](AGE_RATING.md) | Age rating questionnaire answers with reasoning and the likely rating |
| [`SCREENSHOTS.md`](SCREENSHOTS.md) | Required sizes, the screens to show, and the opt-in capture job (`e2e/store-screenshots.spec.ts`, `scripts/ux/store-screenshots.sh`) |

## Rules every draft follows

- **Launch state, AI off.** Members get no AI features at launch, so nothing advertises the AI Coach, Biblical AI or
  any other AI feature. If one is switched on later, every file here is revisited first (`REVIEW_NOTES.md`, section 4).
- **Approved prices only:** Pro All Access $24.99 a month and $149.99 a year (`src/lib/domain/plans.ts`).
- **Nothing invented:** no ratings, reviews, testimonials, member numbers or results; no medical claims.
- **No secrets or personal data** in this folder: the repository is public. Demo-account sign-in, support contacts and
  legal URLs are placeholders in `[SQUARE BRACKETS]`.

## Blockers these drafts cannot remove

Support address (T1), final Terms and Privacy Policy and their URLs (P1), trademark clearance of the name (P2), store
products and agreements (S1), the hosted check that AI and Friends are off in production (E-13d), the iPad decision,
and the AI Coach entries still shown on the You tab with AI off (`REVIEW_NOTES.md` R7). See `REVIEW_NOTES.md` section 5 and
`docs/legal-remediation/LEGAL_BLOCKERS_REMAINING.md`.

**Camera-permission text (`ios/App/App/Info.plist`, `NSCameraUsageDescription`):** changed again on 13 December 2026
to name every use the app's code has, including meal and food-label photos sent to the AI provider (both behind
switches that are off for members at launch): "Narrow Gate Fitness uses the camera to scan food barcodes, to photograph meals and food labels for nutrition estimates you confirm (these photos are sent to our AI provider for analysis and not stored), and to take progress and Body Scan photos, which are stored privately for you only." The 11 December wording left out the meal and label
photos because members cannot use them at launch (`REVIEW_NOTES.md` R1); the privacy review preferred a string that
never understates where a photo goes. **Owner decision before submission:** keep this wording, or go back to the
11 December wording and restore this one in the release that switches Meal photo on (`tests/unit/ios-privacy-declarations.test.ts`
then needs the same change).
