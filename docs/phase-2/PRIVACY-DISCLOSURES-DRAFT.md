# Privacy policy: draft wording for legal review (Phase 2)

Prepared 2 December 2026 by engineering for counsel. **This is a draft, not legal advice, and nothing here has been
published or reviewed.** The live policy (`src/app/legal/privacy/page.tsx`) was not changed in Phase 2. It is
versioned: any change to it needs a new version number and date (`tests/unit/legal-versions.test.ts`), which is a
decision for the founders with counsel.

Each section gives the facts as they are in the code, a draft sentence, and the questions only counsel can answer.

## 1. Street maps under run and walk routes (founder approval B)

**Status.** Built. On in the private preview. **Off in production**, and it must stay off until this wording is
reviewed and published and the map has been checked on real phones (`.env.example`, `docs/premium-ux/MAP-PROVIDERS.md`).

**The live policy today says** the saved route "is not passed to anyone other than the providers that run the
service". That stays true: the route is not passed to the map provider. But the member's device would ask a new third
party for map pictures of the area, which the policy does not yet mention.

**Facts.**

| Question | Answer | Where checked |
|---|---|---|
| Who is the provider? | OpenFreeMap (free public service, no account, no contract, no uptime promise). Map data is from OpenStreetMap through OpenMapTiles. | `APPROVED_MAP_PROVIDER` in `src/lib/domain/map-style.ts` |
| When does a device contact it? | Only while a route map is on screen: a run or walk being recorded, one just finished, or a saved one being viewed. Never in the background and never on other screens. | The map is used in two places only: `src/components/run/gps-recorder.tsx` and `src/app/(app)/run/activities/[id]/page.tsx` |
| What does the device ask for? | The map's style file, then map tiles, lettering and icons for the area on screen. A tile address names a square of the map by zoom level, column and row. | MapLibre GL JS |
| How precise is that? | Not verified here (the sandbox cannot reach the provider). OpenMapTiles data is published down to zoom 14, where a tile is about 2.4 km wide at the equator and about 1.7 km at 45° latitude. If so, the provider can tell which square of that size is being viewed, not a point. | To confirm on a device, see the checklist in `MAP-PROVIDERS.md` |
| Does the provider receive the GPS points, the route, distance or pace? | No. They are drawn by the app from data already in the page. | `tests/unit/map-style.test.ts`, "what the map provider can learn" |
| Does it receive who the member is? | No account detail, no cookies and no sign-in token are sent. Like any website it sees the device's IP address, the time and the browser's description. | Same test |
| Does it learn which page or which run? | No. The browser tells it the site's name at most, never the page address. | `Referrer-Policy: strict-origin-when-cross-origin` |
| During a recording? | The map follows the member, so tiles for the squares they move through are requested as they go. The provider could therefore follow a rough path, square by square, for an IP address. | `live` in `run-map-gl.tsx` |
| If the provider is down or blocked? | The route is drawn on a plain background and the app says the street map could not load. | `tests/unit/run-map.test.tsx` |
| Does Narrow Gate Fitness store anything new? | No. | |

**Draft wording** (for the list of what is collected, after the GPS item):

> When you look at a route map, the street map behind your route comes from OpenFreeMap, a free public map service
> built on OpenStreetMap data. To show it, your device asks OpenFreeMap for map pictures of the area on screen. That
> request tells OpenFreeMap roughly which area is being viewed (a square about a mile or two across), your device's
> IP address and the time. We do not send OpenFreeMap your GPS points, your route, your name, your email address or
> your account. If the street map cannot load, your route is still shown on a plain background.

**Draft wording** (for the list of providers):

> OpenFreeMap (street maps under run and walk routes): receives map requests from your device as described above.
> We have no contract with OpenFreeMap and do not send it personal data from our servers.

**Questions for counsel.**

