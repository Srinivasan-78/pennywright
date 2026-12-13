# Dependency upgrades

An upgrade is a change you did not write, applied to code you did not read. The
whole job is shrinking the blast radius so that when something breaks you know
which upgrade did it.

## One major version at a time

Never jump two majors in one step. Each major is a separate commit, with the
suite green in between.

Going 2 → 4 directly means every failure has two possible causes, the changelog
you are reading describes migrations that assume you already did the earlier
one, and the official codemods are written to run in sequence. Two careful
steps take less time than one step you then have to bisect.

Minors and patches batch freely. Majors never do.

## Read the changelog for exactly that range

Not the latest release notes, not the README: the entries between the version
you have and the version you are going to.

```bash
npm view <pkg> versions --json        # what the real version numbers are
```

What you are looking for, in order: breaking changes, removed APIs, changed
defaults, and the minimum runtime version. A changed default is the one that
bites, because nothing errors — behaviour just differs, and the test that would
have caught it was written against the old default.

If a major has no changelog for its range, that is itself a finding. Say so and
treat the upgrade as unvetted.

## Cap the lockfile diff at 200 lines

```bash
git diff --stat <lockfile>             # always
git diff <lockfile> | awk 'NR<=200'    # only if the stat looks wrong
```

A lockfile is routinely more than 50k tokens, which is more than most whole
tasks, and reading it whole answers nothing you could not get from the stat
line plus a targeted question. `awk` rather than `head` so a long diff does not
kill the pipe.

What the stat is for: a one-major bump that rewrites thousands of lockfile
lines means transitive dependencies moved too, and that is worth a sentence to
the user before continuing.

## Run the official codemod, then the full suite

If the maintainer publishes a migration tool, **run `references/guard.md` over
the tool before installing or executing it**, then run the vetted tool. The
re-vet below covers the upgraded release, not the codemod — which is usually a
separate package, often with a different maintainer, and which you are about to
let rewrite your whole source tree. That is the single most privileged thing in
this process and the easiest to run on reflex because the changelog suggested it.

Once vetted, use it. It encodes decisions you would otherwise guess at, and a
hand-migration that diverges from it will diverge again at the next major.

Then run the **full** suite plus lint, typecheck and the production build. Not
the tests for the package you touched: an upgrade's failures appear where the
dependency is used, which is everywhere, and a type error after a major bump is
the normal case rather than a surprise.

Review the codemod's diff before committing it. It is a bulk edit by a tool
that does not know your conventions.

## Re-vet the new version

A version you trusted is not a version you have vetted. Run
`references/guard.md` over the new release: the package could have changed
hands, added install scripts, or widened its own dependency tree since you last
looked. New maintainer plus a new postinstall script is the supply-chain shape
worth stopping for.

## Report

```
upgrade react 17 -> 18  (one major, as required)
changelog:  read 17.0.2..18.3.1 — 3 breaking: render API, strict-mode
            double-invoke, removed default export shim
lockfile:   +412 / -380 lines (stat only); 6 transitive majors moved
codemod:    npx react-codemod update-react-imports — 38 files, diff reviewed
checks:     full suite green, typecheck green, build green
guard:      same maintainer, no new install scripts
next:       18 -> 19 is a separate commit, not this one
```
