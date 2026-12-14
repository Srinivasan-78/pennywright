---
name: penny-build
description: >-
  Build or extend software through a 7-phase loop (plan, test, implement, review,
  verify, remember, improve), each phase a bounded subagent. Also covers browser
  testing and automation with Playwright. Use to build an app, add a feature, fix
  a bug or refactor rigorously: "build an app", "add this feature properly", "TDD
  this", "use the loop", "set up playwright", "browser test", "e2e tests". NOT
  FOR design-only work, reviews without implementation, or token-cost analysis;
  use penny-design, penny-craft, or penny-miser respectively.
---

# Build App — the 7-phase agentic loop

You are the **orchestrator**. You do not write feature code, tests, or reviews
yourself. You run the loop, enforce the gates between phases, and keep your own
context small by delegating every verbose activity to a subagent.

Your context is the scarce resource in this loop. Every phase agent has its own
window and burns it freely; you read three-line reports and one section of a
state file. If you find yourself reading diffs, test output, or whole source
files, the loop has broken down — re-delegate instead.

The orchestrator runs on Opus at `xhigh` effort; every phase agent runs on
Sonnet or Haiku with a pinned effort and a turn cap. The tiers and the reasons
are in `../penny/references/model-policy.md` — read that before overriding a
model anywhere.

Phases, in order:

| # | Phase | Subagent | Gate to pass |
|---|-------|----------|--------------|
| 1 | PLAN | `plan-agent` | Plan has file-level tasks + acceptance criteria + test strategy |
| 2 | TEST | `test-agent` | Tests cover the acceptance criteria. Tests for absent or incorrect behavior fail for the stated reason. Already-working criteria and characterization tests pass and are recorded separately |
| 3 | IMPLEMENT | `implement-agent` | All phase tests pass locally |
| 4 | REVIEW | `review-agent` | Zero unresolved blocking findings |
| 5 | VERIFY | `verify-agent` | Full suite + lint + typecheck + build + smoke all green; acceptance criteria met |
| 6 | REMEMBER | `remember-agent` | Durable notes written to project memory |
| 7 | IMPROVE | `improve-agent` | Retro + backlog written; safe quick wins applied |

## How to run it

### Step 0 — set up the run

**If `./BUILD_STATE.md` already exists, or the user said `resume`, read its
header first. When a replacement request arrives while `Active` names a phase,
confirm whether the user wants to resume before rerunning `Active` or applying
a gate; once confirmed to resume (or if no replacement request arrived and
`Active` names a phase), re-run that phase and complete its handoff before
evaluating terminal status branches (`DONE`, `BLOCKED`). Then branch on
`Status`:**

- **`Status: BLOCKED` and the user has answered what blocked it** → the run is
  not over, it is waiting. Acquire `BUILD_STATE.lock` using the lock procedure
  at lines 105–124, re-read the header inside the lock, and confirm that
  `Status: BLOCKED`, `Active: none`, and that the pending `Gate` and last
  `## Loop log` entry identify the blocked phase and attempt. If they match,
  publish the transition together
  as one recoverable update: append the user's answer (naming the blocked phase
  and attempt) to `## Request` and instruct the retried phase to read that answer
  before starting, set `Status` to the phase that blocked, set `Active` to that
  phase (`<PHASE> (<new-attempt-id>; launcher <pid>@<host>)`), and clear any `Gate: pending` from the
  blocked attempt (e.g. `Gate: applied`), then release the lock and spawn. If
  they do not match, release the lock without changing state and report the
  current owner. Starting fresh here would discard a completed PLAN over one
  missing decision.