1. Is OpenFreeMap a recipient that must be named, and is an IP address plus an approximate area "precise location"
   under the laws that apply (GDPR, UK GDPR, CCPA/CPRA, US state health-data laws such as Washington's)?
2. Does this need consent before the first map is shown, or is notice in the policy enough? The app can add a
   one-time notice or a switch on the run screen if needed (not built).
3. Where are OpenFreeMap's servers, and is an international-transfer statement needed? Not verified by engineering.
4. OpenFreeMap's own privacy statement and terms should be read at source. Engineering read the provider's public
   repository only (`MAP-PROVIDERS.md`).
5. Apple's App Privacy answers and Google's Data safety form: does this change "Location" or "Data shared with
   third parties"?

## 2. Biological sex

**Facts.** New members are asked for biological sex, Male or Female, during onboarding, with the reason shown: it is
used for calorie estimates (the Mifflin-St Jeor equation) and the minimum calorie level. The third answer, "Prefer not
to say", is no longer offered. Accounts that already had no answer keep it: nothing was assigned for them, they are
asked to choose under Goals & training preferences, and until they do their estimate is shown as a midpoint with its
range. The answer is visible only to the member. It is included in the context sent to the AI coach only for members
who have allowed AI. It is in the data export and is deleted with the account.

**The live policy today says:** "sex (male, female or not specified, used only for calorie estimates)". This is still
accurate for older accounts.

**Draft wording:**

> Biological sex (male or female), used only to estimate your calorie needs. Accounts created before December 2026
> may have no answer on file until you choose one.

**Questions for counsel.** Is biological sex "sensitive" or "health" data under the laws that apply, given that it
is used for a physiological estimate? Does the wording shown at the question meet the notice required?

## 3. Awards that stay earned (founder approval C)

**Facts.** When a member reaches an achievement or a rank, one row is recorded: member, award, level, the milestone in
words, the date earned and when it was recorded (`member_awards`). It stays if the member later deletes the workouts,
meals or journal entries that earned it. It holds no workout, food or journal content. Only the member can read it.
It is in the data export and is deleted with the account.

**Draft wording:**

> Achievements and ranks you earn are recorded with the date you earned them. They stay on your account if you later
> delete the activity that earned them, and are deleted when you delete your account.

**Question for counsel.** A Faith rank records that the member took part in faith activity on a number of days. Is
that "religious belief" data needing special treatment where such laws apply? (The app has recorded faith activity
since launch; the stored award is new.)

## 4. Unfinished opening questions

**Facts.** If a new member leaves the opening questions unfinished, the answers so far are kept on the account
(`onboarding_drafts`, at most 4 KB) so they can carry on later or on another device. The row is deleted when the plan
is built, and with the account. It holds only the answers the member typed: name, age, biological sex, height, weight,
goals, experience, equipment, schedule and diet preferences. No spiritual questions are asked.

**Draft wording:** none proposed; the live policy's "Training profile" item already lists these. Counsel to confirm.

## 5. Meal photo (founder approval A)

**Facts.** Meal photo is built and switched off for members. Membership screens no longer promise it. The live
policy still says: "A meal photo you choose to send for a calorie estimate is sent to our AI provider". That sentence
describes something members cannot do today.

**Question for counsel.** Leave the sentence (it is harmless and will be needed on release), or remove it until
release? Reading a food label from a photo, which is released, is covered by the same consent.

## 6. Prayer-journal entries and the AI Coach

**Facts.** A journal entry reaches the AI Coach only when the member has given the general AI permission, has given
the separate journal permission, and has marked that entry. Until Phase 2 there was a fourth condition, that faith
content was switched on. That setting no longer exists. When the database change is applied, any account that had
faith content off has its journal permission withdrawn and its marks cleared, so nothing starts being shared that was
not shared before (`docs/phase-2/DATABASE.md`). No entry is deleted.

**Question for counsel.** Should affected members be told that the permission was withdrawn (an in-app note or an
email), or is leaving it off, which shares less, enough?

## 7. Nothing new

- **Christian identity.** The setting that switched faith content off was retired. No new data is collected, and no
  spiritual question is asked at sign-up. Reminder schedules and delivery remain the member's choice.
- **Preview version indicator.** Shown only in the private preview. It shows the build's phase, branch, commit and
  time, and no personal data.
