# Age rating questionnaire answers (DRAFT)

**Status: draft for E-21a. Not approved and not entered.** The founder answers the questionnaire in App Store Connect
and counsel checks it (E-21b). The rating App Store Connect calculates from the answers is the one that counts; the
"likely rating" below is an estimate, not a result.

**Check the live questionnaire first.** Apple changed its age rating system in 2025 (new 13+, 16+ and 18+ levels and
new questions such as Medical or Treatment Information, Health or Wellness Topics, Messaging and Chat, Advertising,
Parental Controls and Age Assurance). This draft follows the question list recorded in
`docs/legal-audit-2026-11-16/09_STORE_COMPLIANCE_CHECKLIST.md` (row A9, which fetched Apple's "Age ratings values and
definitions" page on 16 November 2026). If the questions on screen differ, answer what is on screen and update this
file.

Scope: the app as members get it **at launch**: AI Coach, Biblical AI, Meal photo, Friends & Challenges and
accountability partners switched off on the server (`REVIEW_NOTES.md`, section 4).

## 1. Facts the answers rest on

| Fact | Evidence |
|---|---|
| The service is for adults: sign-up requires confirming "18 or older" and the Terms draft says so | `src/lib/validation/schemas.ts` (`ageConfirmed`: "You must be 18 or older to create an account"); `src/app/legal/terms/page.tsx` |
| The age check is a self-declaration (checkbox and a stated age), not verification | `APP_STORE_COMPLIANCE_CHECKLIST.md`, "Needs counsel": "the age gate is a checkbox plus a stated age" |
| Faith content: the full Bible text (Berean Standard Bible), devotionals, reading plans, prayer journal | `public/bible/bsb/`; `src/app/(app)/faith/` |
| Health and fitness content: training, nutrition, sleep, supplement notes (mentions caffeine and melatonin), sleep factors including "after alcohol" | `src/data/supplements.ts`; `src/lib/domain/sleep-checkins.ts` |
| Not a medical service | Privacy Policy draft, "Not medical advice" (`src/app/legal/privacy/page.tsx`) |
| No member-to-member content at launch: Friends & Challenges and accountability partners are behind strict flags that are off | `src/server/flags.ts` (`FRIENDS_FLAG`, `ACCOUNTABILITY_FLAG`); `LEGAL_BLOCKERS_REMAINING.md`, "Blocks switching Friends & Challenges on" |
| The prayer journal and progress photos are private to the member and never shown to anyone else | Privacy Policy draft; row-level security on `user_id` |
| No AI chat at launch | `AiRelease` in `src/lib/domain/membership.ts`; `REVIEW_NOTES.md` section 4 |
| No advertising | No ad SDK in `package.json`; `PrivacyInfo.xcprivacy` (no tracking) |
| No general web browser: the app shows only its own site (`allowNavigation` is the app's own host); other links leave the app | `capacitor.config.ts` |
| No gambling, contests with prizes or loot boxes; badges and challenges carry no prizes | Badges and challenges in `src/app/(app)/progress/badges`, `src/app/(app)/faith` |

## 2. Answers

Frequency answers use Apple's scale: None, Infrequent/Mild, Frequent/Intense.

| Question | Draft answer | Reasoning | Confidence |
|---|---|---|---|
| Cartoon or fantasy violence | None | Exercise demonstrations are 2D figures doing exercises; combat-sports programs are written training plans | High |
| Realistic violence | **Infrequent/Mild (COUNSEL)** | The Bible text includes historical accounts of war, execution and the crucifixion. The app does not depict them in images. Answering None is arguable for a religious text; Infrequent/Mild is the cautious answer | Low: counsel decides |
| Prolonged graphic or sadistic realistic violence | None | No graphic depiction | High |
| Profanity or crude humor | None | | High |
| Mature or suggestive themes | **Infrequent/Mild (COUNSEL)** | Biblical narratives touch on adultery, death and sin; devotionals discuss them pastorally | Low: counsel decides |
| Horror or fear themes | None | | Medium |
| Sexual content or nudity | None | No images of nudity; progress and Body Scan photos are the member's own and private. Bible passages are text without explicit description in the app's framing. **COUNSEL** may prefer Infrequent/Mild for the Song of Songs and some narratives | Medium |
| Graphic sexual content and nudity | None | | High |
| Alcohol, tobacco or drug use or references | **Infrequent/Mild** | Sleep factor "after alcohol", caffeine and melatonin in supplement notes, wine in Bible passages. No encouragement of use | Medium |
| Medical or treatment information | **Infrequent/Mild** | General fitness, nutrition, sleep and supplement information with a not-medical-advice statement; no diagnosis or treatment | Medium: counsel to confirm with the general-wellness position (`APP_STORE_COMPLIANCE_CHECKLIST.md`, A5) |
| Health or wellness topics | **Yes** | The app's purpose is training, nutrition, sleep and recovery | High |
| Simulated gambling | None | | High |
| Contests | None | Badges and challenges have no prizes | High |
| Gambling (real money) | No | | High |
| Loot boxes | No | | High |
| Unrestricted web access | **No** | The app shows only its own site; it has no address bar or general browsing. Links to other sites open outside the app | Medium: confirm on device that no screen embeds an open web view of other sites |
| User-generated content | **No (at launch)** | Members' journal entries, notes and photos are private to them; nothing a member writes is shown to another member while Friends and accountability partners are off | High for launch; **changes to Yes** if Friends is switched on |
| Messaging and chat | **No (at launch)** | No member-to-member messaging; the AI Coach chat is switched off | High for launch; **changes to Yes** if the AI Coach (AI chat) or Friends messaging is switched on: check how Apple asks about AI chat at that time |
| Advertising | No | | High |
| Parental controls | No | The app is for adults | High |
| Age assurance | **No (COUNSEL)** | The 18+ check is a self-declaration. Whether a self-declaration counts as "age assurance" is for counsel; answering No is the honest default | Medium |
| Made for Kids | No | Do not select the Kids category (`09_STORE_COMPLIANCE_CHECKLIST.md`, A27) | High |

## 3. Likely result (estimate only)

- With the answers above the calculated rating is **likely 13+ or 16+** under the new system; the Infrequent/Mild
  answers for violence and mature themes push it up, and answering None for them would likely bring it down. This is
  an estimate from Apple's published definitions, not a calculation App Store Connect has made.
- **The service itself is 18+** (sign-up and Terms). App Store Connect allows choosing a higher rating than the
  calculated one. **Recommendation for counsel to decide:** either set the store rating to **18+** so the store and
  the Terms agree, or keep the calculated rating and rely on the sign-up check. Setting 18+ narrows who can download
  the app (Screen Time limits) but avoids a mismatch a reviewer or parent could question. Counsel's question already
  recorded: "how an 18+ term sits with a lower store rating" (`09_STORE_COMPLIANCE_CHECKLIST.md`, A9).

## 4. When these answers must be revisited

| Change | Answers affected |
|---|---|
| Friends & Challenges or accountability partners switched on | User-generated content: Yes; Messaging and chat: Yes if members can message; needs the moderation process (`docs/legal/MODERATION_AND_USER_CONTENT_POLICY_DRAFT.md`, guideline 1.2) |
| AI Coach or Biblical AI switched on | Messaging and chat (AI chat), possibly Medical or treatment information (Frequent) |
| Advertising added | Advertising: Yes (not planned) |
| An in-app browser added | Unrestricted web access |
