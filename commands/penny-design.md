---
description: "Design, restyle or review an interface: look, layout, accessibility, copy"
argument-hint: "[build|restyle|review|a11y|copy] <what>"
---

Invoke the `penny-design` skill on this:

$ARGUMENTS

Follow its SKILL.md. An existing design system in the repo wins. If none exists,
set a direction before writing CSS. Read only the references the task touches.
Look at the rendered result; if rendering is unavailable, report that the
interface is unverified. For build work, pass the applicable gate. For restyle
work, pass in-scope checks and report other failures without changing behavior.
For review work, report gate failures without editing.
