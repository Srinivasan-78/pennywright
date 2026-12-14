# Structure

Where code goes, so that the next change is small.

## Modules

Judge a module by how much it does against how much you must know to use it.
Everything a caller has to know counts: arguments, ordering, error cases,
configuration, speed.

- **Aim for little to know, much done.** `sendReceipt(orderId)` hides templates,
  retries and providers.
- **Suspect much to know, little done.** Nine options that map to nine lines only
  move the complexity to callers.

**The removal question:** if this module vanished, would callers get simpler or
more complicated? Simpler means delete it.

**Signs to merge:** two files always edited together; one that only passes data
through; a name that needs "and".
**Signs to split:** one file changed for unrelated reasons; a test that needs half
the system.

Do not add an abstraction for a second case that has not arrived. With two real
cases you can see what varies. With one you are guessing, and the guess becomes
the thing you work around.

## Data

Settle these before writing logic:

1. What are the records, and what identifies one?
2. Who owns each, and who else may write it?
3. Which combinations must never exist? Make them impossible to write.

```ts
// allows {loading: true, error: "x", data: [...]}
type Loose = { loading: boolean; error?: string; data?: Row[] };

// does not
type Strict =
  | { kind: "loading" }
  | { kind: "failed"; error: string }
  | { kind: "ready"; data: Row[] };
```

When the same condition appears in three places, the rule wants a home: a lookup
table, a state machine, or a type.

Use the project's own words. If the business says "booking", code that says
"reservation" costs every reader a translation.

## Boundaries

- **Parse at the edge.** Turn JSON, forms, env vars and query strings into checked
  types on arrival. Inside, trust them.
- **Keep decisions apart from effects.** Put the logic in functions with no I/O,
  and a thin layer around them that reads and writes. The first half needs no
  mocks to test.
- **Wrap what you do not control** once, at the edge, if more than a couple of
  places use it.

## Errors

Expected failures (not found, invalid, declined) are part of the interface: return
or type them. Bugs should crash loudly near the cause. Messages say what happened,
to what, and what to do next.

## Work that repeats or overlaps

- Make retries and concurrent deliveries safe. Commit local effects and the
  idempotency record atomically. For external effects, use the provider's
  idempotency key and reconcile incomplete attempts.
- Two writers on one record: give each its own, or use a transaction or version
  check. A lock is the last choice.
- Any network call has a timeout. Any retry has a limit, a growing delay, and a
  target that is safe to repeat.

## Changing a live system

For anything with existing data or outside callers, go in steps that each work
alone:

1. **Add** the new shape beside the old.
2. **Migrate consumers to accept both message shapes (or use a compatible API
   version), then write both representations atomically, or use a durable
   recovery and reconciliation mechanism that prevents partial writes from
   being accepted**, while reading the old.
3. **Backfill** and compare existing data.
4. **Read** the new — stop old-only writers and drain their queued and
   in-flight writes. Reconcile afterward before switching reads. Alternatively,
   ensure old-only writes also update the new representation before they are
   accepted. Switch reads only after reconciliation succeeds.
5. **Remove** the old shape only after all supported callers have migrated, all
   producers have stopped sending it, and queued and in-flight operations using
   it have drained. Otherwise, retain it in a supported API version.

Each step deploys by itself, but they are not all reversible. **Steps 1 to 3
can be rolled back while reads use the old shape (if old-only writes resume,
repeat the backfill and comparison before switching reads). The rollback window
closes the moment writes stop maintaining the old shape, and step 5 is final.** From that point, rolling back to a
version that reads the old shape serves stale data — the old field still
exists, so nothing errors and nothing tells you. After step 5 the same rollback
fails outright, on a field that is gone.

So decide before you stop dual-writing whether you are still willing to roll
back, and treat everything after as fix-forward.

Skip compatibility steps only when there is **no existing data, no outside
caller, and no old-version reader or writer can run during the change**. Records
already written in the old shape are a caller too, just an asynchronous one:
change the reader without converting them and every old record becomes
unreadable. With none of those, change every caller in one pass: a
compatibility layer nobody needs is the leftover that never leaves.

For a database schema or a data backfill, read `references/migrations.md` before
writing anything. The shape above is the same, but the failure modes are
specific and the caps are numeric: lock timeouts, batch sizes, which steps need
the user's explicit approval.

## Splitting work

Cut by outcome, not by layer. "A user can save a draft" goes through database, API
and screen and can be tried. "All the tables" cannot. Do enabling refactors first
and separately, so the real change is easy to read.

A mechanical change across many files, such as a rename, is the exception: script
it, run the script, review the script.
