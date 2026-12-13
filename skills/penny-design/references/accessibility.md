# Accessibility

Target: WCAG 2.2 level AA. Automated checkers find perhaps a third of problems, so
a clean scan is where checking starts.

## Use the right element

Most accessibility bugs are a `div` doing an element's job.

| Need | Use | Comes free |
|------|-----|-----------|
| An action | `<button type="button">` | focus, Enter, Space, role |
| A destination | `<a href>` | focus, open in new tab |
| A choice | `<input>`, `<select>`, `<fieldset>` | keyboard, form data |
| Show and hide | `<details>` | state, keyboard |
| A modal | `<dialog>` with `showModal()` | focus trap, Escape, backdrop |
| Page regions | `<header> <nav> <main> <footer>` | landmarks |

Add ARIA only where no element fits. Wrong ARIA is worse than none, because it
overrides the truth.

## Contrast

| What | Minimum |
|------|---------|
| Text | 4.5:1 |
| Text at least 24 px, or 18.66 px bold | 3:1 |
| Icons that carry meaning, input borders, focus rings, chart marks | 3:1 |
| Disabled controls, pure decoration | none, but keep legible |

Measure with `scripts/contrast.py`. Usual offenders: grey on grey, placeholders,
text on photographs (measure the **lowest-contrast** area behind the text, which
is the lightest spot for light text and the darkest for dark text, or add a
solid scrim), white on
yellow or light green buttons, links that differ from text by color alone, and
hover or visited states nobody checked. Check every theme.

Color never carries meaning alone. Add a word, icon, shape or underline.

## Keyboard

Put the mouse away and do the task.

- Tab reaches everything, in reading order. `tabindex` is `0` or `-1`, never more.
- Focus is always visible: choose an outline (for example via `:focus-visible`)
  that contrasts at least 3:1 with its surrounding background in every theme.
  Never `outline: none` without a replacement. Sticky bars must not cover it.
- Escape closes the top layer and focus returns to whatever opened it.
- For composite widgets such as menus, tabs and listboxes, use arrow keys within
  the widget and Tab to leave it. Keep ordinary list links in the Tab order.
- A "skip to content" link comes first.
- After in-app navigation, move focus to the new heading and update the title.
- When something is deleted, focus goes to a neighbour, not to the top.

## Names

Every control needs a name that says what it does:

- Icon button: `aria-label="Delete invoice 42"`, icon `aria-hidden="true"`.
- Input: a `<label for>`. A placeholder vanishes as soon as it is needed.
- Image: alt describes purpose. `alt=""` for decoration. A linked image names its
  destination.
- Link: makes sense alone. Not "click here".
- The accessible name contains the visible text, so voice control works.

## Forms

```html
<label for="email">Email</label>
<input id="email" type="email" autocomplete="email"
       aria-describedby="email-err" aria-invalid="true">
<p id="email-err">Enter an address with an @, like ana@example.com.</p>
```

- Validate when leaving a field, not on each keystroke.
- On submit, focus the first error. With several, list them at the top as links.
- Never disable the submit button to signal errors: it cannot say why.
- Do not block paste, especially passwords and codes.
- Do not ask twice for what was already entered.
- A login must not depend on memory or a puzzle alone.

## Announcing change

A change that a user needs to know about and that does not move focus needs a
live region: `role="status"` for results and saves, `role="alert"` for errors.
The container must exist before its text does.

Not every change. A live region announces on **every** update, so a countdown,
a progress percentage or a character counter wired to one produces continuous
speech that drowns out everything else and cannot be interrupted. For those,
leave the element silent and announce once at the boundary that matters —
"upload complete", "2 minutes remaining" — or expose the value with
`aria-live="off"` and let the user query it.

## Structure

One `h1`, no skipped levels. `<html lang>` set. A unique page title. Lists as
lists. Data tables with `<th scope>`. Text in rem, never blocking zoom.

## Movement and time

Honor reduced motion. Anything moving over five seconds can be paused. Nothing
flashes more than three times a second. Time limits can be extended. Dragging has a
button alternative.

## Audit order

1. Tab through the main task.
2. Contrast, every theme and state.
3. Zoom to 200%, then 400%: one column, nothing lost.
4. Names, labels, headings.
5. Trigger an error, an empty state, a success.
6. Listen with a screen reader (VoiceOver, NVDA or Narrator), if you can.
7. An automated scanner, last, for what you missed.

Say which of these you did. "Accessible" with no list is a claim, not a result.
