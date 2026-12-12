# Narrow Gate Fitness design system

Written 2026-11-15 from the code as it is, palette updated 2026-12-12 for Phase 6 (Tailwind CSS 4, tokens in `src/app/globals.css`, shared components in
`src/components/ui/`). This is the specification later screen work follows. It describes what exists, what was tightened
on this date, and what is still inconsistent. It is not a redesign.

## Tokens (`src/app/globals.css`)

Phase 6 palette (12 December 2026). Contrast ratios were measured with the WCAG 2 formula on the page / card / raised
surfaces.

| Role | Token / class | Value | Contrast (page / card / raised) |
|---|---|---|---|
| Page background | `background` | `#080808` | |
| Card surface | `card` | `#101010` | |
| Raised surface (inputs, popovers, secondary buttons) | `elevated` | `#171717` | |
| Divider and border | `border` | `#292929` | 1.4 (decorative only) |
| Brand accent | `gold` | `#c9a45c` | 8.5 / 8.1 / 7.6 |
| Accent text on dark | `gold-highlight` | `#e4c783` | about 12 |
| Quiet accent (hover borders) | `gold-muted` / `bronze` | `#8c6a2f` | |
| Wordmark | `champagne` | `#f1dfa8` | |
| Text | `foreground` | `#f5f5f5` | 18.4 / 17.5 / 16.4 |
| Secondary text | `muted-foreground` | `#a6a6a6` | 8.2 / 7.8 / 7.4 |
| Tertiary text (hints, timestamps) | `subtle-foreground` | `#858585` | 5.4 / 5.2 / 4.9 |
| Success fill / success text | `success` / `success-foreground` | `#4caf82` / `#5fc49a` | 7.4 / 7.0 / 6.6 |
| Caution (not error) | `warning` | `#d9a441` | about 8.9 |
| Error text and borders / solid error button | `destructive` / `destructive-solid` | `#e05a5a` / `#b93a3a` | 5.5 / 5.2 / 4.9; white on solid 5.6 |
| Error text (softer) | `destructive-foreground` | `#f08a8a` | |
| Steel blue accent (fills, bars, icons) / its text tone | `steel` / `steel-foreground` | `#527fa8` / `#7ba3c9` | 4.7 / 4.5 / 4.2; text 7.6 / 7.2 / 6.8 |
| Forest green accent (fills, tracks) / its text tone | `forest` / `forest-foreground` | `#356b50` / `#6fae8c` | 3.2 / 3.1 / 2.9; text 7.7 / 7.4 / 6.9; white on fill 6.2 |
| Section tone (set by `data-tone`) | `tone` / `tone-text` / `tone-hi` / `tone-lo` | per section, see rule 8 | text 4.5:1 or more on every surface, tested |
| Extra palette accents | `emerald`, `ice`, `purple`, `orange`, `amber`, `premium` | `#4caf82`, `#7baad4`, `#9278b5`, `#c98248`, `#d9a441`, `#e4c783` | |
| Words of Jesus | `red-letter` | `#f0736a` | |

Adjusted from the brief for accessibility: the brief's tertiary grey `#737373` reads at 4.2 / 4.0 / 3.8, below the
4.5:1 needed for text, so `subtle-foreground` is `#858585`. The brief's error red `#e05a5a` is too light to carry white
button text (3.6:1), so solid error buttons keep `#b93a3a`. The steel and forest base tones are too dark for body text
on black, so each has a lighter `-foreground` tone for words; the base forest tone is for filled areas only, never a
thin line on a raised surface (2.9:1). Inside a section, cards are tinted 7% toward the section tone with a 30% border;
a section's lead card (`card-tone`) is tinted up to 14%, and there hint text uses `#939393` so it stays at 4.5:1
(`tests/unit/section-tones.test.ts`).

Left unchanged on purpose: app icons and brand illustrations in `public/`, the native splash colour in
`capacitor.config.ts`, the exercise-demonstration athlete artwork, the Bible highlight colours a member chooses, and the
Nutrition Score band colours (a graded scale with its own meaning).

