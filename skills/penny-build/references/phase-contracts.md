# Phase contracts

Each subagent does exactly one phase. Read `BUILD_STATE.md` for input, write your
own section, and in one completion update commit your proposed `Status` (or leave
it for the orchestrator on a waived spike phase), `Active: none`,
`Gate: pending <PHASE> iter<N> (<attempt-id>)`, and your `## Loop log` line — then report
`PASS` or `BLOCKED` plus a 3-line summary. Keep everything verbose — full command
output, long diffs, dead ends — inside the state file, not in your report.

Some phases name a guide in a sibling skill. Its path is relative to the folder
holding **this** file, so resolve it against your `Contract file:` path. If it is
missing, carry on without it and note that in your section.

---

## 1. PLAN — `plan-agent`

**Read:** `## Request`. The working repo: its README, package manifest, existing
structure, test setup, and conventions. Do not read the whole codebase — sample
enough to plan accurately.

**Read:** `## Request`, `.penny/notes.md` when it exists, and the repository's
existing durable-notes location (such as `docs/project-notes.md`) when present
— include relevant notes in the plan.

**Do:**
- Restate the goal in one paragraph and list explicit non-goals.
- For greenfield: choose the stack and justify it in 2–3 lines; define the
  project layout and the first vertical slice.
- For existing apps: identify every module/file the change touches and the
  conventions to follow.
- **If this is a monorepo, name the affected packages.** Detect it from any of:
  `pnpm-workspace.yaml`, a `workspaces` field in the root `package.json`,
  `[workspace]` in the root `Cargo.toml`, `go.work`, `nx.json`, or
  `turbo.json`. Then record a `Packages:` line in `## Plan` listing the
  workspace packages the change touches, by their package names, plus the
  command that runs each one's suite.

  **List the dependents too, not just the packages whose files change.** If
  `app` depends on `shared` and the change is confined to `shared`, `app` can
  break without a single line of its own changing — and a root lint gate does
  not run `app`'s tests. Walk the dependency graph **transitively** from each
  changed package — if `app` depends on `adapter` and `adapter` on the changed
  `shared`, stopping one level out leaves `app` untested. Identify the planned
  packages from the plan, then compute their transitive dependents (for example
  with `nx show projects --affected --files=<planned-file-paths>`,
  `turbo run test --filter=...<pkg>`, `cargo tree --workspace --all-features --target all -i <package>`, or
  `pnpm --filter '...<package>' list --depth -1`; avoid
  `--filter=...[HEAD]` in PLAN, since no diff exists yet). If you cannot
  determine them, omit `Packages:` and run the whole suite.

  A changed **shared file outside a workspace package, at any path** — a shared tsconfig,
  jest preset, lint config or CI script — is not a workspace package, so it has
  no dependents to walk, yet every package that loads it and all of those
  packages' transitive dependents are affected. List those packages and their
  transitive dependents explicitly, or drop the `Packages:` line entirely and
  let the whole suite run — and say which you did. A `Packages:` line that lists only the edited package is worse than no
  line at all, because it silences the full-suite fallback.

  This is PLAN's job because PLAN is the only phase that reads the repo
  structure. Without that line, TEST and VERIFY have no way to know which
  suites are relevant and fall back to running the whole tree — which on a
  large monorepo is minutes to tens of minutes per phase, paid again on every
  loop-back, to test packages the diff never touched.
- Break the work into file-level tasks, ordered, each small enough to test. Cut by
  outcome rather than layer: one thin path a user can try beats "all the tables".
