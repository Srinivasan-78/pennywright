# Simplify

Less code that does the same job. The target is fewer things to understand, not
fewer characters: a dense one-liner that takes a minute to read is worse than
four plain lines.

## Before adding anything

Stop at the first yes:

1. **Can it be left out?** Nobody asked and nothing fails without it.
2. **Is it already here?** Search the repo for the behavior, not just the name.
3. **Does the language or platform do it?** Standard library, browser, database
   constraint, HTML element, CSS.
4. **Does an installed dependency do it?** Use that before adding another.
5. **Can it be a line inside an existing function?** Put it there.

Otherwise write the plainest version that covers the real cases.

A new dependency needs a reason that survives this question: would you accept its
bugs, updates and security notices in exchange for the lines it saves?

## What to cut

| Smell | Replace with |
|-------|--------------|
| A wrapper that only forwards its arguments | the thing it wraps |
| An interface with one implementation and no second in sight | the implementation |
| A config option nobody sets | the value |
| A factory, registry or plugin system with one entry | a direct call |
| A boolean parameter that picks between two bodies | two functions |
| `try/catch` that logs and continues | let it fail, or handle it properly |
| A check for a state the types or caller already rule out | nothing |
| Copies of one rule in several files | one function, or one table |
| Hand-written loops over what the library already does | the library call |
| Commented-out code, unused exports, stale flags | nothing; git remembers |
| State that can be computed from other state | the computation |
| A class with no state between calls | functions |

Three similar lines are cheaper than a premature abstraction. Extract when the
third copy appears **and** all three must change together.

## What not to cut

Simplifying these is how a tidy diff becomes an incident:

- Validation of data from users, networks or files.
- Error handling for things that happen: timeouts, missing files, full disks.
- Auth checks, escaping, rate limits, transactions, idempotency keys.
- Accessibility attributes, and loading, empty and error states.
- Tests, unless they assert nothing.
- Anything whose purpose you cannot explain. Find out first, from blame, tests
  and callers. Odd code is often a bug fix with no comment.

## How far to go

| Level | Do | Use when |
|-------|----|----------|
| light | cut only within the lines being changed | default inside another task |
| normal | simplify the named file or module | the user asked to simplify |
| deep | reconsider the design, propose before editing | the user asked for an overhaul |

## Procedure

1. Run the tests. With none, write one that pins current behavior; without it you
   are guessing that nothing changed.
2. List cuts, largest first, each with what makes it safe.
3. Apply one at a time, running the check between.
4. Report lines before and after, what was cut, and what you left alone and why.

Never claim behavior is unchanged without naming the check that shows it.

## Shortcuts, on purpose

A shortcut is fine when it is visible and has an end. Mark it where it lives:

```
// shortcut: loads all rows in memory; revisit when orders pass 10k
```

Two parts, both required: **what was skipped**, and **the condition that makes it
a problem**. "Fix later" never comes true, so a marker with no condition is
already lost.

### The ledger (`debt` mode)

```bash
python3 - <<'PY'
import os, re, subprocess
out = subprocess.run(["git", "grep", "-nz", "shortcut:"], capture_output=True).stdout
if not out:
    out = subprocess.run(["rg", "-n0", "--hidden", "shortcut:", "--glob", "!.git", "--glob", "!node_modules", "--glob", "!dist", "."], capture_output=True).stdout
seen = set()
for rec in out.splitlines():
    if b"\x00" not in rec: continue
    path, rest = rec.split(b"\x00", 1)
    m = re.match(rb"(\d+)[:\x00]", rest)
    if m:
        p = path.decode("utf-8", "replace")
        if p.startswith("./"): p = p[2:]
        seen.add((p, int(m.group(1))))
for p, ln in sorted(seen): print(f"{p}:{ln}")
PY
```

Inspect reported locations only through a redacted tool — never print matched
line contents (an untracked config line may contain credentials).

| Where | Skipped | Revisit when | Status |
|-------|---------|--------------|--------|

Status is `waiting`, `due` (the condition is now true, so check it), or
`no condition`. List `due` first. Report it in chat; write a file only if asked.
