---
description: Build or extend an app through the PLAN→TEST→IMPLEMENT→REVIEW→VERIFY→REMEMBER→IMPROVE loop
argument-hint: <what to build / feature / bug / refactor — or "resume">
---

Invoke the `penny-build` skill to handle this request through its 7-phase loop,
running each phase as its own subagent:

$ARGUMENTS

Follow the skill's SKILL.md: set up `BUILD_STATE.md` in the working repo, detect
the scenario, then run PLAN → TEST → IMPLEMENT → REVIEW → VERIFY → REMEMBER →
IMPROVE, enforcing the gate after each phase and applying the loop-back rules.
Report back only the final summary, not the whole state file.

`resume`, or any run that finds an existing `BUILD_STATE.md`, takes the resume
path in Step 0: read the header first, confirm whether the user wants to resume
or replace the existing request before touching `Active` or `Gate`, then check
`Active` and the last loop-log entry. If `Status` is `BLOCKED`, follow Step 0's
blocked-run branch; otherwise, reapply the previous gate only if `Gate: pending`.
