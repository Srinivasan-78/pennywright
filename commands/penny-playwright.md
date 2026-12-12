---
description: "Browser tests and automation with Playwright: setup, patterns, examples"
argument-hint: "[setup|write|look|debug|examples|question]"
---

Invoke the `penny-build` skill for browser work only. Do not start its loop.

$ARGUMENTS

Follow `skills/penny-build/references/playwright.md`, reading only the section
the mode names. `verify` was a mode with no section behind it, so it read the
whole file.

| Mode | Section |
|------|---------|
| `setup` | §1 Setup |
| `write` | §2 Writing tests |
| `look` | §3 Looking at a page |
| `debug` | §4 Running and debugging |
| `examples` | §5 Examples |
| `question` | whichever section answers it |

Pattern specs are in `skills/penny-build/examples/` — they target `example.com`,
so they show the shape but do not pass as-is. Answer from that section, then
stop.
