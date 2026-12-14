# BUILD_STATE.md schema

One file per build run, living at the root of the working repo. It is the only
data channel between phases. Keep sections append-mostly; never delete another
phase's section.

## Header

```
# Build State

Status: PLAN | TEST | IMPLEMENT | REVIEW | VERIFY | REMEMBER | IMPROVE | DONE | BLOCKED
Active: PLAN | TEST | IMPLEMENT | REVIEW | VERIFY | REMEMBER | IMPROVE | none
Gate: pending <PHASE> iter<N> (<attempt-id>) | applied <PHASE> iter<N> -> <NEXT_STATUS>
Iteration: <int>
MaxIterations: <int>   # optional; defaults to 3 when absent
PlanReentries: <int>   # starts at 0; incremented when a gate loops back to PLAN
MaxPlanReentries: <int> # optional; defaults to 3 when absent
Scenario: greenfield | feature | bugfix | refactor | spike
Baseline: <git sha or "empty repo" — recorded at Step 0 so REVIEW/VERIFY can diff>
Started: <ISO date>
```

## Sections (in order)

- `## Request` — user's ask verbatim + orchestrator's scenario call.
- `## Plan` — see contract 1.
- `## Tests` — see contract 2.
- `## Implement` — see contract 3. Appended per iteration with an `### Iteration N` subheading.
- `## Review` — see contract 4. Appended per iteration.
- `## Verify` — see contract 5. Appended per iteration.
- `## Remember` — see contract 6.
- `## Improve` — see contract 7.
- `## Loop log` — one line per phase transition and loop-back, written by the
  phase as its final act. The orchestrator appends the phase's measured cost to
  that line, so the file ends up holding what each phase actually spent:

  ```
  2026-09-07 PLAN→TEST iter1  [12.4k tok, 1 run]
  2026-09-07 IMPLEMENT→REVIEW iter2  [148.0k tok, 1 run]
  2026-09-07 REVIEW→IMPLEMENT iter2: 2 blocking (null deref, missing authz)  [31.2k tok, 1 run]
  ```

  When a known session ID for this project run is bound (or via
  `node "$AGENT_KIT/scripts/miser-bench.mjs" report --project . --since 24h --json`),
  read that session's `--by-agent` numbers using
  `node "$AGENT_KIT/scripts/miser-bench.mjs" session <id> --by-agent` after the
  phase returns, and record a phase total only when all usage is attributable
  to that attempt and the session reports no read errors (when that session has
  a single attempt for that phase and no unnamed rows belong to it); otherwise
  omit the bracket, even if there is a single attempt and no unnamed rows, rather
  than treating a partial agent row as the total. Do not run `session latest`
  unbound across projects: it scans other projects' logs and can print an
  unrelated session's breakdown into the transcript; if the session ID cannot be
  bound to this run (or on repeated attempts), omit the bracket rather than
  guessing. Over a few runs this is what tells you which phase actually
  dominates, instead of which one feels slow.

## Resuming

The header exists so a run can be picked up without reading the body. To
resume:

1. Read the **header only** — `Status`, `Active`, `Gate`, `Iteration`,
   `PlanReentries`, `Baseline`. The body is append-mostly and grows every iteration, so by
   iteration 3 reading it whole costs more than the phase you are about to run.
   The verbose evidence is in this file exactly so it stays out of the
   orchestrator's context; reading it to find your place defeats the design.