Radii: `sm` 6 px, `md` 10 px, `lg`/`xl` 12 px, `2xl` 16 px, `3xl` 20 px, `full`.
Fonts: `font-sans` (Inter) for interface text, `font-display` for headings and numbers, `font-serif` for Scripture.
Motion: `fade-in` 0.2 s, `pop-in` 0.26 s, `sheet-in` 0.32 s, `page-in` 0.32 s; all are switched off under
`prefers-reduced-motion`.

## Rules

1. **Gold means action, achievement or brand.** One gold-filled button per screen: the primary action. Secondary actions
   are `secondary` (raised surface) or `outline`. Body text is never gold.
2. **Surfaces step once.** Page → card → raised. No card inside a card inside a card.
3. **Cards are `rounded-2xl` with a `border`; controls inside them are `rounded-xl`; pills are `rounded-full`.**
4. **Type scale.** Page title `text-2xl`/`text-3xl` display; section heading `text-lg` semibold; card title
   `text-base` semibold; body `text-body` (15 px) or `text-sm`; captions `text-xs`. Metrics use `font-display` with
   `tabular-nums`.
5. **Touch targets are 44 px** (`min-h-11`, button `h-11`). Compact buttons keep a 44 px hit area.
6. **Colour is never the only signal.** Success, error and Pro states carry an icon or words.
7. **Scripture is serif, calm, and never decorated.**
8. **Black and gold are the identity; each section has its own tone.** The expanded palette (12 December 2026) gives
   every major area a recognisable colour, set once with `data-tone` (the shell sets it on `<main>` from the route via
   `sectionTone()` in `src/components/shell/nav-config.ts`; Home sets it per card). Inside a tone, `text-tone-text`,
   `bg-tone/NN`, `bg-tone-gradient`, `.tone-rule`, `ProgressRing`, `ProgressBar`, `StatTile`, `Segmented`, `Switch`,
   `Tabs`, outline buttons and single-series charts follow it, and cards and borders take a faint (5% / 22%) tint.
   Primary buttons, focus rings, the Pro badge, achievement medals and Scripture stay gold everywhere.

   | Tone (`data-tone`) | Base | Text shade | Used for |
   | --- | --- | --- | --- |
   | `faith` | `#C9A45C` champagne gold | `#C9A45C` | Faith, Scripture, branding |
   | `premium` | `#E4C783` premium gold | `#E4C783` | Plans & billing, premium highlights |
   | `nutrition` | `#356B50` forest green | `#6FAE8C` | Nutrition, healthy habits |
   | `progress` | `#4CAF82` emerald | `#5FC49A` | My Progress, achievements, positive progress |
   | `train` | `#527FA8` steel blue | `#7BA3C9` | Train, running, cardio, GPS |
   | `hydration` | `#7BAAD4` ice blue | `#7BAAD4` | Water, steps and activity tracking |
   | `sleep` | `#9278B5` muted purple | `#A893C7` | Sleep & Recovery, recovery check-in |
   | `energy` | `#C98248` burnt orange | `#C98248` | Calories, energy, challenges |
   | `streak` | `#D9A441` amber | `#D9A441` | Streaks, milestones, accountability |
   | (none) | gold | gold | Home, calendar, plan, friends, settings |

   Errors and negative trends stay red (`#E05A5A`, `destructive`). Every text shade reads at 4.5:1 or better on the
   page, cards, raised surfaces, the tab bar and its own tinted card, and black labels on each selected pill read at
   4.5:1 (`tests/unit/section-tones.test.ts`). Use one tone per card; nest `data-tone` only to mark a different domain
   inside a card (water on the Nutrition summary, calories on Home). No gradients beyond the shade ramp of one tone.

## Shared components (`src/components/ui/`)

`button` (default, secondary, outline, ghost, destructive, link; sizes default 44 px, sm, lg, icon), `card`, `badge`,
`dialog`, `confirm`, `input`, `label`, `switch`, `tabs`, `segmented`, `progress-bar`, `progress-ring`, `stat-tile`,
`skeleton`, `toaster`. Empty, loading and error blocks are in `src/components/common/states.tsx`.

## What was measured (2026-11-15, `src/app` and `src/components`)

