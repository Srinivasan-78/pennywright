# Migrations

A schema or data change is the one kind of edit you cannot fix by pushing
another commit. The old code is still running, the old rows are still there, and
a rollback does not un-drop a column. So the whole discipline below exists to
keep every intermediate state **deployable on its own (steps before new-only
writes can revert; later steps are fix-forward)**.

Skip compatibility steps only when there is no existing data, no outside caller,
and no old-version reader or writer can run during the change. A compatibility
shim nobody needs is the leftover that never leaves. Everything here is the
price of a live system.

## Expand, migrate, contract

Three deploys, never one. Each is safe alone, and each can be the last one if
you stop there.

1. **Expand.** Add the new shape beside the old. Nothing reads it yet. Additive
   only: a nullable column, a new table, a new field the old code ignores.
2. **Migrate.** Deploy dual-writing code — **write both shapes in one transaction;
   never commit them separately.** Split across transactions, a writer can commit the
   old column and crash before the new one, leaving a row that passed the
   comparison permanently inconsistent and invisible to it. Then **wait for
   every old-only writer to drain** before the backfill's final comparison. During a rolling deploy an
   instance still running the old code can update an already-compared row,
   touching only the old column — and the read switch then serves a stale new
   value. Confirm no old-version instance is serving, no transaction it
   started is open, and all queued old-only writes have drained; only then
   backfill, compare, repair each differing row under a lock or with a
   conditional update, and repeat the comparison until it is clean.
3. **Contract.** Switch reads to the new shape and deploy. Wait for old readers
   to drain, make the old column accept omitted values and verify inserts succeed
   (preserving the required rollback path), then **deploy a version that writes
   only the new shape and verify it is the only one running.** Drain all queued
   and in-flight reads and writes that use the old shape, and only then drop the
   old column: dropping it while any instance still uses it or a queued job
   remains pending makes those operations fail.

   **The rollback window closes at the new-only-write deploy, not at the drop.**
   From the moment a write touches only the new column, rolling back to a
   version that reads the old one serves stale data — the column still exists,
   so nothing errors and nothing tells you. Before reverting dual writers,
   switch reads back to the old shape and drain new readers. If old-only writes
   resume, repeat the backfill and comparison before switching reads again.
   Treat everything after the new-only-write deploy as fix-forward, and say
   which side of that line you are on before you deploy.

The contract step is where you find out whether you did the first two properly.
If dropping the old shape is scary, something still reads it — go and find out
what.

**The old code must still run against the new schema for the whole of the
deploy.** Not as a courtesy: during any rolling deploy, blue/green cutover or
canary, both versions are live at once, and a reader that has not been restarted
yet will hit the new schema. This is what makes "add a NOT NULL column with no
default" an outage rather than a migration.

## Numeric caps

These are the numbers, not vibes. Each one has a specific failure behind it.

- **Lock timeout ≤ 5 s.** Set it explicitly before the DDL, every time. Without
  one, a migration that wants a lock queues behind a long-running read, and then
  every subsequent query queues behind the migration — a full outage from a
  change that would have taken 40 ms. Five seconds is long enough to win an
  uncontended lock and short enough that failing is cheaper than waiting. On
  failure, retry; do not raise the timeout.
- **Backfill batches ≤ 10,000 rows.** A single `UPDATE` over a large table holds
  one transaction open for its whole duration, which bloats the undo log,
  blocks vacuum, and cannot be interrupted without losing all of it.
- **One transaction per batch, committed before the next.** This is what makes a
  backfill resumable: kill it halfway and the committed batches stay done.
- **Advance the cursor inside the batch's own transaction.** The cursor — the
  last id processed — is what stops a restart beginning again. Write it in the
  same transaction as the rows it describes, so the two commit or roll back
  together. Saved separately and first, a crash rolls the batch back while the
  cursor keeps the new value, and the restart skips rows that were never
  written. Those rows stay wrong until the comparison catches them, and the
  backfill reports complete when it is not.
- **Sleep between batches** if the database is serving traffic. Watch replica
  lag rather than guessing, and stop the backfill when it grows.

## Rehearse the rollback on a copy

On a copy of production data, run **up, then down**, before you run up
anywhere real.

That order is the whole point, and it is not the one "rehearse the down first"
suggests. A down migration usually undoes what up created — drops the column
up added — so running it against an untouched copy fails on a column that does
not exist yet, and tells you nothing about rollback. Up first creates the state
the down migration is actually written for.

A down migration is written when you are confident and run when you are
panicking, which is why it is the half that is usually broken. Finding that out
during an incident costs you the incident. Finding it out on a copy costs twenty
minutes.

Some changes have no honest down migration — anything that destroys
information. Say so in the migration itself rather than shipping a `down` that
silently restores nulls where real values used to be. A migration documented as
irreversible is manageable; one that lies about being reversible is not.

## Never combine a rename with a type change

Do them as two migrations, in either order, each deployed separately.

Combined, you cannot tell which half failed, you cannot revert one without the
other, and the old code sees a column that has both moved and changed meaning.
A rename is already two deploys in disguise — add the new name, write both, move
reads, drop the old — so a type change folded into it is four changes in one
step with no safe point in the middle.

Renames in general are worth avoiding for their own sake: the only thing a
rename buys is readability, and it costs a full expand-migrate-contract cycle to
get it safely.

## Destructive steps

`DROP TABLE`, `DROP COLUMN`, `TRUNCATE`, and any `DELETE` or `UPDATE` not
restricted to one row by a unique-key equality are **not migrations you may run
on your own judgment.** Before any of them:

1. Run `references/guard.md` over the statement. It is the pillar's safety read
   and it exists for exactly this.
2. Show the user the statement, the table, the row count it will affect, and
   where the backup is.
3. Get an explicit yes. Not an inferred one from "ship it" or from earlier
   approval of the migration that contained it.

The asymmetry is the whole argument: asking costs one turn, and being wrong
costs data that no amount of agent cleverness brings back. A `DELETE` whose
`WHERE` clause matched nothing in staging and everything in production is the
single most common way an agent destroys a company's data.

## Checklist before you run anything

- [ ] Steps before new-only writes can revert; later steps are fix-forward.
- [ ] The currently deployed code runs against the new schema.
- [ ] Lock timeout set explicitly, ≤ 5 s.
- [ ] Backfill batched ≤ 10k rows, one transaction each, resumable from a cursor.
- [ ] Down migration rehearsed on a copy, or documented as irreversible.
- [ ] No rename combined with a type change.
- [ ] Every destructive statement guarded and approved by name.
