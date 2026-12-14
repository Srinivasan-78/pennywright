---
description: "Browser tests and automation with Playwright: setup, patterns, examples"
argument-hint: "[setup|write|look|debug|verify|examples|question|help]"
---

Invoke the `penny-build` skill for browser work only. Do not start its loop.

$ARGUMENTS

Follow `skills/penny-build/references/playwright.md`, reading the section or
sections needed to answer the mode and target.

| Mode | Section |
|------|---------|
| `setup` | §1 Setup |
| `write` | §2 Writing tests |
| `look` | §3 Looking at a page |
| `debug` | §4 Running and debugging |
| `verify` | §5 Verify the install |
| `examples` | §6 Examples |
| `question` | whichever section answers it |
| `help` or *(no argument)* | list the modes above and stop; do not read a section |

Pattern specs are in `skills/penny-build/examples/` — they target `example.com`,
so they show the shape but do not pass as-is. For `question`, answer from the
relevant sections and stop. For `examples`, show the patterns from the relevant
sections and copy the specs when requested. For action modes (`setup`, `write`,
`look`, `debug`, `verify`), follow the relevant sections and perform the
requested work.
