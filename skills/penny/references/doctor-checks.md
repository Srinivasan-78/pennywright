# Doctor checks

Read-only. Run every applicable check, print one line each, then name the single
highest-value fix. Never apply a fix here — offer `/penny-setup`.

Line format, so the output is scannable:

```
ok    orchestrator      opus / xhigh
warn  subagent effort   CLAUDE_CODE_SUBAGENT_EFFORT unset (needs v2.1.315+)
fail  filter hook       on disk but settings.json does not reference it
```

Skip checks for a runtime that is not installed; say `skip  codex  not installed`
rather than omitting the row silently.

---

## A. The silent killers

These make the kit look installed while doing nothing. Check them first.

| # | Check | Fail condition | Why it matters |
|---|-------|----------------|----------------|
| A1 | `CLAUDE_CODE_EFFORT_LEVEL` | set to anything other than `auto`/`unset` | Overrides every agent's own `effort:`. Four tiers collapse into one and every Haiku agent bills at the forced level. |
| A2 | `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` | `=1` | Same, for models. Every agent's `model:` is ignored. |
| A3 | Filter hook wiring | hook file is missing, or no effective `PreToolUse` command entry references the existing hook **and matches `Bash`**, **or** an entry references a path that does not exist | Either way the filter is inert (or unfiltered for Bash) and nothing tells you. |
| A4 | `$AGENT_KIT` / `$MISER` | the resolved root **does not exist**, or exists but has no `scripts/` directory. Being set is not enough: `/plugin update` replaces the versioned cache path, so a still-set variable can point at a directory that is gone | Every script path in every skill breaks, and section D then measures nothing while appearing to run. |
| A5 | Half-pinned agents | a **Sonnet** agent file with `model:` and no `effort:` (Claude), or any Codex file where exactly one of `model` and `model_reasoning_effort` is set | The unset half resolves from a lower-priority source — usually the parent's expensive value (or inherits the parent model). |
| A6 | Duplicate skills | the same skill `name` in both `~/.claude/skills` and `.claude/skills`, or in both `~/.agents/skills` and `.agents/skills` (check Claude and Codex paths separately) | Both are advertised every session within that runtime; you pay twice for one skill. |
| A7 | Two installs at once | an enabled Pennywright plugin install (from `installed_plugins.json` and `enabledPlugins`, not a cache marker alone) **and** a manual copy at `~/.claude/skills/penny` or `.claude/skills/penny` | Every skill, agent and command is advertised twice — about 2,434 wasted tokens a session — and the two can be different versions, so you cannot tell which instructions an agent followed. |
| A8 | Version drift | any detected manual copy whose own version marker (`~/.claude/.pennywright-version` for home, `.claude/.pennywright-version` for project) does not match this package's `.claude-plugin/plugin.json` `version`. Report a copy's version as unknown (warn, not fail) when it has no trustworthy version marker | The install is advertising instructions from an older release while the docs you are reading describe this one. |

```bash
env | grep -E '^(CLAUDE_CODE_EFFORT_LEVEL|CLAUDE_CODE_SUBAGENT_MODEL_FORCE|CLAUDE_CODE_SUBAGENT_MODEL|CLAUDE_CODE_SUBAGENT_EFFORT|AGENT_KIT|MISER)=' || echo "(none set)"
```

A5 exempts the Haiku agents. Their missing `effort:` is deliberate, not a
half-pin: `model-policy.md` §1.1 explains that the `haiku` alias has pointed at
models which reject the effort parameter, so the field is omitted to keep the
spawn working. Flagging the 4 Hands-tier agents would be 4 false fails out of
14, which teaches the user to ignore section A — the one section they must not.

A7 and A8 together:

```bash
# Check effective Pennywright plugin installs from installed_plugins.json and
# enabledPlugins (matching scripts/context-report.sh) rather than treating an
# unrelated plugin's .claude-plugin marker as a duplicate.
bash "$AGENT_KIT/scripts/context-report.sh" --json | node -e "
  const d = JSON.parse(require('fs').readFileSync(0, 'utf8'));
  console.log('pluginSource:', d.pluginSource, 'incomplete:', d.incomplete);
"
node -e "
  const fs = require('fs'), path = require('path'), os = require('os');
  const home = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const reg = JSON.parse(fs.readFileSync(path.join(home, 'plugins', 'installed_plugins.json'), 'utf8'));
  for (const [k, v] of Object.entries(reg.plugins || {})) {
    if (k.startsWith('pennywright@')) console.log('registered pennywright:', k, JSON.stringify(v));
  }
" 2>/dev/null || true
for copy in ~/.claude/skills/penny .claude/skills/penny; do
  [ -d "$copy" ] || continue
  marker="$(dirname "$(dirname "$copy")")/.pennywright-version"
  echo "manual copy: $copy (version: $(cat "$marker" 2>/dev/null || echo 'unknown'))"
done
# Read version from the detected package manifest when available; a copy
# containing only scripts, hooks and references has no .claude-plugin/plugin.json.
# Pass the path as an argument, never interpolate it into the source: a Windows
# AGENT_KIT is C:\Users\... and those backslashes become invalid escapes inside
# a JS string literal, so the check dies with a SyntaxError on the platform it
# is most needed on.
if [ -f "$AGENT_KIT/.claude-plugin/plugin.json" ]; then
  node -e "console.log(require(require('path').resolve(process.argv[1],'.claude-plugin','plugin.json')).version)" "$AGENT_KIT"
else
  echo "version cannot be confirmed (no .claude-plugin/plugin.json in AGENT_KIT)"
fi
```

