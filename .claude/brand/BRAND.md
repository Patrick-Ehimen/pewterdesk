# Pewterdesk brand

Pewter and brass on near-black. Pewter carries the interface, brass marks the one
thing that matters, and green and red belong to the market.

- Visual reference (public): https://claude.ai/artifact/TkzifKdfEBcZF9t4ASpLpt
- Tokens: `.claude/brand/pewterdesk-tokens.css`
- Logos, icons, favicons: `assets/` (`assets/logo`, `assets/icon`, `assets/favicon`)

## Rules for code

- Use only the `--pd-*` CSS variables. Never hardcode a hex value in components.
- Brass (`--pd-brass`) is the only brand accent. Never use it for buy, sell, profit or loss.
- Green and red are market colors only: `--pd-buy` / `--pd-sell` for bids, asks, longs,
  shorts, PnL and fills. Depth bars and row flashes use `--pd-buy-tint` / `--pd-sell-tint`.
- Keep brass to about 5% of a screen: one key action, focus rings (`--pd-focus`), the live dot.
- `--pd-pewter` for secondary numbers (sizes, totals, timestamps). `--pd-pewter-dim` is for
  hints and disabled states only, never for data a trader needs to read.
- In light mode, brass used as text is `--pd-brass-text`, not `--pd-brass`.
- Don't add a second accent hue (no teal, cyan or purple).
  The one exception is the P&L share card's ring art (`lib/shareCard.ts`), in
  `--pd-art-cyan` and `--pd-art-violet`, after its design: an illustration on an
  image people post, never interface. Nothing else uses them.
- The journal's tags (and moods shown as tags) are the second exception: each
  takes a hue from its own text (`tagHue` in `components/plan/parts.tsx`), drawn
  at `--pd-tag-l` / `--pd-tag-c` from a fixed set that leaves out green, red and
  the warning orange, so a tag never reads as P&L or risk. Labels only, never
  a button, a figure or a state. The journal's session map uses the same
  palette, one hue per session (Asia, EU, US), as labels only. So do the
  Plan page's Today rail cards (`.jr-rc` in `styles/plan.css`): one hue per
  card (limits, yesterday, the week) for its icon badge, a wash, its gauges
  and empty state - identity only; P&L stays green / red, today brass, a limit
  near its cap the warning colour. Since then, every label colour on the
  Plan & journal page (`styles/plan.css`, these exceptions included) is a
  grade of the current theme's accent rather than the tag palette: the
  accent's hue turned and lightness moved a little per label, so the page
  follows the theme. Its "Rules on / off" pill is green / red
  by the user's choice: a state, not P&L.
  The trading plan's chips and routine use the same palette as labels: the
  weekdays a hue each (`WEEKDAY_HUES`), each market and playbook its own
  (`marketHue`, `tagHue`), the routine's before and
  after lists a hue each (`ROUTINE_HUES`). Playbooks too: each status (`STATUS_HUES`: draft,
  active, retired) and each timeframe (`timeframeHue`) a hue of its own.
  A top trader's picture (`components/traders/TraderAvatar.tsx`) takes one
  of the same hues from the trader's key, at `--pd-tag-l` / `--pd-tag-c`: a
  wash behind and the pattern in it. Identity only, never a figure or a state.
  So do an idea's key levels on the Ideas page (`levelColor` in
  `components/ideas/parts.tsx`): each level a hue of the same set, in two
  shades, at `--pd-tag-l` / `--pd-tag-c`, no two alike - its line on the
  chart and its swatch. Identity only: the name says what the level is.
  So do the AI page's starter questions (`SUGGESTION_HUES` in
  `components/pages/AiPage.tsx`): each chip's icon a hue in turn, at
  `--pd-tag-l` / `--pd-tag-c`. Labels only; the chip itself stays neutral.
  So does the Trading rules page (`styles/rules.css`): each rule, challenge
  card, tilt signal and editor section has an icon in a grade of the theme's
  accent, as the Plan page's labels are (`--hue`). Identity only: how close
  a limit is to its cap fills its bar, ring and row edge in green, the
  warning colour or red, as before.
  The AI page's altcoin index bar (`.ai-alt-bar` in `styles/ai.css`) is a
  scale of four seasons in colours of its own, after CMC's: orange for
  Bitcoin's, through peach and lavender, to blue for the altcoins'. A scale,
  not a state: never green or red, never P&L.