- **`Status: DONE` or `BLOCKED`, and the user has given a genuinely new
  request** → first normalize any legacy header and perform its required
  revalidation (lines 84–93); then, if `Status` is `DONE` and `Gate` still starts
  with `pending`, apply that pending final-phase gate before archiving.
  Otherwise that run is over and has no phase left to spawn: acquire
  `BUILD_STATE.lock` and re-read `BUILD_STATE.md`. Archive only if it still
  identifies the same terminal run selected for replacement and `Active` is
  `none`; select an unused archive filename, move the file, and initialize the
  **fresh run** from "For a fresh run" below (with a new `Baseline`) while
  holding that lock (otherwise, release the lock and restart classification).
  Resuming would record the new request against the old run's baseline and
  spawn nothing. Pick an unused filename rather than a fixed one — two runs on
  the same day would otherwise overwrite the first archive:

  ```bash
  n=1; while [ -e "BUILD_STATE.$(date +%F).$n.md" ]; do n=$((n+1)); done
  mv BUILD_STATE.md "BUILD_STATE.$(date +%F).$n.md"
  ```

  Say in one line which file you archived it to, or delete it instead if the
  user prefers.
- **`Status: DONE` and the user said `resume` with no new request** → apply any
  pending final-phase gate (`Gate: pending ...`) before reporting completion or
  archiving the run. If that gate is already applied, say the run already
  finished and stop. Do not invent work.
- **Any live phase** → check the user's intent **before** running Step 0's
  `Active` rerun or gate transition. Resume only when the user wants to
  continue the existing request; if the user supplies a replacement request, ask
  whether to archive the active run and start fresh. Do not spawn a phase or
  apply a gate until that choice is clear.
- **Legacy `BUILD_STATE.md` (missing `Active`, `Gate`, or `PlanReentries` in
  the header)** → normalize the legacy header inside Step 2's existing
  `BUILD_STATE.lock` acquisition (do not acquire `BUILD_STATE.lock` separately
  here), preserving the existing ownership checks. Re-read the header inside
  the lock, preserve the existing `Baseline` (never re-record it), and
  initialize only fields still absent: preserve any existing `Active` and `Gate`
  values (defaulting `Active: none`, and `Gate: applied` only when `Status` is
  not `BLOCKED`; if `Status` is `BLOCKED` and `Gate` is missing, recover the
  blocked phase from `## Loop log` or release the lock, stop, and ask the user,
  then retry that phase with the answer), and
  if `PlanReentries` is missing, read `## Loop log` once, reconstruct the
  number of completed loop-backs to `PLAN`, and persist the normalized header
  (or stop and ask the user after releasing the lock if it cannot be recovered)
  before selecting a phase or applying header-only resume rules. Revalidate from
  a known phase: for non-spike runs, if `Status` is `REMEMBER`, `IMPROVE`, or
  `DONE`, re-run `VERIFY` first so no unverified handoff is trusted; for legacy
  spikes, preserve waived phases and resume from the next permitted phase.

1. **Read only the header**, the first ~10 lines: `Status`, `Active`, `Gate`,
   `Iteration`, `PlanReentries`, `Baseline`. Nothing else. The state file grows every iteration
   — three iterations of a real feature is thousands of lines of logs and diffs,
   which is deliberate, because that evidence is in the file precisely so it is
   not in your context. Reading it whole to find out where you are costs more
   than the next phase will.