| Finding | Count | Status |
|---|---|---|
| Error text colour typed as a raw hex (`#f08a8a`) instead of the token | 68 | **Fixed**: now `destructive-foreground` |
| Success text colour typed as a raw hex (`#5fc49a`), no token existed | 39 | **Fixed**: new `success-foreground` token |
| Brand gold typed as a raw hex in class names (`#C9A54C`) | 27 | **Fixed**: now `gold` |
| Body size typed as `text-[0.9375rem]` | 94 | **Fixed**: new `text-body` token |
| All-caps labels (`uppercase`) | 309 | Open: too many; to be cut to section eyebrows only, screen by screen |
| Distinct letter-spacing values on those labels | 11 | Open: collapse to two (`tracking-wide`, one eyebrow value) |
| Corner radii in use | 7 | Acceptable: 92 % are `2xl`, `xl` or `full`; the 22 `md`/`sm`/`3xl` uses to be reviewed |
| Other one-off font sizes (`text-[…]`) | 28 | Open |

The four fixes are value-for-value replacements: the rendered colours and sizes are identical, so no screen changed
appearance. They make the next phases a matter of changing a token once.

## Screen review order

1. Design system and Home. 2. Train and the active workout. 3. Nutrition and Faith. 4. AI Coach, Progress and the rest.
5. Regression testing and review on a physical iPhone.

Baseline screenshots for every route (180 for an experienced account, 170 for a new one) were captured on 2026-11-15
with `scripts/ux/capture.mjs` before any screen change. They are not stored in the repository.

### Observed on the baseline, by screen (to act on in order)

| Screen | Observation | Measure |
|---|---|---|
| Home | The verse ran to five lines on a phone and pushed today's workout down | **Fixed**: three lines, whole verse on tap |
| Home | The code-drawn background pictures were rejected | **Removed**; a plain dark panel until the owner supplies seven real photographs |
| Home | Header button reads "Coach" here and "AI Coach" on every other tab | Open |
| Nutrition | Calories and macros sit below the quick actions and the recent-foods list; 4.5 screens long, 1,061 words, 120 controls | Open (phase 3); the order is member-customisable, so the default is an owner choice |
| Faith | 4.6 screens long; 6 controls under 44 px | Tap areas **fixed** (Phase 6 check, 12 Dec 2026); Bible verse rows stay 36 px reading lines on purpose. Length still open |
| Run | 5 controls under 44 px | **Fixed** (none found in the Phase 6 check) |
| Sleep | 4 controls under 44 px | **Fixed** (night links in `3f2a4cf3`; the alarm switch's hidden form checkbox is not a control) |
| You | 3 controls under 44 px | **Fixed** (none found in the Phase 6 check) |
| Program library | 7.7 screens long | Open (phase 4) |

## Checklist for a new or changed screen

The Phase 6 check (12 December 2026) measured every control's effective tap area on 90 routes at iPhone 15 Pro size:
its own box, any invisible `::after` extension, and any label row around it. Run the same questions on new work:

1. Colours come from tokens (`bg-gold`, `text-forest-foreground`), never a typed hex. One gold-filled button per screen.
2. Colour by section, not by hand: rely on the route's tone, or set `data-tone` on a card that belongs to another
   section; use `text-tone-text` / `bg-tone/NN` rather than a named colour. One tone per card.
3. Every control is at least 44 px in both directions, counting its tap extension (`min-h-11`, or the shared `sm` and
   `icon-sm` button sizes and `switch`, which extend themselves). Inline text links get `inline-flex min-h-11 items-center`.
4. Loading, empty and error states use `src/components/common/states.tsx`; no blank screens and no dead ends (a way back
   or onward is always visible).
5. Bottom navigation and safe-area padding stay on every app page; nothing scrolls sideways at 320 px wide.
6. Contrast: body text 4.5:1 or better, large text and icons 3:1, measured on the surface the text sits on.
7. Colour is never the only signal; Scripture stays serif and undecorated; motion stops under reduced motion.
8. Pro-only features say so in words, show the real price ($24.99/month or $149.99/year) only where billing does, and
   never advertise an AI feature that is switched off for members.
9. Check it in the browser suite (`bash scripts/e2e-mocked.sh`) and list what still needs a physical iPhone.

