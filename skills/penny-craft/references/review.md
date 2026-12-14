# Review

Read-only. Report findings; do not fix them unless asked.

## Reviewing a diff

**Get the real diff.** When `HEAD` and `<base>` exist, run
`mb=$(git merge-base HEAD <base>)` and if non-empty run `git diff "$mb" HEAD`
(so target-branch advances do not appear as reversals and uncommitted reverts do
not hide committed branch changes), plus working-tree changes separately when
needed and untracked files from `git status --porcelain`. If `git merge-base`
returns nothing, fetch more history and retry; if the histories are unrelated,
report that instead of claiming a branch diff. When `HEAD` exists but `<base>` is missing or unavailable, fetch or identify
`<base>` and retry; if it remains unavailable, report that the committed
branch diff was not reviewed. In both cases (and when `HEAD` itself is
unavailable, skipping only the committed branch diff), inspect staged changes
with `git diff --cached`, unstaged changes with `git diff`, and untracked files
from `git status --porcelain`. Review the code, never the author's summary of it: the
summary describes what they meant to do.

**State the intent in one sentence.** Then check for drift both ways: changes the
intent does not need, and parts of the intent the diff does not deliver.

**Read outward one step.** Callers of what changed, and whatever the changed code
calls. Most serious bugs sit where a correct change meets an assumption elsewhere.

### What to look for, in order

1. **Correctness.** Empty, null, zero, one, many, duplicate, huge, negative,
   Unicode. Off-by-one. Missing `await`. Wrong comparison. Errors swallowed. Two
   requests at once. Failure halfway through.
2. **Security.** Input reaching a query, shell, path, template or redirect
   unescaped. A missing ownership check, where being logged in is not the same as
   being allowed. Secrets in code, logs or errors. A dependency the diff adds
   goes to `references/guard.md`.

   That is the "did this change introduce a hole" pass, and it is all most diffs
   need. When the answer matters — auth, payments, uploads, anything
   internet-facing — run `references/security.md` instead: it starts from the
   attacker rather than the diff, so it also finds the holes that were already
   there, and it caps itself at 10 findings so the report gets acted on.
3. **Data.** A migration that locks, loses or cannot be reversed. Old code
   running against the new schema during a deploy. If the diff touches a schema
   or backfills rows, review it against `references/migrations.md` — it carries
   the numeric caps (5 s lock timeout, 10k-row batches) and the rules a diff
   cannot show you it has broken.
4. **Load.** Queries inside loops. Unbounded results. No timeout on a network
   call. Memory that grows. Listeners and handles never released.
5. **Tests.** Would they fail if the code were wrong? See `references/testing.md`.
6. **Excess.** Anything in the "what to cut" table of `references/simplify.md`.

### Earn each finding

Before writing one down, build the failing case: these inputs, this state, this
wrong result. Then try to disprove it by reading the code that might already handle
it. Unproven suspicions go under "not verified", or nowhere. A review with three
real defects gets acted on; one with three real and twelve maybes gets skimmed.

### Report

```
BLOCKING  src/pay.ts:42  Refund uses the request's amount, not the order's.
          POST /refund {amount: 9999} refunds more than was paid.
          Fix: read amount from the order row.
SHOULD    src/pay.ts:60  No timeout on the bank call; a hang ties up the worker.
NICE      src/pay.ts:12  `formatCents` duplicates `lib/money.ts:8`.

Checked: concurrency, auth, rounding. Not checked: the webhook path.
```

| Rank | Meaning |
|------|---------|
| BLOCKING | wrong result, data loss, security hole, or a requirement missed |
| SHOULD | will cause trouble under likely conditions |
| NICE | cheaper to fix now than later |

Formatting and taste are not findings. "No findings" is a complete review: say it,
and say what you checked.

## What could this break? (`impact`)

Listing callers is the easy part. Look where search cannot follow:

- Data already stored, queued, cached or in flight in the old shape.
- Consumers outside the repo: other services, mobile apps still on the old
  version, exports, dashboards, cron jobs.
- Names built at runtime: reflection, string keys, env vars, feature flags, CSS
  selectors in tests.
- Order: startup, teardown, retries, the moment when half the fleet is new.

Then find **the fact the change's safety rests on**, for example "nothing reads
this column after the 4.2 release". Prove it by running something. Report the
fact, how you proved it, remaining risks by likelihood and cost, what you ruled
out, and the cheapest check before merging. If you could not prove it, say
`unproven`.

## Auditing a repo

1. **Map before judging.** Entry points, the main flow, where state lives, how it
   is tested. Cap it at about ten files read in full.
2. **Find the hot spots.** Files that are large and change often are where defects
   live:
   ```bash
   git log --since=6.months --name-only --format= | sort | uniq -c | sort -rn | head -20
   ```
3. **Look for** correctness and security first, then load, duplication, dead code,
   unused dependencies, and missing tests on the risky paths.
4. **Rank by the cost of leaving it**, and cap the report at 15. Give each a
   location, what goes wrong, the fix, and a size: S, M or L.
5. **Finish** with the one thing to do first, and what is in good shape. Someone
   deciding what not to touch needs that too.

## Comments in code

Keep comments that carry what the code cannot: why, constraints, units, links to a
bug, a warning, an ordering requirement, public API docs, licence notices, tool
directives.

Remove comments that repeat the line below, narrate steps, draw banners, mark the
end of blocks, record history that git holds, or talk to the reader of the chat
("Now we handle the updated case").

| Remove | Keep |
|--------|------|
| `// increment counter` | `// the bank retries for 3 days, so this must be idempotent` |
| `// ===== HELPERS =====` | `// order matters: auth must wrap logging` |
| `// new improved version` | `// ms, not s` |

When only cleaning comments, change no code at all.
