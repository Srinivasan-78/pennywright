---
description: "Verify the agent kit — tiers, hook wiring, context health. Read-only."
---

Invoke the `penny` skill and run the **Doctor** section (§2) of
`skills/penny/references/kit.md`, with `skills/penny/references/doctor-checks.md`.
Do not reclassify this request under the TUNE route or run `/penny-doctor` again.

Read-only. Do not fix anything: report, and offer `/penny-setup`.

Run section A first and in full. Print one line per check (`ok`, `warn`, `fail`,
`skip`), then the single highest-value fix. One fix, not a list. Say so when a
runtime is not installed rather than omitting its rows. With no session logs yet,
report section D as skipped instead of showing zeros as if they were healthy.
