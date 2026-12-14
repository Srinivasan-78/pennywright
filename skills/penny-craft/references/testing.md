# Testing

A test is worth keeping if it fails when users would notice and passes when only
the insides changed.

## Choosing what to test

Test through the interface that callers use. Spend effort by consequence:

1. Money, permissions, data loss: every branch.
2. Logic with rules: normal, edges, and each rejection.
3. Wiring: one end-to-end pass through the main path.
4. Getters, framework behavior, types: nothing. They are tested elsewhere.

Use the cheapest level that can see the failure. Pure logic gets unit tests;
queries need a real database; flows need a browser, and few of them.

## The cycle

Write one test, watch it fail for the stated reason, write just enough to pass,
repeat. A test never seen failing may be incapable of it. Go one behavior at a
time: a batch of tests written ahead fixes the design before you have learned
anything from it.

The build loop is the deliberate exception. Its TEST phase writes the acceptance
tests up front because they encode criteria already agreed, and a separate agent
writes the code. The cycle applies to the smaller tests added along the way.

## Good tests

- **Named for the behavior:** "rejects an expired coupon", not "test3".
- **Arrange, act, assert,** with one reason to fail.
- **Expected values from outside the code:** a worked example, the spec, a literal.
- **Independent:** any order, in parallel, no shared rows.
- **Deterministic:** clock, randomness and network under control.
- **Quick:** the suite people run is the one that finishes.

## Bad tests

| Sign | Why it fails you | Instead |
|------|------------------|---------|
| The assertion repeats the code's formula | agrees with the bug | a hand-checked value |
| Mocks your own modules | passes while the pieces do not fit | mock only network, clock, payments |
| The mock does what the real service never would | tests fiction | a recorded response |
| Asserts that calls were made | breaks on refactor, misses wrong results | assert the outcome |
| Large snapshot | approved unread | assert the fields that matter |
| `sleep(2000)` | slow and still flaky | wait for the condition |
| No assertion, or only "does not throw" | cannot fail | say what should be true |
| Skipped with no reason | a hole that looks like coverage | fix or delete |

**Never weaken a test to make it pass.** Deleting a case, loosening an
assertion, widening a tolerance or adding a skip removes the evidence that the
code works, which is the only thing the test was for.

Correcting a test is different and allowed: if the expected value is simply
wrong — a typo, a miscomputed fixture, an assertion that never matched the
stated requirement — fix it and say what was wrong and why the new value is
right. The test for which one you are doing: does the change make the test
able to catch fewer bugs? Then it is weakening. If the requirement itself
changed, say that too.

## Is this suite any good?

Break the code on purpose: flip a comparison, return early, drop a line. If nothing
goes red, a test is missing. Two or three such breaks on the riskiest function say
more than a coverage percentage, which counts lines run rather than lines checked.
For read-only reviews and audits, inspect tests without changing source; if
mutation testing is authorized, use a disposable copy and preserve the working
tree.

## Edges worth a minute

Empty, one, maximum, over maximum. Null or missing. Duplicate. Wrong type.
Unicode, emoji, right-to-left. Leap day, daylight saving, time zones. Rounding.
Permission denied. Timeout. Called twice. Two at once.