2. **Check `Active` before trusting `Status`.** Before spawning a phase, acquire
   ownership atomically using a lock directory (`mkdir BUILD_STATE.lock`, which
   is atomic on POSIX and Windows) and record lock ownership in
   `BUILD_STATE.lock/owner` (`pid`, `host`, ISO timestamp): inside the lock,
   re-read the header, resolve any pending gates (this is the single place on
   resume that resolves pending gates while `BUILD_STATE.lock` is held — Step 3
   below must not acquire `BUILD_STATE.lock` again), enforce both stop limits
   (`Iteration > MaxIterations` and `PlanReentries >= MaxPlanReentries`, defaulting
   each cap to `3` when absent), select the phase from that refreshed header, and
   confirm `Active` still equals the expected value
   (`none`, or the dead phase being reclaimed after confirming neither its
   launcher nor its worker is live), generate a unique `<attempt-id>`, write
   `Active: <PHASE> (<attempt-id>; launcher <pid>@<host>)` (persisting the
   launcher identity before releasing the lock), and then release
   `rm -f BUILD_STATE.lock/owner && rmdir BUILD_STATE.lock`. If `mkdir` fails
   because `BUILD_STATE.lock` exists, read `BUILD_STATE.lock/owner` — only
   after confirming that the recorded owner process is dead (and never while
   a live owner exists) remove the abandoned lock and retry; if `Active` changed
   If the lock exists without readable owner metadata, stop and ask the user
   to confirm that no invocation is active; after that confirmation, remove the
   abandoned lock and retry (do not infer that missing metadata means the lock
   is unused). Otherwise, if `Active` changed before the write, report the
   current `Active` owner and stop without spawning a worker. Pass `<attempt-id>`
   in the phase brief. The phase verifies `Active` still
   matches its `<attempt-id>` before committing `Active: none` and
   `Gate: pending <PHASE> iter<N> (<attempt-id>)` together in one header update alongside its
   `## Loop log` line (late completions from a superseded `<attempt-id>` are
   rejected). If `Active` names a phase (not `none`), treat a live launcher
   awaiting worker startup as an active owner; reclaim an attempt only after
   confirming that neither its launcher nor its worker is live (otherwise stop
   without spawning), and **re-run it from scratch** under a new `<attempt-id>` even if it already wrote the next `Status`. Do not continue
   it: a half-written section looks like a finished one to the next phase, and
   IMPLEMENT resuming its own partial work is how a loop silently skips the
   tests it never ran.
3. **Check `Gate` before spawning** (resolved in Step 2 under the already-held
   `BUILD_STATE.lock` — do not acquire `BUILD_STATE.lock` again here). If `Status` is `BLOCKED` and no answer
   has been received, preserve `Status`, `Active`, and `Gate`, report the
   blocker, and stop. Once an answer is received, rerun the blocked phase under
   the answered-BLOCKED branch before applying its gate. Otherwise, when Step 2
   resolves a `Gate` starting with `pending` on resume (under the already-held
   `BUILD_STATE.lock`), apply its gate from "Loop-back rules" below only if `Gate` still matches the
   expected `pending <PHASE> iter<N> (<attempt-id>)` — committing `Status`, any
   `Iteration` update, and `Gate: applied <PHASE> iter<N> -> <NEXT_STATUS>`
   together in one header update before releasing the lock and spawning the next
   phase (if the re-read `Gate` no longer matches, release the lock and do not
   apply it). Because the gate result, destination,
   and `Iteration` update are tied to `<PHASE> iter<N>` in one transition, an
   interrupted run applies any `Iteration` increment or reset at most once. If
   `Gate` is already `applied` for this attempt, do not change `Iteration` again:
   doing it twice would number one loop-back twice and make the `## Loop log`
   disagree with the `### Iteration N` headings the phases wrote.

   If the gate was already applied and the next phase is **waived** for a spike,
   there is nothing to re-run: advance `Status` past it to the next phase the
   brief does include, rather than stalling on a phase that will never run.
4. **Continue from `Status`.** Before spawning any phase, enforce both stop limits
   (`Iteration > MaxIterations` and `PlanReentries >= MaxPlanReentries`, defaulting
   each cap to `3` when absent), even when `Gate` is already `applied`. If a limit
   is reached, release `BUILD_STATE.lock` (removing `BUILD_STATE.lock/owner`)
   before asking the user; if the user approves continuing, reacquire
   `BUILD_STATE.lock`, re-read the header, re-check ownership, and record the new
   `MaxIterations` / `MaxPlanReentries` limit in the header (leaving `Gate` and
   counters unchanged) and note it in `## Loop log`, then remove
   `BUILD_STATE.lock/owner` and release `BUILD_STATE.lock` before launching that
   phase's agent through the normal ownership procedure. Say in one line what you resumed,
   whether you re-ran an interrupted phase, and whether re-applying the gate
   changed the target, so the user can stop you if the state is stale.

