# Bench

Nothing in this toolkit is real until it shows up here.

## Commands

Under repo-only scope, use `report --project .` on Claude and select session
IDs from that report. Ask before any cross-project log scan (including
`report --codex`, which reads `$CODEX_HOME/sessions` across all projects) or
baseline save. Set `BEFORE_LABEL` and `AFTER_LABEL` to the two unused labels
before running the baseline commands below.

```bash
B="$AGENT_KIT/scripts/miser-bench.mjs"
node "$B" report --since 7d --top 10     # heaviest sessions, totals, ratios
node "$B" report --project . --since 24h # this repo only
node "$B" session latest                 # one session: tools, models, per-turn
node "$B" compare <sessA> <sessB>        # two runs of the same task
node "$B" baseline list                  # check what snapshots exist; pick two unused labels
node "$B" baseline save "$BEFORE_LABEL"  # snapshot before the measured work
node "$B" baseline save "$AFTER_LABEL"   # snapshot after a week of real work
node "$B" baseline diff "$BEFORE_LABEL" "$AFTER_LABEL"  # only what was added between them
node "$B" report --main-only             # exclude subagent (sidechain) turns
node "$B" baseline list                  # what snapshots exist
node "$B" report --json                  # machine-readable
node "$B" report --codex                 # Codex rollout logs instead of Claude's
node "$B" report --by-agent              # subagent spend split per agent
```
Resolve `AGENT_KIT` using `../SKILL.md` before running these examples. In
repo-only Codex, resolve it and set `B` in the same shell call as each command,
or invoke the script by its resolved absolute path.

Usage records are deduplicated by request id — Claude Code writes several log lines per assistant response, and counting them all inflates a session by 2-3x. `session <id>` prints how many were skipped.

Known limit: each session log is read whole into memory. That is fine for the sizes Claude Code produces in practice, but a single log in the hundreds of megabytes will exhaust Node's string limit rather than degrade gracefully. `--project` and `--since` do not rescue you if the oversized log is itself recent and in scope — it is still read whole, the read fails, and that session is dropped (or, if a subagent log read fails while the main log succeeds, the session is displayed with incomplete totals). Any failed main or subagent log read can make a displayed total incomplete: check `miser-bench` warnings and log sizes on disk before trusting the totals; for a closed session, back up the log, move the original outside the directories scanned for the report, and restore it afterward; do not truncate the original.

`--codex` reads `$CODEX_HOME/sessions` (default `~/.codex`). Codex records a running total per turn rather than a per-turn delta, so the session figure is the last record, not a sum — and its `input_tokens` already includes the cached share. There is no per-agent split on that side.

`baseline diff A B` subtracts per session, including the per-model split that prices the `$` column, so a session open at both snapshots is counted once. Its totals are cumulative, so summing B raw would count A's work twice and report the newer setup as a regression whatever it did.
In session: `/usage` (attribution to skills, subagents, plugins, MCP; behavior flags), `/context` (live breakdown), `/insights` (habits report), `/cost` (prompt-cache hit ratio, misses, re-cached tokens, warm/cold, and the likely cause of the last miss — Claude Code 2.1.251+ / 2.1.260+).

For a live per-turn readout without leaving the session, a statusline script can read `current_usage` (cache read vs creation this turn) and `prompt_cache` (session hit ratio).

## The four numbers

| Number | Meaning | Target |
|--------|---------|--------|
| eff input/turn | context size per request; input + cache read + cache write | drive down; dominates everything |
| cache read share | fraction of input served from cache | > 90%; low means misses (`references/session.md`) |
| output/turn | verbosity | lower after `references/speak.md` |
| thinking share of output | reasoning spend | < ~35% on routine work (`references/model.md`) |

Totals across sessions are not a scorecard — a big task legitimately costs more. Compare **per-turn** numbers, or the same task run twice.

## A/B protocol

1. Pick a task you can repeat honestly: a fixed prompt against a fixed commit (`git stash` or a scratch worktree between runs).
2. Run A in a fresh session (`/clear` first), config unchanged:
   - **Claude:** record the session ID for run A (if using `node "$B" session latest`, verify that session ran the fixed prompt).
   - **Codex:** (note: `report --codex` reads `$CODEX_HOME/sessions` across all projects — confirm consent if operating under repo-only scope) record the Codex thread UUID for run A, select the single row from `node "$B" report --codex --json` whose `id` ends with that UUID (if there is no unique match, do not calculate the delta), and compute its tokens per counted request as `(input + cacheRead + cacheWrite + output) / turns`.
3. Apply exactly one change (the hook, the CLAUDE.md diet, terse mode, a model switch).
4. Run B in a fresh session with the identical prompt, and record its session ID (verifying it ran the fixed prompt if using `session latest`).
5. Compare A and B:
   - **Claude:** `node "$B" compare <A> <B>`.
   - **Codex:** record the Codex thread UUID for run B, select the single row from `node "$B" report --codex --json` whose `id` ends with that UUID (if there is no unique match, do not calculate the delta), compute its tokens per counted request with the same formula, and when A is nonzero compute `100 × (B − A) / A` (`session`, `compare`, and `baseline` are Claude-only — skip them on Codex).
6. Record the result in `.penny/bench.md`: date, change, per-turn delta, and whether the task still succeeded. On the first run the file does not exist — copy `"$AGENT_KIT/skills/penny-miser/templates/BENCH_RESULTS.md"` to `.penny/bench.md`, creating `.penny/` if needed — a bare `templates/…` resolves against the user's project, not the installed kit — then append a row to it on every run after that. Never rewrite earlier rows: the value of the ledger is that it shows the change you tried twice and the one you reverted.

Rules: one variable per run, fresh session each time (history skews everything), and record failures — a change that saves 30% of tokens and gets the answer wrong is a loss. Cache state differs between runs, so read `eff input` and `output` separately rather than only the total.

## Guard quality, not just tokens

Token metrics do not show a quality regression. Keep a small fixed set of prompts with known-good answers, replay them after each config change, and diff the output. A cheaper setup that quietly degrades answers is caught here, not in `compare`.

## Reporting

```
change: PreToolUse test-output filter
A 1f2c3d4a  total 1.55M  eff in 1.51M  out 42.0k  turns 28  (58.6k/turn)
B 9ab8c7d6  total 0.98M  eff in 0.95M  out 39.1k  turns 26  (37.7k/turn)
per-turn -35.7%; task result identical (both fixed the failing test)
```