A plugin install needs no version marker: the `version` in its own
`.claude-plugin/plugin.json` is authoritative, and its path usually carries it
too. A
manual copy has none, which is why the install step writes
`~/.claude/.pennywright-version`. A missing marker is a warn, not a fail —
older copies predate it — but say that the version cannot be confirmed rather
than reporting it as current.

If A7 fires, name which one to remove: keep the plugin install, since
`/plugin update` maintains it, and the manual copy will otherwise drift
silently. Never delete either without the user saying so.

A1 and A2 may be set in a shell profile rather than settings.json — check both,
and name the file you found it in. A setting the doctor cannot locate is a
setting the user cannot fix.

---

## B. Claude Code configuration

| # | Check | Expected |
|---|-------|----------|
| B1 | `model` in settings.json | `opus` |
| B2 | `effortLevel` in settings.json | `xhigh` |
| B3 | `CLAUDE_CODE_SUBAGENT_MODEL` | `sonnet` |
| B4 | `CLAUDE_CODE_SUBAGENT_EFFORT` | `medium` (warn, not fail, below v2.1.315) |
| B5 | `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` | `1` |
| B6 | `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` | `6` |
| B7 | `crossSessionInbound` | `hold` |
| B8 | `CLAUDE_CODE_GOAL_CHECKIN_MINUTES` | `0` |
| B9 | `MAX_THINKING_TOKENS` | **absent.** If present, warn: it is ignored on adaptive-reasoning models, so it reads as a cap while doing nothing. Offer removal. |
| B10 | Agents present | 14 in `agents/`, each with `model:` and a `tools:` allowlist |
| B11 | Skills present | 5 (`penny`, `penny-build`, `penny-design`, `penny-craft`, `penny-miser`) |
| B12 | Hook selftest | the detected interpreter (see below) runs the hook script resolved from the effective `PreToolUse` entry (`--selftest`) with `CLAUDE_CONFIG_DIR` unset/isolated so custom rules do not conflict with built-in expectations, and exits 0 (report custom-rule conflicts separately) |
| B12a | Interpreter match | the interpreter in the `PreToolUse` command in settings.json is the one that actually works. Fail if settings says `python3` and only `python` or `py -3` resolves: the hook then silently never runs |
| B13 | Project `CLAUDE.md` size | under 200 lines and ~2.5k tokens. Warn above either: it is re-sent on every turn of every session, so it is the one file whose size multiplies by your whole workload. Offer `/penny-miser compress`, and check whether a build loop has been appending to it — REMEMBER is capped at 5 lines a run for this reason |

B1 and B2 are *defaults for new sessions*. Report them as configured defaults,
not as the current session's state — a user who typed `/model sonnet` has
overridden them on purpose.

B12 and B12a: **detect the interpreter, never assume `python3`.** Do this
*before* running anything else in this section, and use the result in every
command you run and every command you print — the selftest above is written
`python3` for readability, and on a machine where only `python` resolves it
fails for the wrong reason. Try them in this order and report which answered:

```bash
PY=()
for c in python3 python; do
  if "$c" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 7) else 1)' >/dev/null 2>&1; then
    PY=("$c"); break
  fi
done
if [ ${#PY[@]} -eq 0 ] && py -3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 7) else 1)' >/dev/null 2>&1; then
  PY=(py -3)
fi
if [ ${#PY[@]} -eq 0 ]; then echo "python >= 3.7 not found" >&2; exit 1; fi
echo "interpreter: ${PY[*]}"
```

`python3` does not exist on a standard Windows install; `python` does, and
`py -3` is the launcher that works when neither is on `PATH`. Report the one
that answered, and use it in every command you print afterwards — a fix
instruction that names a missing interpreter cannot be followed.

B12a is the check that matters more than B12. A `PreToolUse` entry naming
`python3` on a machine where only `python` resolves fails silently: Claude Code
runs the command, the command is not found, the hook produces nothing, and the
tool call proceeds unfiltered. Nothing in the UI says so, so the user believes
the filter is installed and pays full price for every Bash result. Fix text:
rewrite the `command` in settings.json to the interpreter that answered.

B13 measures, it does not guess: `wc -l CLAUDE.md` and `wc -c CLAUDE.md`, then
divide the bytes by 4. Report both numbers, because 150 dense lines can cost
more than 250 sparse ones. Check `~/.claude/CLAUDE.md` as well as the project's;
both are re-sent, and the user-level one is the easier to forget.

