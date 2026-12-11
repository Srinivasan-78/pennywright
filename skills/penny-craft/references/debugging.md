# Debugging

Order matters more than cleverness: **reproduce, shrink, explain, test the
explanation, fix, lock it in.** The usual failure is skipping to the fix, which
feels fast and produces a patch over a symptom.

## 1. Get one command that fails

Find a command that shows this exact bug, in seconds, the same way each time.
Until it exists, do not theorise: you cannot tell a right theory from a wrong one.

Try the cheapest that reaches the bug:

- A test at the level where the bug is visible.
- A `curl` or CLI call with a saved input, compared with the right output.
- A short script calling the suspect function directly.
- A headless browser script, for UI. See the Playwright guide in `penny-build`.
- A captured request, payload or log, replayed.
- Two versions or configs on the same input, outputs compared.
- `git bisect run <command>` when it used to work.

Check that it fails for the reason the user reported. A nearby but different
failure leads to a correct fix for someone else's bug.

**Intermittent?** Raise the rate instead of waiting: loop it 100 times, run copies
in parallel, add delays at suspected races, pin the clock and the random seed.
One in two can be debugged. One in a hundred cannot, so keep going.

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