- Define **acceptance criteria** as checkable statements ("POST /orders with an
  empty cart returns 422", not "handle bad input").
- Define the **test strategy**: which levels (unit/integration/e2e), what to
  mock, how to run the suite, what "fail for the right reason" looks like.
- List risks and open questions. If an open question blocks planning, set
  `Status: BLOCKED` and report it.

**Produce:** `## Plan` section — goal, non-goals, stack/layout (if any), ordered
tasks, acceptance criteria (numbered), test strategy, risks.

**Hand off:** `Status: TEST` — unless your prompt says TEST is waived (spike),
in which case leave `Status` for the orchestrator to set.

---

## 2. TEST — `test-agent`

**Read:** `## Plan`, especially acceptance criteria and test strategy.

**Do:**
- Write tests that encode the acceptance criteria — one or more test per
  numbered criterion, referenced by number in the test name or a comment.
- Add regression/characterization tests as the scenario requires (bug repro;
  behavior-preservation for refactors).
- Wire up the runner if missing (greenfield).
- **Scope the run to `## Plan`'s `Packages:` line** when there is one. Run those
  packages' suites and every suite containing a test written or changed in this
  TEST phase, plus anything the root requires of every package (a shared
  lint or typecheck gate that spans the workspace). Not the whole tree: running
  it is minutes per phase on a real monorepo, repeated on every loop-back, and
  it buries the failure you are looking for in output from packages the diff
  never touched. With no `Packages:` line, run the whole suite — a missing line
  means PLAN found no workspace, not that scoping was skipped.
- Run the selected suites. Existing tests must pass, except requested-bug
  reproductions and feature tests from this build whose implementation is still
  incomplete — record each expected failure separately.
  On the initial TEST pass, new feature and bug-reproduction tests are required
  to **fail** (each for the intended reason: assertion not met / route missing,
  not from a typo, import error, or missing fixture) whenever their acceptance
  criteria describe behavior that is not yet implemented; if an acceptance
  criterion describes behavior that already works, record that already-passing
  criterion separately. On a loop-back, record already-passing tests
  and confirm that newly added or corrected failing tests fail for the intended
  reason; preserve valid implementation rather than changing it to make a passing
  test fail. Fix broken tests until that is true, and record both
  results.
- Do **not** write implementation code. Stubs/interfaces only if the language
  needs them to compile — and keep them un-implemented.

**Produce:** `## Tests` section — list of test files and test names mapped to
acceptance criteria, the exact run command, and the captured failing output
showing the right failure reason.

**Hand off:** `Status: IMPLEMENT`.

---

## 3. IMPLEMENT — `implement-agent`

**Read:** `## Plan`, `## Tests`, and any `## Review` findings if this is a
loop-back iteration.

**Do:**
- Read `../../penny-craft/references/simplify.md` first. For anything with an
  interface, also read `../../penny-design/SKILL.md` and meet its gate.
- Work task by task from the plan. Write the minimal code to satisfy the tests.
- Follow existing conventions; reuse existing helpers before adding new ones.
- Run the phase's tests after each task. Keep going until all are green.
- If a test appears wrong, do not edit it to pass — set `Status: TEST`, explain
  in `## Implement`, and stop.
- Address every blocking review finding when iterating; note how each was
  resolved.

**Produce:** `## Implement` section — files created/changed with a one-line
reason each, the green test output, and notes on any deviation from the plan.

**Hand off:** `Status: REVIEW` — unless your prompt says REVIEW is waived
(spike), in which case leave `Status` for the orchestrator to set. A phase that
names the next status anyway sends the loop to an agent the orchestrator chose
not to run, and the waiver is silently undone.

---

## 4. REVIEW — `review-agent`

**Read:** `## Plan`, `## Tests`, `## Implement`. Inspect the actual diff
(`git diff <Baseline>` using the `Baseline` sha from the state header — no
`...`, which compares commits only and shows nothing because IMPLEMENT does not
commit) — do not review from the summary. New files are untracked and missing
from that diff: list them with `git status --porcelain` and read them. In an
empty repo every file is untracked.

**Do:** Read-only. Follow "Reviewing a diff" in
`../../penny-craft/references/review.md`. Look for:
- Correctness bugs: edge cases, off-by-one, error paths, concurrency, resource
  leaks, incorrect assumptions about inputs.
- Security: injection, authz gaps, unsafe deserialization, secrets in code,
  path traversal — flag only what the diff actually introduces.
- Test quality: do the tests really exercise the criteria? Any tautological or
  skipped tests? Missing negative cases?
- Simplification & reuse: dead code, duplicated logic, needless abstraction.

Rank each finding `BLOCKING` / `SHOULD` / `NICE`. Give file:line and a concrete
failing scenario for every `BLOCKING` item. Do not fix anything.

**Produce:** `## Review` section — findings list with severity, location, and
scenario. State the count of unresolved `BLOCKING` findings.

**Hand off:** `BLOCKING` count > 0 → `Status: IMPLEMENT` (loop-back). Otherwise
`Status: VERIFY`.

---

## 5. VERIFY — `verify-agent`

**Read:** `## Plan` acceptance criteria, `## Tests`, `## Implement`,
`## Review`.

**Do:**
- **Reconcile the package list against the real diff first.** `Packages:` was
  written by PLAN before any code existed, and a blocking review sends the run
  back to IMPLEMENT, not to PLAN — so a review fix that touched a package PLAN
  never listed is invisible to the list. Derive the touched files as follows:
  if `Baseline` is `empty repo`, enumerate tracked and untracked files using
  `git ls-files --cached --others --exclude-standard`; otherwise
  run `git diff --no-renames --name-only <Baseline>` (so committed renames
  include both source and destination paths) **and `git status --porcelain -uall`** — a file
  IMPLEMENT created but never staged (even inside an untracked directory) does not appear in the diff, and a
  brand-new package is exactly where nothing else would catch it. Also inspect
  changed Git submodules by enumerating changed files inside each changed
  submodule and adding their affected packages (or running the whole suite if
  their affected packages cannot be determined). Add their
  transitive dependents, and add packages that consume each changed root or
  shared configuration file, then add their transitive dependents (if consumers
  cannot be determined, run the whole suite), and union that with `Packages:`.
  If the union is larger, say so in `## Verify` and use the union.
  Without this the loop can report PASS having never run the tests for a
  package it changed.
- Run the **full** test suite, not just the phase tests. "Full" means every
  test in scope, where scope is the whole repo — unless `## Plan` recorded a
  `Packages:` line, in which case it is that list reconciled as above, plus
  every suite recorded as run by TEST (including suites outside workspace
  packages), plus whatever the root requires of every package. A monorepo's
  untouched packages are not evidence about this change, and running them costs
  minutes per phase.
- Run lint, typecheck, and the production build, scoped the same way. Keep any
  root-level gate that spans the workspace: those are exactly the checks a
  per-package run would miss, and they are the reason scoping is "those
  packages plus the root" rather than "those packages".
- Smoke-test the running app for the affected path: start it, exercise the new
  behavior (HTTP call, CLI invocation, UI action as available), capture output.
- Walk the numbered acceptance criteria one by one and mark each Met / Not met
  with the evidence line that proves it.
- For refactors: compare observable behavior before/after, not just green CI.

Any red check, or any unmet criterion → fail.

**Produce:** `## Verify` section — each command run with its result, the smoke
evidence, and the acceptance-criteria checklist with proof per item. End with
`RESULT: PASS` or `RESULT: FAIL — <why>`.

**Hand off:** PASS → `Status: REMEMBER`. FAIL on a code bug → `Status:
IMPLEMENT`. FAIL because a requirement was wrong → `Status: PLAN`.

---

## 6. REMEMBER — `remember-agent`

**Read:** the whole state file, focusing on `## Plan` decisions, `## Review`
findings, `## Verify`, and `## Loop log`.

**Do:** Capture only what was **non-obvious** and will matter later:
- Decisions and their rationale (stack choice, a rejected approach and why).
- Gotchas hit during the build (a flaky dependency, an undocumented API quirk,
  an environment requirement).
- New conventions or patterns this work established.

Then route each note by how often it needs to be true, because the three
destinations cost wildly different amounts:

| Note | Goes to | Cap |
|------|---------|-----|
| A rule an agent must obey on **every** turn | `CLAUDE.md` | **5 lines per run, hard** |
| A decision and why it was made | `docs/adr/NNNN-<slug>.md` | one page |
| A fact, gotcha or environment quirk | `.penny/notes.md` | append, no cap |

On a resumed retry of REMEMBER, inspect existing `CLAUDE.md`, `docs/adr/`, and
`.penny/notes.md` entries from the interrupted attempt first and reconcile or
skip them so notes and numbered ADR files are never duplicated.

**The 5-line cap on `CLAUDE.md` is the point of this phase, not a style note.**
`CLAUDE.md` is re-sent on every turn of every future session, so a line added
here is paid for forever, by every task, whether or not it is relevant. Twenty
lines per run across ten runs is 200 permanent lines — about 2.5k tokens on
every turn, which is more than this entire kit costs. That is the exact tax
`penny-miser` exists to cut, and a build loop that quietly creates it is working
against the rest of the system.

So the test for `CLAUDE.md` is not "is this worth remembering?" — almost
everything is. It is **"would an agent get this task wrong without reading this,
on a turn that has nothing to do with it?"** A rule about how to run the test
suite passes. A record of why you chose Postgres does not: that is an ADR, read
once by whoever asks. If more than 5 lines pass that test in one run, the extra
ones are not more important than the budget — pick the 5 that are and put the
rest in an ADR.

`docs/adr/NNNN-<slug>.md` is numbered sequentially from the highest existing
entry, and holds three headings and nothing else: **Context**, **Decision**,
**Consequences**. One page. The rejected option and why belongs under Decision —
it is usually the more valuable half. The full shape, and why each part earns
its place, is `../../penny-design/references/docs.md`. Create `.penny/` if it does
not exist.

Match the repo if it already keeps knowledge somewhere else (a `docs/decisions/`
directory, a memory dir) — the caps still apply to whatever file is re-sent every
turn. Do not restate what the code or git history already shows.

**Produce:** `## Remember` section — a list of the notes written and where each
landed.

**Hand off:** `Status: IMPROVE` — unless your prompt says IMPROVE is waived
(spike), in which case leave `Status` for the orchestrator to set.

---

## 7. IMPROVE — `improve-agent`

**Read:** the whole state file, especially `## Loop log`, `## Review`,
`## Verify`.

**Do:**
- Retro on the loop: where did it thrash? Which phase caught (or missed) the
  most? Was the plan accurate?
- Retro on the code: remaining tech debt, follow-up features, test gaps VERIFY
  tolerated, performance concerns.
- Propose improvements to this skill/agents themselves if a contract gap caused
  a loop-back.
- Apply improvements that are low-risk and in scope now (rename, extract
  duplication, tighten a type, add a missing small test). Anything risky or
  large → backlog only.

**Produce:** `## Improve` section — retro notes, the backlog (ranked, each item
with rough size), and a list of quick wins applied with their diff summary.

**Hand off:** `Status: DONE`.