## Core palette

| Token | Dark | Light | Role |
| --- | --- | --- | --- |
| bg | #111110 | #F4F3EF | App background, icon tile |
| surface | #1A1A18 | #FFFFFF | Panels: order book, order entry, positions |
| surface-raised | #222220 | #FAFAF7 | Menus, popovers, hovered rows |
| border | #2A2A27 | #E3E1DA | Dividers, table lines |
| border-strong | #3A3A36 | #CFCCC3 | Input outlines, active panel edge |
| text | #ECEBE6 | #1A1A18 | Primary text, prices |
| pewter | #A3A7A6 | #6B6F6E | Secondary text, labels, logo bars |
| pewter-dim | #6E7271 | #8A8E8D | Hints, placeholders, disabled |
| brass | #C9A45C | #B08A3E | Brand accent fill |
| brass-text | #C9A45C | #8A6A2A | Brass used as text |
| brass-hover | #D6B574 | #9C7932 | Hover/pressed brass |

## Trading colors

| Token | Dark | Light | Used for |
| --- | --- | --- | --- |
| buy | #4CB782 | #177A4F | Bids, longs, positive PnL, buy button |
| on-buy | #0B1F14 | #FFFFFF | Text on buy button |
| sell | #E0584F | #C23A30 | Asks, shorts, negative PnL, sell button |
| on-sell | #2A0B09 | #FFFFFF | Text on sell button |
| warning | #E8894A | #A04F12 | Liquidation risk, high leverage, stale feed |
| info | #8FB3D9 | #2F6FA8 | Links, neutral notices, funding info |

Colorblind mode (`data-market="colorblind"`): buy #4C9BE8, sell #E8894A, warning #D96BC7.

## Themes

Thirty themes in the app's picker, in this order, set with `data-theme` on
`<html>`. Monokai Pro is the default until one is picked; Pewter's tokens are
the bare `:root` set, so it needs no attribute. Every text
token passes WCAG AA (4.5:1) on bg, surface and surface-raised, with the
exceptions noted under Contrast.

| `data-theme` | Name | Character | bg | Accent |
| --- | --- | --- | --- | --- |
| `monokai` (default) | Monokai Pro | Filter Machine: yellow on cool teal-grey | #1D2528 | yellow #FFED72 |
| `graphite` | Graphite | Cooler, a step lighter; for long sessions | #17181A | brass #C9A45C |
| `synthwave` | Synthwave '84 | Neon pink on retro purple | #241B2F | pink #FF7EDB |
| `dark` | Pewter | Pewter and brass on near-black | #111110 | brass #C9A45C |
| `palenight` | Palenight | Soft purple on slate blue | #202331 | purple #C792EA |
| `tokyonight` | Tokyo Night | Soft neon on deep indigo | #16161E | periwinkle #7AA2F7 |
| `nord` | Nord | Calm, arctic blue-grey | #272C36 | frost #88C0D0 |
| `gruvbox` | Gruvbox | Warm retro brown and cream | #1D2021 | orange #FE8019 |
| `rosepine` | Rosé Pine | Dusty rose on muted plum | #14121F | rose #EBBCBA |
| `terminal` | Terminal | Old-school amber on black | #050400 | amber #FFB000 |
| `midnight` | Midnight | True black, for OLED screens | #000000 | ice white #F4F8FB |
| `parchment` | Parchment | Warm, paper-toned light | #F2ECDF | brass #A9803A |
| `white` | White | Clean, neutral white | #F3F4F6 | brass #B08A3E |
| `sakura` | Sakura | Blush paper, light | #FBF1F3 | cherry #B8476B |
| `glacier` | Glacier | Icy white, light | #EDF3F5 | teal #1F6F8B |
| `jungle` | Jungle | Near-black green panels in a deep green frame | #005C45 | yellow #FFD83D |
| `blueprint` | Blueprint | White on cobalt blue | #0A2FA0 | white #FFFFFF |
| `marigold` | Marigold | Cream panels in a yellow frame, light | #FFCB3D | black #17130A |
| `acid` | Acid | Lime on electric violet | #3A0CA3 | lime #DCFF2E |
| `bybit` | Bybit | The venue's amber on near-black | #101014 | amber #F7A600 |
| `binance` | Binance | The venue's yellow on charcoal | #0B0E11 | yellow #FCD535 |
| `kucoin` | KuCoin | Mint on graphite | #101114 | mint #01BC8D |
| `coinbase` | Coinbase | Bright blue on near-black | #0A0B0D | blue #0052FF |
| `ftx` | FTX | Turquoise and red on blue-black | #0F1218 | turquoise #02D4C3 |
| `hyrotrader` | Hyrotrader | Indigo on midnight, mint and rose | #0D0E1B | indigo #4D54F5 |
| `bambam` | BAMBAM | One hue: deep teal and mint on navy | #202431 | teal #006064 |
| `cosku` | Cosku | Slate and crimson on blue-grey | #2F3447 | slate #476072 |
| `cobalt` | Cobalt | One hue: deep blue and ice on blue-black | #1D2232 | blue #2A50B0 |
| `plum` | Plum | One hue: violet and lilac on aubergine | #262033 | violet #6E35A6 |
| `ember` | Ember | One hue: rust and peach on dark brown | #2B231F | rust #8A3B12 |