---

## C. Codex configuration

| # | Check | Expected |
|---|-------|----------|
| C1 | `~/.codex/config.toml` exists | yes |
| C2 | `model` + `model_reasoning_effort` | both set, effort `xhigh` |
| C3 | `[agents] enabled` | not `false` |
| C4 | `[agents] max_concurrent_threads_per_session` | `6` (accept legacy `max_threads`) |
| C5 | `[agents] default_subagent_model` + `default_subagent_reasoning_effort` | both set |
| C6 | `~/.codex/agents/*.toml` | 14 files, each with `name`, `description`, `developer_instructions`, `model`, `model_reasoning_effort` |
| C7 | `AGENTS.md` | present, and under `project_doc_max_bytes` |
| C8 | `~/.agents/skills/` | 3 shared pillars: `penny-design`, `penny-craft`, `penny-miser`. Warn on leftover `miser-*` directories: those are the retired single-purpose skills, and each still costs a listing every session |

**C1, C6 and C8 have project-scoped equivalents.** A repo-scoped install puts
them in `.codex/config.toml`, `.codex/agents/` and `.agents/skills/`, so
checking only the home paths reports a perfectly good install as missing. Check
project trust in `~/.codex/config.toml` (`[projects."<path>"] trust_level`)
first, then report the effective configuration (including applicable home
settings). If project files exist on an untrusted project, report them as
inactive (ignored by Codex).

C7 is worth measuring, not eyeballing: `wc -c ~/.codex/AGENTS.md AGENTS.md 2>/dev/null`
(whichever apply) against the configured `project_doc_max_bytes`. Over the limit
it is silently truncated mid-file, and whatever was at the bottom never loads.

---

## D. Measured health

Configuration is intent. These are outcomes.

```bash
# Under repo-only scope, restrict Claude report to --project . and ask before
# reading cross-project Claude logs (`session latest`) or Codex logs (`--codex`):
node "$AGENT_KIT/scripts/miser-bench.mjs" report --since 7d          # or --codex on Codex installs
node "$AGENT_KIT/scripts/miser-bench.mjs" session latest              # Claude only; skip on Codex-only installs (per-session measurement unavailable)
bash "$AGENT_KIT/scripts/context-report.sh"                          # Claude only; on Codex-only installs skip and report always-on: unavailable
```

| Number | Target | If it is off |
|--------|--------|--------------|
| cache read share | > 90%; under ~80% is a problem | Something mutates the prompt prefix mid-session — an edited CLAUDE.md, a toggled MCP server, a mid-session model switch. Model routing is irrelevant until this is fixed. `/penny-miser session`. |
| eff input / turn | trending down after setup | The dominant term. `/penny-miser audit` ranks the sinks. |
| thinking share of output | < ~35% on routine work | Effort too high for what you mostly do. `/penny-miser model`. |
| always-on tokens | < ~3k (excluding MCP schemas) | The kit itself is ~2.4k of that (estimated: 703 for 5 skill descriptions, 1,566 for 14 agents, 165 for 11 commands), so a target under that is unreachable while it is installed. `context-report.sh` excludes MCP schemas from this total, so check their cost separately with `/context`. Above ~3k the excess is yours: CLAUDE.md, skills you never fire. `/penny-miser audit`. |

No session logs yet → skip session-log metrics and say there is nothing to
measure there, while still running the applicable context report
(`context-report.sh`). Do not report zeros as if they were healthy.

Totals across sessions are not a scorecard. A big task legitimately costs more.
Compare per-turn figures, or the same task run twice.

In session, these see live state the scripts cannot: `/context` (breakdown),
`/usage` (attribution to skills, subagents, plugins, MCP), `/cost` (cache hit
ratio, miss count, and the likely cause of the last miss).

---

## E. Report

```
kit doctor
  runtime     claude 2.1.263, codex not installed

A silent killers
  ok    CLAUDE_CODE_EFFORT_LEVEL     unset
  ok    SUBAGENT_MODEL_FORCE         unset
  fail  filter hook                  ~/.claude/hooks/filter-tool-output.py missing, settings.json references it
  ok    $AGENT_KIT                   ~/.claude/pennywright
  ok    agent pinning                14/14 fully pinned
  warn  duplicate skills             penny-miser in both ~/.claude/skills and ~/.agents/skills

B claude config
  ok    orchestrator                 opus / xhigh (default for new sessions)
  warn  MAX_THINKING_TOKENS          =8000 — ignored on adaptive models; offer removal
  ...

D measured (7d)
  warn  cache read share             71%  (target >90%)
  ok    eff input/turn               38,400
  ok    always-on                    2,840 tokens  (kit ~2,300 of it)

highest-value fix: reinstall the filter hook — settings.json points at a file
that is not there, so every Bash result has been entering context unfiltered.
  /penny-setup   (step 2 only)
```

One fix at the end, not a list. If several are equally bad, pick the one in
section A — those are the ones that make everything else meaningless.