2. Check `Active` (only after confirming the user wants to resume the existing
   request rather than replace it). Acquire
   `BUILD_STATE.lock` (`mkdir BUILD_STATE.lock`, recording `BUILD_STATE.lock/owner`
   and never removing a live owner's lock); inside the lock, re-read the full
   header, normalize any legacy header before selecting a phase (initialize
   only fields still absent, preserving any existing `Active` and `Gate` values
   and defaulting `Active: none` (and `Gate: applied` only when `Status` is not
   `BLOCKED`; if `Status` is `BLOCKED` and `Gate` is missing, recover the
   blocked phase from `## Loop log` or release the lock, stop, and ask the
   user, then retry that phase with the answer); if
   `PlanReentries` is missing, read `## Loop log` once to reconstruct the number
   of completed loop-backs to `PLAN` and persist the normalized header — if the
   count cannot be recovered, release the lock, stop, and ask the user;
   revalidate `REMEMBER`/`IMPROVE`/`DONE` via `VERIFY` for non-spike runs; for
   legacy spikes, preserve waived phases and resume from the next permitted
   phase), resolve any pending gates (this is the single place on resume that
   resolves pending gates while `BUILD_STATE.lock` is held — Step 3 below must
   not acquire `BUILD_STATE.lock` again), enforce both caps (`Iteration > MaxIterations`
   and `PlanReentries >= MaxPlanReentries`, defaulting each cap to `3` when absent),
   and select the phase from that refreshed header before writing
   `Active: <PHASE> (<attempt-id>; launcher <pid>@<host>)` (persisting the
   launcher identity with `Active` before releasing the lock) and releasing
   `rm -f BUILD_STATE.lock/owner && rmdir BUILD_STATE.lock` (if the lock is
   held or `Active` is not `none` with a live launcher or worker, release/abort
   without spawning a worker). Pass `<attempt-id>` to the worker. A
   phase verifies `Active` still matches its phase and `<attempt-id>` before committing
   `Status`, `Active: none`, and `Gate: pending <PHASE> iter<N> (<attempt-id>)`
   together in one header update alongside its `## Loop log` line (including
   spike runs); reject completions from a superseded attempt. If `Active` names a phase (not
   `none`), treat a live launcher awaiting worker startup as an active owner;
   reclaim an attempt only after confirming that neither its launcher nor its
   worker is live (otherwise stop without spawning), and **re-run it from
   scratch** under a new `<attempt-id>` before applying the next gate —
   even if it already wrote the next `Status` before stopping. After a confirmed
   startup failure with no worker running, the owning launcher must acquire
   `BUILD_STATE.lock`, re-read the header, and clear `Active` only if its phase,
   attempt ID, and launcher identity still match (leaving `Status`, `Gate`, and
   counters unchanged), then release the lock; a later retry must claim a new
   attempt ID (keep the live-launcher guard when startup is pending or its
   result is unknown). A half-written
   section is indistinguishable from a finished one to the next phase, which is
   how a loop ends up trusting tests that were never run.
3. Check `Gate` (already resolved under `BUILD_STATE.lock` in Step 2; do not
   acquire `BUILD_STATE.lock` again here). When the orchestrator applies the gate, it commits `Status`,
   any `Iteration` or `PlanReentries` update, and
   `Gate: applied <PHASE> iter<N> -> <NEXT_STATUS>` together in one header
   update. A pending gate from a blocked attempt is never applied while
   `Status` is `BLOCKED`: if `Status` is `BLOCKED` and no answer has been
   received, keep `Status: BLOCKED` and `Gate: pending`, then stop; apply the
   gate only after the blocked phase reruns with the user's answer. Otherwise,
   when Step 2 resolves a `Gate` starting with `pending` on resume (under the
   already-held `BUILD_STATE.lock`), re-read the previous
   phase's section, apply its gate and any pending `Iteration`/`PlanReentries`
   update once (enforcing `PlanReentries >= MaxPlanReentries` without reading
   `## Loop log`), and commit the `Gate: applied ...` transition before
   releasing the lock and spawning the next phase (if the re-read `Gate` no
   longer matches, release the lock without applying it). If
   `Gate` already records `applied` for that phase attempt, do not change
   `Iteration` or `PlanReentries` again.
4. Before spawning any phase, enforce both stop limits (`Iteration > MaxIterations`
   and `PlanReentries >= MaxPlanReentries`, defaulting each cap to `3` when absent), even when `Gate` is already `applied`.
   If a limit is reached, release `BUILD_STATE.lock` (removing `BUILD_STATE.lock/owner`)
   before asking the user whether to abort or continue. If the user approves
   continuing, reacquire `BUILD_STATE.lock`, re-read the header, re-check
   ownership, and record the approved new limit (`MaxIterations: <int>` or
   `MaxPlanReentries: <int>`) in the header and note it in `## Loop log` without
   modifying `Gate` or resetting `Iteration`/`PlanReentries`, then continue from
   `Status`. Later resumes enforce the updated limit without re-stopping at the
   previous cap or re-applying the previous gate.
5. `Baseline` is never re-recorded on resume. REVIEW and VERIFY diff against
   it, so replacing it with the current HEAD hides every change the run has
   already made.

## Rules

- A subagent edits only its own section, the `## Loop log`, and the header
  completion fields (`Status`, `Active: none`, and
  `Gate: pending <PHASE> iter<N> (<attempt-id>)`).
  The orchestrator owns `Iteration`, `PlanReentries`, and `Gate: applied ...`,
  and is the final authority on `Status` if a subagent's hand-off disagrees
  with the gate.
- Verbose evidence (full logs, long diffs) goes here, not into chat or the
  subagent's report.
- If the file passes ~1500 lines, older `### Iteration` blocks may be collapsed
  to their summary line by the orchestrator.

## Committing it

Default to **committing it** alongside the work. It is the audit trail for the
run: what was decided and why, what REVIEW caught, what VERIFY proved, and where
the loop thrashed. That is the one record a diff cannot reconstruct afterwards.

Two cases where you would not:

- The repo is shared and the team has not agreed to it. Ask rather than adding a
  1500-line file to someone else's history.
- A `spike`, where the run was throwaway by definition.

If it is not committed, add `BUILD_STATE.md` to `.gitignore` so it does not
appear as an untracked file in every later diff and get committed by accident.
Either way, decide once at Step 0 and say which you chose — a file that is
sometimes committed and sometimes not is worse than either.
