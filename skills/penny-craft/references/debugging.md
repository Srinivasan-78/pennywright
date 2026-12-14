# Debugging

Order matters more than cleverness: **reproduce, shrink, explain, test the
explanation, fix, lock it in.** The usual failure is skipping to the fix, which
feels fast and produces a patch over a symptom.

## 1. Get one command that fails

Find a command that exposes this bug. Record its failure rate if it is
intermittent. Use repeated runs to test theories when a deterministic
reproduction is not available.

Try the cheapest that reaches the bug:

- A test at the level where the bug is visible.
- A `curl` or CLI call with a saved input, compared with the right output.
- A short script calling the suspect function directly.
- A headless browser script, for UI. See the Playwright guide in `penny-build`.
- A captured request, payload or log, replayed.
- Two versions or configs on the same input, outputs compared.
- Initialize `git bisect` with known bad and good revisions. Use a command that
  returns `0` for good, a status from `1` through `127` excluding `125` for the reproduced bug (map crash statuses such as `139` into that range), and `125` when
  setup prevents testing, run `git bisect run <command>`, then run
  `git bisect reset` before making the fix.

Check that it fails for the reason the user reported. A nearby but different
failure leads to a correct fix for someone else's bug.

**Intermittent?** Raise the rate when practical (loop it 100 times, run copies
in parallel, add delays at suspected races, pin the clock and the random seed).
If the rate cannot be raised further, diagnose at the observed rate using
repeated runs.

**Cannot reproduce?** Say so. List what you tried and ask for one thing: access, a
log, a recording, or leave to add logging. A guess labelled as a fix is worse than
none, because it closes the ticket.

Strip tokens, passwords and personal data from anything you paste.

## 2. Shrink it

Take away one thing, run it again, and repeat: data, config, steps. Stop when
removing anything makes the failure vanish. What is left is nearly the answer, and
it becomes the regression test.

## 3. Explain it, more than once

Write three to five possible causes, most likely first. Each must predict
something:

> The cache key ignores locale, so clearing the cache between requests hides it.

One with no prediction is a hunch; sharpen or drop it. Listing several matters
because the first plausible story is hard to stop believing.

Read the whole error, and the library's code if it is involved. Check the boring
causes early: wrong branch, stale build, old dependency, wrong environment,
unsaved file.

## 4. Test the explanation

One change at a time, each aimed at one prediction. A debugger beats a print, and
one print at a boundary beats ten inside. Tag temporary logs with a shared marker,
such as `DBG-7f3`, so removing them is one search.

| Symptom | Look first at |
|---------|---------------|
| Works locally, fails in CI | versions, env vars, timezone, case-sensitive paths, test order |
| Fails only sometimes | shared state, unawaited work, clocks, ports, random data |
| Broke with no code change | dependency update, expired token or certificate, data, upstream API |
| Right value, wrong place | async order, closures, stale cache, mutation of a shared object |
| Slow | measure first: query count, then payload size, then CPU |

**Two fixes failed?** Stop. Write what both assumed, and test that.

## 5. Fix the cause

Trace back to the first wrong value. Before adding a check there, ask whether that
value should ever occur. If it should not, the check hides the bug and moves the
crash.

Search for the same mistake elsewhere. Fix the ones in scope, list the rest.

## 6. Lock it in

1. Turn the shrunk case into a test. Watch it fail without the fix.
2. Apply the fix. Watch it pass.
3. Run the original, unshrunk case and the full suite.
4. Remove the temporary logs.

If no test can reach the bug, that is a finding about the design: report it.

## Report

Cause in one sentence, evidence, fix, test, and whether it exists anywhere else.

## Performance

Write the number, the machine and the input before changing anything. Profile,
change the largest cost, measure the same way again. Three runs at least, median
reported. If the result is surprisingly good, suspect the measurement: warm cache,
smaller input, skipped work, or an error returned early.

## Production incidents

The method above assumes you can take your time. In an incident you cannot, and
the order changes.

**Mitigate before you diagnose.** Roll back, disable the flag, scale out, fail
over. Every minute spent understanding the cause is a minute the users are
still broken, and the cause is usually easier to find once the pressure is off
and you can reproduce it somewhere safe. The one exception is a mitigation that
destroys the evidence: take a snapshot of the logs and the bad data first, then
mitigate.

**Build the timeline from logs and traces, with every read capped.** Production
logs are unbounded and an incident is the worst moment to blow up your context:

```bash
# Redact credentials/tokens before printing bounded timestamps and summary fields from a byte-bounded log tail
python3 - <<'PY'
import os, re, sys
pat = re.compile(
    r'(?<=://)[^/\s:@]+:[^/\s@]+(?=@)|(api[_-]?key|token|secret|password)\s*[=:]\s*\S+',
    re.IGNORECASE,
)
ts_pat = re.compile(r'(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?|\d{2}:\d{2}:\d{2})')
max_bytes = 256 * 1024
max_rec = 4096
with open("app.log", "rb") as fh:
    fh.seek(0, os.SEEK_END)
    size = fh.tell()
    offset = max(0, size - max_bytes)
    fh.seek(offset)
    data = fh.read(max_bytes)
lines = data.decode("utf-8", errors="replace").splitlines()
if offset > 0 and lines:
    lines = lines[1:]
matches = [l[:max_rec] for l in lines if any(k in l.lower() for k in ("error", "fatal", "panic"))]
for line in matches[:20]:
    m = ts_pat.search(line[:200])
    ts = m.group(1) if m else line.split(None, 1)[0][:32]
    clean = pat.sub("[REDACTED]", line.rstrip())
    print(f"{ts}  {clean[:160]}")
if offset > 0:
    print(f"[truncated to last {max_bytes // 1024} KiB]", file=sys.stderr)
if any(len(l) > max_rec for l in lines):
    print(f"[records capped at {max_rec} chars]", file=sys.stderr)
if len(matches) > 20:
    print(f"[truncated matches: showed 20 of {len(matches)}]", file=sys.stderr)
PY
```

`-m` and `-n` are not politeness. A 2 GB log read whole leaves no room to think
about what it said. What you want is four timestamps: when it started, when it
was noticed, when the last deploy or config change landed, and when it was
mitigated. The gap between the first two is your detection gap.

**Establish the blast radius before writing any postmortem.** Which users, how
many, which endpoints, over what window, and whether any data was written wrong.
"Everything was down" and "0.3% of writes silently dropped a field" need
different responses, and the second is worse. Durable damage ranks above
downtime: an outage ends, bad rows persist.

**The postmortem is 5 lines.** Blameless, and written while it is fresh:

```
Impact:    what broke, for whom, how long, any durable damage
Cause:     the mechanism, not the person
Fix:       what was changed, and whether it is permanent or a stopgap
Detection: how long until someone knew, and why not sooner
Follow-up: the one change that prevents recurrence, with an owner
```

Five lines because a five-page postmortem is filed and a five-line one is read.
If Follow-up lists six items, nothing will happen; pick the one that would have
prevented this and let the rest be ordinary backlog. "The person should be more
careful" is not a cause, and a system that depends on nobody making a mistake
has already failed.