`light` (Porcelain, the light column of the core palette) stays defined in the
tokens but isn't offered in the picker.

**Exception to "brass is the sole accent":** the editor-inspired themes
(Synthwave '84, Monokai Pro, Palenight, Tokyo Night, Nord, Gruvbox, Rosé Pine)
and Terminal, Midnight, Sakura, Glacier, Jungle, Blueprint, Marigold and Acid replace brass with their own signature
color through the same `--pd-brass*` tokens. Each still has exactly one accent,
used only where brass would be, and green/red remain market-only in every theme.
Their market reds are lightened slightly from the editor originals where the
original fails contrast. Don't carry these accents into the pewter themes.
Nord and Gruvbox keep the originals for their candles. Rosé Pine has no green, so
its buy is one of ours. Terminal's sell leans pink and its warning orange, clear of
the amber; Sakura's sell leans orange, clear of the cherry.

**Loud themes.** Jungle, Blueprint, Marigold and Acid put a strong colour on the
ground and give rising and falling a pair of their own in place of green and red:
green and peach, yellow and pink, deep green and magenta, cyan and orange. The
text, order book and buttons follow the pair, as the candles do.

**Venue-styled themes.** Bybit to Cosku copy a venue's look, or a Tealstreet
theme of the same name (FTX, Hyrotrader, BAMBAM and Cosku were sampled from
it). Like the editor themes, each puts its one accent through `--pd-brass*`.
Where the original's colours can't be read as text, the text tokens are
lightened just enough to pass and the price chart keeps the originals through
`--pd-candle-up` / `--pd-candle-down`; `--pd-chart-bg` gives the chart a
background of its own where the original's differs from its panel (FTX,
Cosku). Other themes leave all three at their defaults (the market colours
and the panel's surface). BAMBAM is one hue by design, so rising and falling
differ in lightness, not colour: the colourblind market colours are the
answer for anyone who needs more. Cobalt, Plum and Ember follow BAMBAM's pattern in
other hues: a deep shade for falling candles and the accent, a pale one for
rising candles and buy, on a dark ground of the same hue, with every text
token at 4.5:1 or better.

Full values are in the tokens file. A new theme defines every `--pd-*` color
token; check it with a contrast script before adding it here.

## Logo

Depth-ladder mark: five pill bars forming a diamond; only the middle bar (mid price) is brass.

| Variant | Bars | Mid bar | "pewter" | "desk" |
| --- | --- | --- | --- | --- |
| dark-bg | #A3A7A6 | #C9A45C | #ECEBE6 | #A3A7A6 |
| light-bg | #6B6F6E | #B08A3E | #1A1A18 | #6B6F6E |
| mono-white / mono-black | all #FFFFFF / all #111110 | | | |

Wordmark: Inter Display, SemiBold "pewter" + Regular "desk", lowercase. Clear space = one
bar height. Minimum size: mark 16px, horizontal lockup 96px wide. Don't recolor the mid bar.

## Contrast (WCAG 2.1)

All text tokens pass AA (4.5:1) on their background. Exceptions, by design:
`pewter-dim` (3.88 dark) is for hints only; light-mode `brass` fill (2.89) is for fills only.

Known gaps in the original two themes, found when the other four were added
(not yet changed): Pewter's `sell` on `surface-raised` is 4.31:1 (hovered
rows), and Porcelain's `pewter-dim` on `bg` is 2.99:1, just under the 3:1
hint floor.
