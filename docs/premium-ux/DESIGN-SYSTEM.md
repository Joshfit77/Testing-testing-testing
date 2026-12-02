# Design system: the rules the screens follow

Written 2 December 2026 for the premium experience pass. It records what the app already does consistently, the
rules added in this pass, and what is still uneven. Tokens live in `src/app/globals.css`; shared pieces in
`src/components/ui` and `src/components/common`.

## Colour

- **Black and gold.** Background `#070707`, cards `#151515`, borders a quiet warm grey (`#2b2824`). Gold is
  the one accent (`--gold`, `--gold-highlight`, `--gold-muted`); champagne is used only over artwork.
- **Where gold goes.** The primary action on a screen (one gold-filled button), progress (bars, rings), a selected
  state (the active tab, a chosen chip), an earned award, and the small icon that names a row. Not for body text,
  and not for a second or third button on the same screen: those are outlined or plain.
- **State colours** are kept apart from gold: green for "done / on target", red for errors and destructive actions,
  blue for water. Simulated or sample content in the preview is labelled in words, not by colour alone.

## Type

Four roles cover every heading on a dashboard (classes in `globals.css`, components layer):

| Class | Looks like | Used for |
|---|---|---|
| `t-card-title` | Display face, 20 px, bold | The title of a card that is a subject of the screen: Today's Workout, This Week, a program, a devotional |
| `t-section` | 18 px, semibold | A heading above a list or group: Recent prayers, My programs |
| `t-label` | 14 px, semibold, muted | A quiet label naming what a card holds: Today's nutrition, Active program |
| `t-eyebrow` | 12 px, uppercase, 0.14 em tracking | A short kicker above a title; gold only when it marks today or a selection |

The screen title (`h1`) comes from `MainHeader` or `PageHeader` and is the only `h1`. Body text is 15 px
(`text-body`); secondary text 14 px muted; nothing a member must read is smaller than 12 px. Scripture is set in the
serif face, italic when quoted over artwork. Numbers that change or line up use tabular figures.

## Space and shape

- Cards: `rounded-2xl border border-border bg-card`, 16 px padding (`p-4`); a featured card uses `card-gold`.
- Between cards: 12 px on Home, 16 px elsewhere; inside a card, 8 to 12 px between rows.
- A row that opens something is at least 56 px tall with a chevron on the right; a tile is at least 56 px tall.
- **Touch targets are at least 44 px** (`min-h-11`), including icon buttons, which also carry an `aria-label`.
- Safe areas: the tab bar, sticky bars and the question box add the device's bottom inset; headers add the top one.
- Desktop (768 px and up): the five tabs become a sidebar, content is capped at 72 rem, tile grids go from two
  columns to three, four or five.

## Components that must look and behave the same everywhere

| Piece | Rule |
|---|---|
| Buttons | `Button` variants only: default (gold), secondary, outline, ghost, destructive, link. One default per screen |
| Progress | `ProgressBar` with a spoken label; a percentage is never shown as 100 before the thing is finished |
| Folds | `<details>` with a 44 px summary and a chevron that turns; used for "more", never for the main content |
| Dialogs and sheets | `Dialog` (a bottom sheet on a phone); always a title; Escape closes it and focus returns to what opened it |
| Forms | A visible label for every input, the error beside the field, unsent text kept (`useDraft`) |
| Empty states | `EmptyState`: what belongs here and the one action that fills it |
| Errors | `ErrorState` or `Notice`: what happened in plain words and what to do; never a raw message |
| Success | A toast for a one-tap change; a `Notice` when the member must read it |
| Loading | No screen streams (Next 15.5 limitation). A thin gold bar marks a navigation; if the next screen takes more than 180 ms the shell shows a placeholder of it, and the tapped tab lights at once |
| Estimates | Anything estimated says so in words (calories from a photo, calories burned, simulated AI) |
| Missing data | "Not listed" or a dash, never 0 |

## Navigation

- Five tabs on every size: Home, Train, Nutrition, Faith, You. A path belongs to exactly one tab.
- On desktop the sidebar also has direct links (AI Coach, Run, My Progress); a path lights exactly one item.
- A dashboard puts its own subject first (the day's totals, today's workout, the verse of the day) and then one tile
  per place, each named, with where the member stands under the name when there is something true to say.

## What is still uneven (not fixed in this pass)

- Headings outside the dashboards still mix sizes and cases; the four roles above are applied to Home, Train, Faith,
  You and Badges, and should be applied screen by screen as each is next touched.
- Uppercase kickers use ten different letter-spacings across the app (0.14 em is the rule).
- Cards are written out by hand in about 240 places with five paddings; a shared `Card` component would end that.
- Gold is still used for most row icons and for the default `Badge`. That is deliberate for icons (it is the brand's
  one accent) but the default badge would read better neutral, with gold kept for "earned" and "selected".
