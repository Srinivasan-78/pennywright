---
name: penny-design
description: >-
  Design and build interfaces that look intentional and work for everyone:
  visual direction, layout and responsive behavior, accessibility and contrast,
  UI copy, motion and page speed. USE WHEN creating, restyling or reviewing any
  page, screen, component, dashboard or form, and for "make it look better",
  "it looks AI-generated", "fix on mobile", "check contrast", or "rewrite this
  copy". NOT FOR backend-only implementation, security reviews, or dependency
  upgrades.
---

# penny-design — interfaces on purpose

Anything a person looks at or reads. The goal is work that could only belong to
this product, and that everyone can use.

The default failure is **the average page**: centred headline, purple gradient,
three icon cards, a row of logos, big rounded corners. Nothing on it is wrong.
It is simply what appears when nobody decided anything. The cure is not a list of
banned effects. It is deciding.

> **The swap test.** Put a competitor's name on the page. If it still fits, it was
> never designed.

## Workflow

### 1. Read the brief, then the repo

Find what already decides the look: brand files, tokens, existing screens, a
component library. **An existing system wins over anything in this skill.** Match
it and skip to step 3.

### 2. Set a direction

With no system in place, write five lines before any CSS. See
`references/direction.md` for how to fill them.

```
For:     who, and the moment they are in
Job:     the one thing this screen must get done
Feel:    three words, and one it must not be
Known by: the single memorable element
Limits:  brand, stack, content that really exists
```

If the user gave no direction and a question is cheap, ask for `Feel` and any
reference they like. Otherwise choose, say what you chose, and go on.

### 3. Build in this order

Content, then structure, then type and spacing, then color, then states, then
motion. Going straight to color decorates a layout nobody has tested. Use real
words from the start: placeholder text hides every real layout problem.

| Working on | Read |
|------------|------|
| Direction, color, type, spacing, depth, generic-look tells | `references/visual.md` (after `references/direction.md`) |
| Grids, breakpoints, overflow, touch, navigation | `references/layout.md` |
| Contrast, keyboard, focus, labels, screen readers | `references/accessibility.md` |
| Headlines, buttons, errors, empty states, prose | `references/copy.md` |
| Dashboards, tables, charts, forms, and every UI state | `references/screens.md` |
| Animation, loading, images, page speed | `references/motion-speed.md` |
| READMEs, ADRs, API docs, developer-facing error messages | `references/docs.md` |

Read the ones the task touches. A button color does not need all seven.

### 4. Look at it

Open it and look, at 360, 768 and 1280 pixels wide. Code that reads well can
render badly, and nothing else will tell you. The Playwright guide in
`penny-build` covers screenshots. If you cannot render it, say so in the report:
an unseen interface is unverified.

### 5. Pass the gate

## The gate

**For build work, pass the applicable checks. For review and copy work, report
failures outside the requested scope without changing them.**

- [ ] Text contrast at least 4.5:1, large text and control edges 3:1. Measured
      with `scripts/contrast.py`, not judged by eye. Include ancestor opacity
      and other compositing effects when determining the rendered foreground and
      background colors, and pass those effective colors to `contrast.py`. If the
      background is translucent, pass the real underlayer as the third argument —
      the default assumes white, and the same two colors can read 4.54:1 over
      white and 1.42:1 over a dark surface.
- [ ] Everything works by keyboard, with focus always visible.
- [ ] No sideways scroll at 320 px. Nothing cut off at 200% zoom.
- [ ] Every control does something. No dead links, no fake buttons.
- [ ] Loading, empty, error and long-content states exist.
- [ ] Nothing invented: no made-up numbers, quotes, customers or logos.
- [ ] Inputs have labels, images have alt text, motion respects reduced-motion.
- [ ] Every theme shipped was checked.
- [ ] If more than one language is served: logical CSS properties where the
      layout must mirror (retain physical positioning for symmetric layouts),
      room for 40% longer text, ICU plurals rather than concatenation, and one
      pseudo-localized render looked at. `references/copy.md`.

**Must be explainable in one sentence each.**

- [ ] Why this color, this typeface, this layout, for this audience.
- [ ] What the memorable element is.
- [ ] What each decorative effect does. If the answer is "looks nice", remove it.

## Modes

`/penny-design <mode> [target]`. Infer the mode when none is given.

| Mode | Result |
|------|--------|
| `build` | new interface, gate passed |
| `restyle` | better look, behavior unchanged |
| `review` | ranked findings, no edits |
| `a11y` | accessibility pass, with measured contrast |
| `copy` | words only, markup untouched |

Review findings use this shape: what a person experiences, where, the fix. Rank by
harm: cannot use it, misled by it, slowed by it, unimpressed by it.

## Contrast

```bash
python3 scripts/contrast.py "#6b7280" "#ffffff"
python3 scripts/contrast.py "#ffffff80" "#0f172a"    # translucent text
python3 scripts/contrast.py "#767676" "#ffffff80" "#202020"   # translucent bg,
                                                     # over its real underlayer
```

The path is relative to this skill's directory. The exit status checks 4.5:1
only; for a 3:1 check, inspect the large-text/control-edges result. Standard
library only; no network.