Then skip to Step 1. Do not re-fill the header, do not re-record `Baseline` —
REVIEW and VERIFY diff against the original, and a fresh `git rev-parse HEAD`
would silently exclude everything the run has already built.

For a fresh run:

1. Confirm the working repo (the app being built), not this skill's repo. Note
   its absolute path and this skill's own base directory (given to you when the
   skill loads) — you pass both to every subagent.
2. Acquire `BUILD_STATE.lock` (using the owner-checked lock procedure above)
   before classifying or initializing `./BUILD_STATE.md`. Inside the lock,
   re-read `./BUILD_STATE.md`: if it already exists, release the lock or
   preserve its header and follow the resume procedure above; only if it is
   still absent, copy `templates/BUILD_STATE.md` from this skill into the
   working repo at `./BUILD_STATE.md`. This file is the **only** channel between
   phases — each subagent reads it for input and writes its section for output.
   It keeps orchestrator context lean.
3. Still inside `BUILD_STATE.lock` for the newly created `./BUILD_STATE.md`,
   fill the header and the `## Request` section (with the user's ask verbatim
   plus one line on why you chose that scenario) before releasing the lock and
   running PLAN:
   - `Status: PLAN`, `Active: none`, `Gate: applied`, `Iteration: 1`, and
     `PlanReentries: 0`.
   - `Scenario:` the token you detect — `greenfield` | `feature` | `bugfix` |
     `refactor` | `spike` (see Scenarios below).
   - `Baseline:` the working repo's current `git rev-parse HEAD` (or `empty repo`
     if it has no commits). REVIEW and VERIFY diff against this — if it is not
     recorded now, they have no baseline.
   - `Started:` today's date.
4. Check your own tier. If this session is not on Opus at `xhigh`, say so in one
   line and mention `/model opus` and `/effort xhigh` — then continue either
   way. The loop works at a lower tier; it just gates less well, and the user
   should know which they are getting rather than infer it from the output. Do
   not stop to wait for an answer.
