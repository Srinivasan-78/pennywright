# Releasing

A release is the one action in this skill that other people can see and you
cannot take back. Everything below is about making it reversible and making the
version number mean something.

**Never publish without the user's explicit go-ahead.** Not inferred from "ship
it", not inferred from their approval of the work, not inferred from a green
build. Build the artifact, verify it, write the rollback note, show them the
version and the changelog, and stop. Publishing is the step where being wrong
is public and permanent — an unpublish is a worse event than a delayed release,
and a yanked version breaks every lockfile that already pinned it.

## 1. The version bump

Semver, decided by what changed for the **consumer**, not by how much work it
was:

| Change | Bump |
|--------|------|
| A consumer's working code stops working, or behaves differently | **major** |
| New capability, everything that worked still works | **minor** |
| A fix with no interface change | **patch** |

The rules that get this wrong in practice:

- **A bug fix that someone depends on is a major.** If the old behaviour was
  documented, or has been there long enough to be relied on, "fixing" it breaks
  callers. Say so and bump major, or keep the old behaviour behind a flag.
- **Removing anything is a major.** A function, a field from a response, a
  config key, an exit code, a log line someone greps.
- **Narrowing an input or widening an output is a major.** Accepting less, or
  returning a type a consumer must now handle, both break code that compiled.
- **Pre-1.0 is not an excuse.** `0.x` means the interface is unstable; it does
  not mean a breaking change needs no note.
- **One version per release.** If you cannot decide between minor and major,
  it is a major.
- **Apply, commit, and test the bump before tagging.** Update the package's
  version fields, commit that change, and run the test suite on that commit
  before creating the tag — tagging an unbumped commit builds an artifact that
  still reports the old version.

## 2. The changelog

Built from the commits since the last tag, never from memory:

```bash
git describe --tags --abbrev=0 --match '<pkg>@*' <tested-sha>   # latest tag before tested commit (or git describe --tags --abbrev=0 <tested-sha> in single-package repos)
git log --oneline --no-merges <last-tag>..<tested-sha>
git log --oneline --merges <last-tag>..<tested-sha>        # conflict resolutions can break things too
git diff --stat <last-tag>..<tested-sha>                   # inspect the full release-range diff
```

If no matching tag exists (first release), review all commits through `<tested-sha>`
and compare `<tested-sha>` with the empty tree (`git hash-object -t tree /dev/null`).

Then:

- **Group by type**: Breaking, Added, Fixed, Changed, Internal. Breaking first,
  always, and Internal last or omitted.
- **Cap it at 30 lines.** Past that nobody reads it, so the entry that mattered
  is as good as unwritten. If the range has more than 30 commits worth
  mentioning, that is a sign to group harder — one line per user-visible change,
  not one per commit. Nine commits fixing one bug is one line.
- **Write for the consumer, not the author.** "Refunds now use the order's
  amount, not the request's" beats "fix pay.ts". A reader wants to know whether
  this release affects them.
- **Every Breaking line says what to do.** The old call, the new call. A
  breaking change with no migration line costs every consumer the same
  half-hour of guessing.
- **Omit nothing that breaks.** A changelog that hides a breaking change is
  worse than no changelog, because it was trusted.

## 3. Tag, build, verify the artifact

In this order, and the third step is the one people skip:

1. **Tag** the commit you tested, not `HEAD`. If anything landed since, either
   re-run the checks or tag the earlier commit.
2. **Build the artifact from the tag itself**, in a clean tree — a fresh clone
   or a new clean `git worktree` at `<tag>`, so nothing uncommitted and no stale
   ignored build output can get in (`git checkout <tag>` keeps ignored build
   artifacts on disk). Check out the tag in that clean tree rather than
   building where you stand: if you tagged the tested commit A while HEAD has
   moved to B, a "clean" build still produces B. The artifact then contains
   untested code and does not match the tag people will read it from, which is
   the one discrepancy nobody goes looking for.
3. **Verify the artifact, not the source.** This is the whole point: the tests
   passed against your working tree, which is not what you are shipping.
   - Install it the way a user would, into an empty directory.
   - Import or run it from there and exercise one real path.
   - List the files inside it and check nothing is missing and nothing private
     got in — a missing entry point and a committed `.env` are both found here
     and nowhere earlier.

   A packaging mistake passes every test in the repo. The published artifact is
   the first place it is visible, and by then it is public.

## 4. The rollback note

Before publishing, write down — in the release notes or the PR — the answers
to:

- **What is the previous good version?** The exact number a consumer pins to
  get back.
- **How is this undone?** Most registries do not allow deleting a published
  version, so the honest answer is usually "publish the previous code again",
  not "unpublish". Say which.

  **Then check what number that revert deserves.** Shipping the old code as the
  next *patch* is only safe if the bad release added nothing. If 2.4.0 added an
  API and anyone has adopted it, republishing 2.3.1's code as 2.4.1 removes that
  API in a patch — which breaks every consumer taking patch updates
  automatically, by the same rule in §1 that calls removal a major. Either keep
  the new interface and revert only the broken part, or ship the rollback as the
  next major and say so.
- **What cannot be undone?** A migration that ran, a schema that changed, a
  webhook that fired, a cache that was invalidated. If the release includes a
  migration, read `../../penny-craft/references/migrations.md` first — the rollback
  story there is the release's rollback story.

A release whose rollback is "we would work it out" has no rollback.

## 5. Then stop and ask

Show the user, in this shape, and wait:

```
release 2.4.0  (from 2.3.1, minor — adds X, nothing removed)
tag:       v2.4.0 at 9c1f2ab (the commit VERIFY passed)
artifact:  built clean, installed into an empty dir, imported, one path run
           12 files, no .env, entry point present
changelog: 14 lines, 0 breaking
rollback:  pin 2.3.1; restore the old code as 3.0.0, or retain X in 2.4.1
not run:   nothing

publish? this is public and permanent.
```

Only on an explicit yes, publish. Then confirm the published version resolves
from a clean install, because a publish that half-succeeded is a real state.
