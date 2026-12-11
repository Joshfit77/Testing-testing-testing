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

**Camera-permission text (`ios/App/App/Info.plist`, `NSCameraUsageDescription`):** changed on 11 December 2026 to cover
only what members can use at launch: "Narrow Gate Fitness uses the camera to scan food barcodes and to take progress and
Body Scan photos, which are stored privately for you only." If Meal photo (`meal_photo`) is ever switched on for
members, the meal-photo wording must come back in the same release: "Narrow Gate Fitness uses the camera to scan food
barcodes, photograph meals for nutrition estimates you confirm, and take progress and Body Scan photos, which are
stored privately for you only." (and the PERMISSIONS camera line in `REVIEW_NOTES.md` updated to match).
