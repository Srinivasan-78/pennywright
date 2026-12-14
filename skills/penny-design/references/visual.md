# Visual

## Hierarchy first

Squint, or blur a screenshot. One thing should stand out, then two or three, then
the rest. If everything is equally strong, nothing leads.

Use the weakest tool that works: position, then space, then size, then weight,
then color. Needing a box, a badge and a color to make something noticed usually
means its neighbours are too loud.

## Type

| Decision | Start at |
|----------|----------|
| Families | one, or two with clearly different jobs |
| Body size | 16 to 18 px; 14 for dense tools; never below 12 |
| Scale | ratio 1.2 for tools, 1.25 for sites, 1.33 and up for bold pages |
| Line height | 1.5 to 1.65 body, 1.0 to 1.2 large headings |
| Line length | 45 to 75 characters (`max-width: 65ch`) |
| Weights | two, perhaps three |
| Large headings | tracking -0.01 to -0.03em, `text-wrap: balance` |
| Small capitals text | tracking +0.04 to +0.08em |
| Numbers in columns | `font-variant-numeric: tabular-nums`, right-aligned |

Choose a typeface for a reason you can say. The habitual neutral sans is fine in a
tool, where nobody should notice it. On a page meant to be remembered it is a
decision not taken. Limit web fonts to two files, use `font-display: swap`, and set
a fallback with similar proportions so text does not jump.

## Color

Build from roles, not from a list of pretty hues:

| Role | Share | Notes |
|------|-------|-------|
| Ground | about 70% | tinted slightly toward the brand, rarely pure white or black |
| Ink | about 20% | text, two strengths at most |
| Accent | under 10% | actions and the current item only |
| Status | as needed | success, warning, danger; always with a word or icon |

- The accent means "you can act here". Used as decoration, it stops meaning that.
- Neutrals carry a trace of the accent's hue, so the page feels like one thing.
- Name tokens by job (`--ink`, `--action`), not appearance (`--blue-500`).
- Use `oklch()` for ramps: equal lightness steps look equal, which HSL does not
  manage.
- Gradients need a subject: light, depth, data, a brand mark. A two-color wash
  across a hero has none.

**Dark themes** are drawn separately, not inverted. Use very dark grey rather than
black, off-white text, less saturated accents, and lighter surfaces for height
instead of shadows. Default to the system preference. Choose dark only when the
setting calls for it: night use, media, long sessions.

## Space

Use one scale (4, 8, 12, 16, 24, 32, 48, 64, 96) and then use it unevenly.
Related items sit close and groups sit far apart, at least twice as far. Equal gaps
everywhere erase the grouping that space was supposed to provide.

Inside a container, padding should be at least the gap between its children.

## Shape and depth

- **Corners:** one or two radii. Inner radius = outer radius minus padding. Small
  reads precise, large reads friendly; pick by `Feel`.
- **Borders or shadows,** seldom both. Shadows mean "above the page": menus,
  dialogs, things being dragged. Two or three levels, one light direction.
- **Cards** are for items that are separate, comparable or clickable. Prose,
  settings and single facts do not need boxes. Never nest them.
- **Blur and glow** need something behind them to blur, or a source of light.

## Icons and pictures

One set, one stroke weight, sized to the text. Icons help people find a repeated
action; decorating each heading with one helps nobody. Pair with a word unless
universal (search, close, play).

Pictures should show the actual thing: the product, the place, the data. No real
image? Use type, color or a diagram. Emoji are not icons: they change by platform
and are read aloud.

## Tells of the average page

Each is fine with a reason and a warning without one:

| Tell | Usually means | Try |
|------|---------------|-----|
| Violet-to-blue gradient | no color decision | a color from the subject |
| Everything centred | no hierarchy decision | a strong left edge, an off-centre focal point |
| Three equal cards with icons | content not ranked | one large, two small; or a sentence |
| Small pill label above the headline | habit | delete it |
| Colored stripe down a card's left side | decoration posing as status | space or weight |
| Pill buttons with arrows everywhere | uniform emphasis | one primary per view |
| Frosted panels, floating blobs, dot grids | empty space feared | a better-used headline |
| Same section rhythm down the page | template | vary height, density, alignment |
| Pulsing dots and drifting shapes | motion as filler | stillness |
| Mock terminal or code window | borrowed seriousness | a real screenshot |
| Logo wall, star ratings, round numbers | invented proof | real proof or none |
| "How it works" in exactly three steps | filled a template | the real number of steps |
| Four-column footer on a one-page site | habit | three links |

Removing tells is not designing. A page with none of them can still be average:
go back to `Known by`.
