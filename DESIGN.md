# IMD PICKS design system

Taken from the final source (`src/styles.css`, `src/components/*`). Direction from the brief:
professional but chill, elegant dark backgrounds, emerald accents, sports imagery, refined
typography, smooth animation, mobile first.

## Colors (`:root` in `src/styles.css`)

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#06100d` | Page, pitch-at-night green black |
| `--surface` | `#0b1814` | Cards, game rows, slip, footer, sheets |
| `--surface-2` | `#11231d` | Hover, notes, close buttons, inputs in sheets |
| `--line` / `--line-strong` | `#1d3a30` / `#2a5244` | Borders, separators |
| `--text` | `#e9f5ef` | Body text (17.26:1 on bg) |
| `--muted` | `#a3bdb1` | Secondary text (8.17:1 on surface-2, the lowest pair) |
| `--accent` | `#34d399` | Emerald: primary buttons, selected chips and rows, links, meters |
| `--accent-strong` | `#10b981` | Reserved deeper emerald |
| `--accent-soft` | `rgba(52,211,153,.12)` | Selected rows, active nav, win badges |
| `--accent-ink` | `#022c1e` | Text on emerald (7.91:1) |
| `--ok` / `--warn` / `--bad` | `#6ee7b7` / `#fcd34d` / `#fca5a5` | Won and verified / pending / lost and errors |
| `--dev` / `--burn` | `#93c5fd` / `#f59e0b` | Split bar: developer share, burned share |

Dark only (`color-scheme: dark`). Status is never color alone: every badge has a word.

## Typography

- Family: Inter Variable (`@fontsource-variable/inter`, bundled woff2), system sans fallback.
  Monospace only for inline `code`.
- Weights: 400 body, 600 headings, labels and buttons, 700 hero, brand and stat values.
- Scale, six sizes: `--t-xs` 13px (meta, fine print, badges), `--t-sm` 15px (body),
  `--t-md` 17px (h3, lede, picks), `--t-lg` 21px (h2), `--t-xl` 28px (page h1, stat values),
  `--t-hero` `clamp(34px, 6.4vw, 60px)` (home headline).
- Line height 1.55 body, 1.2 headings, 1.04 hero. Tracking -0.035em hero, -0.02em h1 and stats,
  -0.01em h2. `text-wrap: balance` on headings, `pretty` on paragraphs; measure 54ch lede, 70ch prose,
  90ch disclaimer. Tabular numerals for odds, counts and stats.

## Space, shape, motion

- Space: `--s1` 4 · `--s2` 8 · `--s3` 12 · `--s4` 16 · `--s5` 24 · `--s6` 32 · `--s7` 48 · `--s8` 72px.
- Radius: `--r-sm` 10, `--r-md` 16, `--r-lg` 22, `--r-pill` 999px.
- Surfaces use a border or a shadow, never both: cards and rows have 1px borders; only the phone
  bar and sheets cast shadows. No cards inside cards (legs and ledger rows are separated by rules).
- Motion: `--ease` `cubic-bezier(.2,.7,.2,1)`; hero and sheets rise 10px and fade in (0.25 to 0.6s);
  controls transition named properties in 0.1 to 0.15s; press scales to 0.98; loading skeletons
  shimmer. `prefers-reduced-motion: reduce` turns all animation and transitions off.

## Imagery

- `src/assets/hero.svg`: an original night-stadium illustration (floodlights, beams, crowd, pitch in
  perspective, center circle) drawn for this site, behind the hero under a dark gradient overlay.
- `src/components/SportIcon.tsx`: line glyphs per sport, decorative, always beside the sport name.
- Team logos come from ESPN with empty `alt` (the name is written next to them).
- `public/favicon.svg` (emerald ring and P) and `public/og.png` 1200x630 rendered from `public/og.svg`.

## Components

- **Header** (`.top`): sticky, translucent with blur. Brand, nav (5 hash routes, `aria-current`),
  Connect. Below 900px the nav moves to a second, horizontally scrollable row.
- **Hero** (`.hero`): the brief's headline and one plain line. Kept short so the game list starts on
  the first screen.
- **Filters**: sport chips (`aria-pressed`, counts) and a search field; sticky under the header at 900px+.
- **Game row** (`.event-btn`): toggle button with meta, two competitors with logos, line and an
  Add/Added pill; selected rows get an emerald border and tint; disabled once 14 are chosen.
- **Slip** (`.slip` / `.bar`): desktop sticky column with the list, counts, price and Review; phone
  bar fixed to the bottom with the count and Review.
- **Checkout** (`.sheet.wide`): bottom sheet on phones, centered dialog from 700px. Game list with
  remove buttons, split bar (0.50 Swarm, 0.25 developer, 0.25 burned), facts, age confirmation,
  blocker line, two-step approve and pay.
- **Analysis** (`.analysis`): one leg per game with outcome badge, pick or No bet, probability,
  confidence, risk, meter, reasoning, case against and sources; a combined block; full report in
  `details`. In the public record picks are sealed until their game starts.
- **Track record**: six stat tiles (`.stats`, two columns on phones, three from 900px), a by-sport
  table in a horizontal scroll wrapper, the expandable ledger and the settlement rules.
- **How it works**: four numbered steps, research brief, split, live burn verification, refunds.
- **Footer**: the verbatim disclaimer on every route, age and help line, token and wallet links.
- **Dialogs** (`useDialog`): focus in, Tab trapped, Escape and backdrop close, focus restored.

## Responsive behavior

- Phone first; breakpoints at 700px (dialogs centered, steps in two columns), 900px (one-row
  header, two-column board with sticky slip, sticky filters, three-column stats) and 1000px
  (steps in four columns). Content max width 1200px with 16px gutters.
- At 390px wide the first screen holds the header, the headline, the one-line lede, the games
  heading, chips, search and the first game rows; adding a game brings up the bottom bar, and the
  page pads itself so the bar never hides content.
- Long names truncate with an ellipsis in rows and the slip; tables and chips scroll horizontally
  inside their own containers, never the page.
- Hit targets: 44px buttons and inputs, 40px chips and nav links, 36px small buttons.

Not verified in a browser on this machine: see README, Validation record.