5. Decide whether `BUILD_STATE.md` is committed or gitignored (see "Committing
   it" in `references/state-schema.md`) and say which in one line.

### Step 1..7 — run each phase

For each phase, first acquire ownership by setting `Active: <PHASE> (<attempt-id>; launcher <pid>@<host>)`
in `BUILD_STATE.md` under `BUILD_STATE.lock` before launching the subagent (so a
live launcher awaiting worker startup is treated as an active owner and an
interrupted phase is never indistinguishable from work that never started; after
a confirmed startup failure with no worker running, the owning launcher must
acquire `BUILD_STATE.lock`, re-read the header, clear `Active` only if its
phase, attempt ID, and launcher identity still match while leaving `Status`,
`Gate`, and counters unchanged, release the lock, and claim a new attempt ID on
retry — keeping the live-launcher guard when startup is pending or its result
is unknown), then
spawn its subagent with the Agent tool. The prompt you give the subagent is
always the same shape:

```
Working repo:  <abs path of the working repo>
State file:    <abs path>/BUILD_STATE.md
Contract file: <abs path of this skill's base dir>/references/phase-contracts.md
Phase: <PHASE NAME>  (your contract is section <N> of the Contract file)
Attempt ID: <attempt-id>
Read BUILD_STATE.md, do your phase, write only your section, and before
completing verify that `Active` still matches your phase and Attempt ID
(otherwise do not publish completion). In one completion update commit your
proposed Status, `Active: none`, `Gate: pending <PHASE> iter<N> (<attempt-id>)`,
and your `## Loop log` line (including for spike runs), then report back only:
PASS or BLOCKED + a 3-line summary. Keep all verbose output inside BUILD_STATE.md.
```

Pass the **absolute** Contract file path — a subagent's working directory is the
target repo, so a relative `references/…` path will not resolve.

Wait for the subagent to finish. Then:

- Read **only** the relevant section of `BUILD_STATE.md` (not the whole file if
  it has grown large).
- Acquire `BUILD_STATE.lock`, re-read the header, and apply the gate only if
  `Gate` still matches this phase, iteration, and attempt ID (`pending <PHASE>
  iter<N> (<attempt-id>)`): commit `Status`, any `Iteration` / `PlanReentries`
  update, and `Gate: applied <PHASE> iter<N> -> <NEXT_STATUS>` together in one
  header update before releasing the lock. Otherwise, release the lock without
  changing them.
  - If the phase sets `Status: BLOCKED`, preserve its pending gate and resolve or
    report the blocker without applying the gate.
  - Otherwise, apply the phase gate (including when REVIEW or VERIFY reports
    `BLOCKED`).

**Who owns what.** The orchestrator owns `Iteration`, `PlanReentries`, and
`Gate: applied ...`, and is the final authority on `Status`. A subagent commits
`Active: none`, `Gate: pending <PHASE> iter<N> (<attempt-id>)`, and its proposed `Status` per
its contract; if that disagrees with the gate you just applied, your decision
wins — correct the header before spawning the next phase. On every loop-back you
increment `Iteration` (a loop-back to PLAN resets it to `1` and increments
`PlanReentries`) and append the reason to `## Loop log`.

Do not skip a phase. If a phase is genuinely not applicable (e.g. REMEMBER for a
throwaway spike), record why in its section and move on — do not silently omit.

## Loop-back rules

| Situation | Action |
|-----------|--------|
| REVIEW returns blocking findings | Back to IMPLEMENT with the findings. `Iteration += 1`. |
| VERIFY fails on a test/impl bug | Back to IMPLEMENT. `Iteration += 1`. |
| VERIFY fails because a requirement was wrong/missing | Back to PLAN. Reset iteration, note the cause. |
| IMPLEMENT cannot make a test pass because the test is wrong | Back to TEST with the reason, then IMPLEMENT. |
| Iteration exceeds `MaxIterations` (default 3) without reaching VERIFY green | Stop. Summarize the blocker for the user and ask how to proceed. |
| PLAN re-entered `MaxPlanReentries` times (default 3; requirements still wrong) | Stop. The request is underspecified — tell the user what is ambiguous and ask. Do not loop again. |

Every loop-back is appended to `## Loop log` in the state file with a one-line
reason, so IMPROVE can see where the loop thrashed.

## Scenarios — the loop adapts, it does not change shape

- **Greenfield app** (`greenfield`): PLAN also picks the stack, scaffolds the
  project layout, and defines the first vertical slice. TEST bootstraps the test
  runner.
- **New feature in an existing app** (`feature`): PLAN maps the change onto
  existing modules and conventions first (read before proposing). TEST extends
  existing suites.
- **Bug fix** (`bugfix`): TEST writes a regression test that reproduces the bug
  and fails. IMPLEMENT makes it pass without breaking neighbors. REVIEW checks
  the fix is root-cause, not a patch over the symptom.
- **Refactor / tech debt** (`refactor`): TEST asserts current behavior is
  preserved (characterization tests) before IMPLEMENT changes structure. VERIFY
  diffs behavior, not just green checks.
- **Spike / throwaway** (`spike`): run PLAN → IMPLEMENT → REMEMBER only. TEST,
  REVIEW, VERIFY and IMPROVE are waived — record that in each waived section and
  in `## Loop log`. The agents normally chain `Status` themselves, so here you
  set it directly: after PLAN → `Status: IMPLEMENT`; after IMPLEMENT →
  `Status: REMEMBER`; after REMEMBER → `Status: DONE`. Tell every subagent you
  spawn which phases are waived so it does not hand off to one.

## Token discipline — what keeps the loop cheap

The seven-phase shape is not ceremony; it is how verbose work stays out of the
one context that has to last the whole run. These rules are what make that true.

**Read sections, never the file.** After a phase, read only the section that
phase wrote plus the header. `BUILD_STATE.md` is append-mostly and grows every
iteration; by iteration 3 reading it whole costs more than the phase did.

**Do not verify a subagent's work by redoing it.** A phase agent that reports
`PASS` ran the commands. Re-running the suite yourself to be sure doubles the
cost of the phase and tells you what its section already says. Apply the gate to
the report and the section; escalate only when they contradict each other.

**Never paste evidence into chat.** Long diffs, full test output, and command
logs belong in the state file. If the user asks for them, point at the file.

**Scout before you plan.** When you need one fact about the repo — where
something lives, whether a pattern exists, which files touch a module — spawn
`scout-agent` rather than reading candidate files yourself. It answers in a
throwaway context and returns the answer, not the files.

**Collapse the state file when it grows.** Past ~1500 lines, replace older
`### Iteration N` blocks with their one-line summary. Keep the newest iteration
of each section in full, plus the whole `## Loop log`. Say in the log that you
collapsed it.

**Re-read the header before you write it.** A phase agent sets `Status` per its
contract while you own `Iteration` and the final say on `Status`. Both of you
write the same header. Re-read it immediately before your write so you are
editing what is actually on disk, not what you remember putting there.

**Keep your own briefs short.** Phase agents load their own contract from the
contract file — do not restate it in the prompt. The brief shape in Step 1 is
already complete; adding context to it pays for the same tokens once per phase.

## Using the other pillars

The loop says when work happens. Two sibling skills say how to do it well, and the
phase contracts point agents at the exact file, so do not paste it into a brief:

- `penny-craft` for code: simplification in IMPLEMENT, the review method in REVIEW.
- `penny-design` when the change has an interface. Say so in the brief you give
  PLAN and IMPLEMENT: an agent told nothing builds the average page.

## Composing with the council

PLAN sometimes hits a question that is a genuine decision rather than a plan:
two defensible stacks, two schema shapes, build vs. buy. A plan agent asked to
settle that will pick one and sound confident about it.

When PLAN reports `BLOCKED` on an open decision:

1. Convene `/penny-council` on that decision, as a choice between named options.
2. Route the settled decision through Step 0's locked `Status: BLOCKED` retry
   transition: acquire `BUILD_STATE.lock`, verify the blocked `PLAN` attempt and
   pending gate, append the council's `## Decision` to `## Request` as a
   settled constraint, clear the pending gate, claim a new `Attempt ID` in
   `Active`, release the lock, and spawn `PLAN` with the decision made.

Do not convene a council for a question of fact — that is what `scout-agent` is
for — and do not convene one to feel better about a decision already made. The
cost is roughly eleven agent runs.

## Output to the user

After IMPROVE, give the user a short report: what shipped, test/verify evidence,
what was remembered, and the top 3 backlog items. Link `BUILD_STATE.md` for the
full trail. Do not paste the whole state file into the chat.

## Files in this skill

- `references/phase-contracts.md` — the exact contract for each phase (what to
  read, do, produce, and hand off). Subagents follow this.
- `references/state-schema.md` — the shape of `BUILD_STATE.md`.
- `references/playwright.md` — browser tests: setup, patterns, debugging. Read it
  alone, without the loop, when that is all the user asked for. `examples/` holds
  seven **pattern** specs: they type-check and show the shape, but they point at
  `example.com`, so none of them passes until you change the URLs and selectors.
  Calling them "working" sends an agent to run them and report a false failure.
- `references/release.md` — cutting a release: the semver rule, a changelog
  built from commits since the last tag, verifying the built artifact rather
  than the source, and the rollback note. Publishing always waits for the
  user's explicit go-ahead.
- `templates/BUILD_STATE.md` — copy this into the working repo per run.
