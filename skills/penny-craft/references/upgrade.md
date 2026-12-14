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
git diff --cached --stat -- <lockfile>
git diff --stat -- <lockfile>
git diff --cached -- <lockfile> | awk 'NR<=200'   # only if the cached stat warrants it
git diff -- <lockfile> | awk 'NR<=200'            # only if the unstaged stat warrants it
```

A lockfile is routinely more than 50k tokens, which is more than most whole
tasks, and reading it whole answers nothing you could not get from the stat
line plus a targeted question. `awk` rather than `head` so a long diff does not
kill the pipe.

What the stat is for: a one-major bump that rewrites thousands of lockfile
lines means transitive dependencies moved too, and that is worth a sentence to
the user before continuing.

## Run the official codemod, then the full suite

If the maintainer publishes a migration tool, vet it **before** it executes —
and note that `npx some-codemod` gives you no chance to: it resolves, installs
and runs in one step, from whatever version is latest at that moment. Separate
those steps:

```bash
npm view <codemod> versions --json          # what exists
npm pack <codemod>@<exact>                  # run in an empty temp dir: fetch the tarball, install nothing
```

Then run `references/guard.md` over the unpacked codemod (and over the upgrade
candidate below) **before** any install into the project. Do not install
unvetted Git dependencies — inspect and vet them before any install, including
installs that use `--ignore-scripts` (since npm `prepare` on Git dependencies
still runs). Whenever any non-Git install step runs before vetting completes,
pass `--ignore-scripts` (mandatory, not optional), since install scripts run
before you have read anything. Resolve the
codemod's dependencies into an isolated lockfile without running scripts, vet
every package and integrity hash in that lockfile with `references/guard.md`,
and then install from that same lockfile without re-resolving dependencies
before running the codemod.

The re-vet below covers the upgraded release, not the codemod — usually a
separate package, often a different maintainer, and the thing you are about to
let rewrite your whole source tree. It is the most privileged step in this
process and the easiest to run on reflex because the changelog suggested it.

Vetting the codemod does not cover packages that it fetches at run time.
Search its source for child commands that resolve packages outside its
lockfile, such as `npx`, `npm exec`, `pnpm dlx`, or a `@latest` tag. Vet
each such package at an exact version before it runs, or skip that child
command. Any codemod that installs or restores project packages runs only after
Step 3 below has vetted the updated project lockfile; until vetting completes,
every install must use `--ignore-scripts`.

Once vetted, use it. It encodes decisions you would otherwise guess at, and a
hand-migration that diverges from it will diverge again at the next major.

Before restoring dependencies or running any tests, lint, typecheck, or build,
vet the exact candidate release:

1. Fetch the new release at the exact version without installing it (for example
   `npm pack <package>@<exact>` and unpack to a temp dir).
2. Vet every new or changed package in the project lockfile that the restore or
   checks can execute (including dev tools). Run `references/guard.md` over the
   fetched release and over every such package before restoring `node_modules`
   or running any code from them: a package could have changed hands, added
   install scripts, or widened its dependency tree since you last looked. New
   maintainer plus a new postinstall script is the supply-chain shape worth
   stopping for.
3. Update the declared dependency version in the manifest and resolve the
   updated lockfile with install scripts disabled (e.g.
   `npm install --package-lock-only --ignore-scripts`). Vet every new or
   changed package in that updated lockfile before restoring dependencies.
4. Restore dependencies using the project's package manager and updated
   lockfile (for npm, restore `node_modules` without `--no-save` leftovers;
   for Cargo, use `Cargo.lock` and Cargo).
5. Run the **full** suite plus lint, typecheck and the production build. Not
   the tests for the package you touched: an upgrade's failures appear where the
   dependency is used, which is everywhere, and a type error after a major bump
   is the normal case rather than a surprise.

Review the codemod's diff before committing it. It is a bulk edit by a tool
that does not know your conventions.

## Confirm vetting completed

Confirm step 2 (`references/guard.md`) passed for the exact candidate release
and its resolved dependency tree before accepting the lockfile diff.

## Report

```
upgrade react 17 -> 18  (one major, as required)
changelog:  read 17.0.2..18.3.1 — 3 breaking: render API, strict-mode
            double-invoke, removed default export shim
lockfile:   +412 / -380 lines (stat only) — large, so transitive deps moved;
            did not enumerate which, that needs more than a stat
codemod:    react-codemod@5.4.4 installed pinned, guarded, then run from
            node_modules/.bin — 38 files, diff reviewed
checks:     full suite green, typecheck green, build green
guard:      same maintainer, no new install scripts
next:       18 -> 19 is a separate commit, not this one
```
