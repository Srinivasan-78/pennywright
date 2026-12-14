# Layout

## Start narrow

Write the base CSS for about 360 px with no media query, then add room. It forces
an order of importance, and a layout that works narrow nearly always works wide.
The reverse is rarely true.

Add a breakpoint **where the content breaks**, not where a device list says: drag
the window wider until lines run too long or gaps look lost, and put it there. Two
or three usually suffice. Use container queries for components that appear in
different-width places.

Let the layout flex by itself before reaching for a query:

```css
.grid  { display: grid; gap: 1.5rem;
         grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr)); }
.title { font-size: clamp(1.75rem, 1.2rem + 2.5vw, 3.5rem); }
.page  { width: min(100% - 2rem, 70rem); margin-inline: auto; }
```

`min(16rem, 100%)` matters: without it the column is wider than a small phone.

## What changes with width

| Element | Narrow | Wide |
|---------|--------|------|
| Columns | one, most important first | as many as content needs |
| Side panel | a drawer, or below | beside |
| Table | row cards, or scroll inside its own box with the first column fixed | full |
| Filters | a sheet behind one button that shows the count | visible |
| Dialog | full-screen sheet | centred, 32rem or so |
| Section padding | 2.5 to 4rem | 4 to 8rem |
| Main action | full width, within thumb reach | inline |

Keep DOM order equal to visual order. Reordering with CSS leaves keyboard and
screen-reader users in the old order.

## Sideways scroll

The most common mobile defect. Find the culprit:

```js
// Run at the page's initial scroll position:
[...document.querySelectorAll('*')].filter(e =>
  e.getBoundingClientRect().left < -1 ||
  e.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
```

| Cause | Fix |
|-------|-----|
| `width: 600px` | `max-width: 600px; width: 100%` |
| `100vw` | `100%`; vw includes the scrollbar |
| Flex or grid child will not shrink | `min-width: 0` |
| Long URL or email | `overflow-wrap: anywhere` |
| Preformatted code | `white-space: pre-wrap` with `overflow-wrap: anywhere`, or contain horizontal scrolling within the code block |
| Image, video, iframe | `max-width: 100%; height: auto` |
| Negative margins | remove, or clip at the section |

`overflow-x: hidden` on the body hides the symptom, can cut off content, and breaks
`position: sticky`.

## Height

Use `min-height`, not `height`, so text can grow. Use `100svh` rather than `100vh`,
which is taller than the visible screen on phones. Leave the edge of the next
section showing, so people know to scroll. Respect notches with
`env(safe-area-inset-*)` and add `viewport-fit=cover`.

## Touch

- Targets 44 by 44 px or more; 24 by 24 is the legal floor, not the goal. Enlarge
  with padding, keeping the visible size.
- At least 8 px between neighbours.
- Nothing only on hover. Wrap hover styles in `@media (hover: hover)`.
- Inputs at 16 px or larger, or iOS zooms the page.
- Set `inputmode`, `autocomplete` and `enterkeyhint`, so the right keyboard shows.
- Swipes need a visible alternative.
- The keyboard covers half the screen: the focused field and its button must stay
  visible.

## Navigation

- Up to five destinations: show them. A menu icon hides what it holds.
- If you need one, label it "Menu", close on Escape, and return focus to the
  button. Trap focus **only if the menu is modal** — a full-screen drawer over
  an inert page. A non-modal dropdown must let Tab move out of it and on to the
  rest of the page, which is what `references/accessibility.md` expects;
  trapping there strands the keyboard user until they find Escape.
- Mark the current page with more than color, plus `aria-current="page"`.
- A fixed bar costs height on every screen. Keep it under about 64 px and give
  anchors `scroll-margin-top`.
- Bottom bars: pad the page so the last item is not covered.

## Stacking

Give layers names (`--z-menu`, `--z-dialog`, `--z-toast`). A `<dialog>` opened
with `showModal()` and an open popover enter the top layer (above everything
with no z-index); a non-modal `<dialog>` opened with `show()` needs ordinary
stacking rules.

## Check

Widths 320, 360, 768, 1280, 1920. Phone landscape. Zoom 200%. A name three times
longer than expected. A language that runs **40% longer**. Right-to-left, if
you support it.

Use logical CSS properties where the layout must mirror, and retain physical
positioning for symmetric layouts: `margin-inline-start` over `margin-left`,
`padding-inline`, `inset-inline-end`, `border-inline-start`. RTL mirrors the
layout and a physical property does not follow, so the gap that sat beside an
icon lands on its wrong side. Details and the pseudo-localization pass are in
`references/copy.md`.
