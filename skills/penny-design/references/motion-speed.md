# Motion and speed

## Motion

Motion has four honest jobs: show **where something went**, **what caused what**,
**that work is happening**, or **what changed**. If it does none of these, leave it
out.

| Kind | Duration | Easing |
|------|----------|--------|
| Press, hover | 80 to 150 ms | ease-out |
| Menu, tooltip | 150 to 200 ms | ease-out in, ease-in out |
| Panel, dialog | 200 to 300 ms | ease-out |
| Page, shared element | 300 to 400 ms | ease-in-out |
| Constant (spinner, progress) | | linear |

- Leaving is faster than arriving.
- Animate `transform` and `opacity`. Animating size or position makes the browser
  redo layout on each frame.
- Interruptible: a second click takes effect at once.
- Nothing seen fifty times a day should take time.
- One entrance moment per page. Sections that fade up as you scroll make people wait
  to read, and leave blanks if the script fails.

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: .01ms !important;
    animation-iteration-count: 1 !important; transition-duration: .01ms !important;
    animation-delay: 0s !important; transition-delay: 0s !important;
    scroll-behavior: auto !important; }
}
```

Content must be visible without JavaScript. Hide things from script, never by
default in CSS.

## Speed

Targets at the 75th percentile of real visits:

| Measure | Good | It means |
|---------|------|----------|
| LCP | 2.5 s or less | the main thing has appeared |
| INP | 200 ms or less | taps get a response |
| CLS | 0.1 or less | things stay put |

### Main thing appears late (LCP)

Find the element first: usually the hero image or headline.

- Image: in the HTML rather than CSS or script, `fetchpriority="high"`, **not** lazy,
  AVIF or WebP, with `srcset` and `sizes`.
- Text: do not wait on fonts. Preload the one that matters.
- Send HTML from the server; a blank page waiting on JavaScript loses every time.
- Move non-critical CSS out of the way. Defer scripts only when their dependencies and execution order remain valid.

### Taps feel slow (INP)

- Show something at once, work afterwards.
- Break up tasks over 50 ms, or move them to a worker.
- Render fewer things: window long lists, paginate.
- Question each third-party script. Chat widgets and tag managers are the usual
  cause.

### Things jump (CLS)

- `width` and `height` on every image, video and iframe, or `aspect-ratio`.
- Reserve space for ads, banners and anything that arrives late.
- Never insert above what someone is reading.
- Fallback fonts sized to match (`size-adjust`).

## Images

```html
<img src="a-800.webp" srcset="a-400.webp 400w, a-800.webp 800w, a-1600.webp 1600w"
     sizes="(min-width: 60rem) 50vw, 100vw" width="800" height="600" alt="…">
```

Add `loading="lazy"` below the fold only. SVG for logos and icons. Video instead of
GIF. Never ship a 4000 px photo into a 400 px box.

## Page essentials

- [ ] `<!doctype html>`, `lang`, charset, viewport without `maximum-scale`
- [ ] Unique title and description, canonical URL, sharing image, icon
- [ ] Useful 404 and error pages
- [ ] HTTPS, no mixed content, `rel="noopener"` on new-tab links
- [ ] No console errors
- [ ] Works on slow 4G and a mid-range phone, not only yours
- [ ] Prints sensibly, if anyone will print it

Lab numbers find causes; field numbers decide whether users feel it. Say which you
measured, and on what.
