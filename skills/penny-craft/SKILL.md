---
name: penny-craft
description: >-
  Engineering judgment for writing, fixing, reviewing and simplifying code: find
  the smallest complete change, debug from a reproduction, review a diff or a
  whole repo, test behavior, and avoid destructive mistakes. USE WHEN asked to
  "simplify this", "is this over-engineered", "review my diff", "audit this
  repo", "why is this failing", "what could this break", or "is this safe to
  run". NOT FOR interface design or visual/accessibility polish (use
  `penny-design`).
---

# penny-craft — engineering judgment

How to work on code, whatever the task. Other pillars say what to make; this one
says how to avoid making it badly.

Two errors account for most wasted agent work, and they pull in opposite
directions:

- **Too much.** Layers, options and fallbacks nobody asked for. Every one is read
  and maintained forever.
- **Too little proof.** A change declared finished because it looked right. The
  user finds out later, at full price.

So: **write less, prove more.**

## The working rules

1. **Say what you are assuming before you build on it.** If two readings of the
   request lead to different code, name both. Ask only when the answer is the
   user's to give; look up anything the repo can tell you.
2. **Name the finish line first.** Write down the check that will show the work is
   done. If you cannot name one, you do not understand the task yet.
3. **Make the smallest change that fully works.** Small means few parts. Fully
   means every case the request covers, including the errors users will hit. A
   short change that drops a real case is unfinished, not simple.
4. **Every changed line answers to the request.** Leave neighbouring code alone,
   match its style even where you would differ, and report unrelated problems
   instead of fixing them. Do clean up whatever your own change left unused.
5. **Run it.** A passing compile is not evidence. Exercise the path the user
   cares about and look at the result.
6. **Report what happened.** Include what failed, what you skipped, and what you
   did not check.

Scale this to the stakes. A typo needs none of it. Auth, money, migrations and
deletion need all of it, however small the diff.

## Pick the reference

Start with the one that matches, and follow any reference it explicitly sends
you to — `migrations.md`, `upgrade.md` and `security.md` all hand destructive
or third-party steps to `guard.md` and cannot complete them without it. Do not
read the rest: loading all ten costs more than most tasks.

| Job | Read |
|-----|------|
| Simplify, cut bloat, decide whether to add something, track shortcuts | `references/simplify.md` |
| A bug, a flaky test, a slow path | `references/debugging.md` |
| Review a diff, audit a repo, ask what a change could break, clean comments | `references/review.md` |
| Write or judge tests | `references/testing.md` |
| Shape modules, types, interfaces, shared state | `references/structure.md` |
| Change a schema or backfill data on a live system | `references/migrations.md` |
| Threat-model a diff or a path: authz, injection, secrets, SSRF, traversal | `references/security.md` |
| Bump a dependency, cross a major version | `references/upgrade.md` |
| A destructive command, a secret, a dependency, untrusted content | `references/guard.md` |
| A judgment call none of these settles | `references/principles.md` |

## Arguments

`/penny-craft <mode> [target]`. No mode means infer it from the request.

| Mode | Result | Edits files? |
|------|--------|--------------|
| `simplify` | the target, made smaller with behavior unchanged | yes |
| `review` | ranked findings on the current diff | no |
| `audit` | ranked findings on the whole repo | no |
| `impact` | what a change could break beyond its own files | no |
| `debug` | reproduction, cause, fix, regression test | yes |
| `debt` | a ledger of deliberate shortcuts in the code | no, unless asked |
| `guard` | a safety read of a command, dependency or file | no |
| `secure` | a threat-model pass over a diff or path, at most 10 findings | no |
| `upgrade` | one major version of one dependency, vetted and tested | yes |

Read-only modes stay read-only. A reviewer that quietly fixes what it finds
hides the defect from the person who needed to know about it.

## With the other pillars

- `penny-build` runs the loop. Its IMPLEMENT phase follows
  `references/simplify.md` and its REVIEW phase follows `references/review.md`.
- When routed from `penny` for an unknown-cause bug, `debug` diagnoses the
  reproduction and root cause only, then stops and hands back to choose DO or
  BUILD for the fix (do not implement the fix or add a regression test).
- `penny-design` owns anything a user looks at.
- `penny-miser` owns what the work costs in tokens.
