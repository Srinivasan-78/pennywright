---
description: "Simplify, review, audit, debug or safety-check code"
argument-hint: "[simplify|review|audit|impact|debug|debt|guard|secure|upgrade] <target>"
---

Invoke the `penny-craft` skill on this:

$ARGUMENTS

Follow its SKILL.md. Infer the mode if none is named, and read the references
needed for the mode and task — plus any references they explicitly require.
`upgrade` and `secure` both hand off to `guard.md` and cannot finish their
vetting step without it. Do not read the rest. The read-only modes report and
edit nothing.
