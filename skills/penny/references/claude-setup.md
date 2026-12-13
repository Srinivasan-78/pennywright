# Claude Code setup

Propose every write as a diff and get a yes before applying it. Read each target
file first and merge into it — never overwrite a settings file.

---

## Step 1 — settings.json

Target `~/.claude/settings.json` (machine) or `"$repo_real/.claude/settings.json"`
(repo — before writing, validate `.claude` and the resolved `settings.json`
target against `repo_real` as in Step 2 and reject any symlink/target outside
the repository).

```json
{
  "model": "opus",
  "effortLevel": "xhigh",
  "crossSessionInbound": "hold",
  "env": {
    "CLAUDE_CODE_SUBAGENT_MODEL": "sonnet",
    "CLAUDE_CODE_SUBAGENT_EFFORT": "medium",
    "CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH": "1",
    "CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS": "6",
    "CLAUDE_CODE_GOAL_CHECKIN_MINUTES": "0"
  }
}
```
(Add the `hooks.PreToolUse` entry for `filter-tool-output.py` only in Step 2 after installing the kit hook or obtaining explicit approval to use an existing hook.)

### Line by line

| Key | Why |
|-----|-----|
| `model: opus` | The orchestrator is the one place Opus earns its price. |
| `effortLevel: xhigh` | Orchestrator thinking depth. A *default*, not a floor — `/effort` still moves it, and each agent's own `effort:` still wins for that agent. |
| `crossSessionInbound: hold` | A message from another session arrives as a new turn, which re-sends the whole context. Hold shows a notice instead. |
| `CLAUDE_CODE_SUBAGENT_MODEL: sonnet` | Fleet default. Each agent's own `model:` beats it, so the Haiku agents stay Haiku. |
| `CLAUDE_CODE_SUBAGENT_EFFORT: medium` | Fleet default effort. Needs v2.1.315+; harmless and ignored below that. |
| `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH: 1` | Stops a subagent spawning its own subagents. Nested fan-out is the fastest way to a surprise bill, and nothing in this kit needs depth. |
| `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: 6` | The council runs 5 in parallel plus a referee. 6 is the ceiling this kit needs; the default 20 lets a stray prompt start 20. |
| `CLAUDE_CODE_GOAL_CHECKIN_MINUTES: 0` | Check-ins fire full-context turns while background work runs. |

### Do NOT set

- **`CLAUDE_CODE_EFFORT_LEVEL`** — it overrides every agent's own `effort:`,
  flattening the tiers. Use the `effortLevel` *setting* (above) for the
  orchestrator default instead; it leaves per-agent effort intact.
- **`CLAUDE_CODE_SUBAGENT_MODEL_FORCE`** — same problem for models.
- **`MAX_THINKING_TOKENS`** — on adaptive-reasoning models (Opus 4.7+, Sonnet 5,
  Fable, Haiku 5.5) Claude Code ignores the number, so it reads as a working
  budget cap while doing nothing. Effort is the real control. Only set it on a
  pinned older model, and if it is already in the user's settings from an
  earlier tokenmiser install, say so and offer to remove it.
- **`ENABLE_TOOL_SEARCH=false`** — MCP tools are deferred by default, which is
  the saving. Leave it alone unless a gateway rejects tool search.

### Honest caveats

`model` and `effortLevel` set the *default for new sessions*. They do not
retroactively change a running session, and a user who types `/model sonnet`
has overridden you — correctly. Say this in the report rather than claiming the
orchestrator "is now Opus".

---

## Step 2 — the tool-output filter hook

The biggest single win when tests, builds, or logs are noisy. It rewrites the
*command* before it runs, so the trimmed output is never context, never billed.

**Machine-wide scope only:**

```bash
mkdir -p ~/.claude/hooks
if [ -e ~/.claude/hooks/filter-tool-output.py ]; then
  echo "~/.claude/hooks/filter-tool-output.py already exists — ask for approval before overwriting or changing permissions (leave unchanged if declined)." >&2
else
  tmp_hook=$(mktemp ~/.claude/hooks/filter-tool-output.py.XXXXXX) || exit 1
  if ! cp "$AGENT_KIT/hooks/filter-tool-output.py" "$tmp_hook" || ! chmod +x "$tmp_hook" || ! mv "$tmp_hook" ~/.claude/hooks/filter-tool-output.py; then
    rm -f "$tmp_hook"
    echo "Failed to install ~/.claude/hooks/filter-tool-output.py" >&2
    exit 1
  fi
fi
```

Then wire and test the hook only after installing the kit hook or obtaining
explicit approval to use the existing file. Otherwise, skip it and report it.
Copying the file is not enough on
its own — a hook on disk that `settings.json` does not reference does nothing,
and nothing warns you.

**On repo-only scope, keep the file in the repo instead:**

```bash
repo_root=$(git rev-parse --show-toplevel 2>/dev/null || pwd -P)
repo_real=$(cd "$repo_root" && pwd -P)
claude_dir="$repo_real/.claude"
hooks_dir="$claude_dir/hooks"
if [ -e "$claude_dir" ] || [ -L "$claude_dir" ]; then
  claude_real=$(cd "$claude_dir" 2>/dev/null && pwd -P) || { echo "Invalid .claude directory" >&2; exit 1; }
  case "$claude_real" in "$repo_real"|"$repo_real"/*) ;; *) echo "Refusing symlink outside repo: $claude_real" >&2; exit 1 ;; esac
fi
if [ -e "$hooks_dir" ] || [ -L "$hooks_dir" ]; then
  hooks_real=$(cd "$hooks_dir" 2>/dev/null && pwd -P) || { echo "Invalid .claude/hooks directory" >&2; exit 1; }
  case "$hooks_real" in "$repo_real"|"$repo_real"/*) ;; *) echo "Refusing symlink outside repo: $hooks_real" >&2; exit 1 ;; esac
fi
mkdir -p "$hooks_dir"
if [ -e "$hooks_dir/filter-tool-output.py" ]; then
  echo "Project hook exists. Ask the user before replacing it." >&2
else
  cp "$AGENT_KIT/hooks/filter-tool-output.py" "$hooks_dir/"
fi
```

and point `"$repo_real/.claude/settings.json"` at the resolved project hook path (shell-quoted
with Python `shlex.quote` and then JSON-encoded into the complete `command`
string so repository paths containing `"` remain valid, resolved at setup time
so it still works when Claude runs commands from a subdirectory), leaving
`~/.claude/settings.json` untouched.

Copying into `~/.claude/hooks/` under repo-only scope is not harmless, even
though an unreferenced script does nothing on its own: if that file already
exists, the copy **overwrites the hook every other project is using** and
discards any local edits made to it. Silently changing another project's
behaviour is exactly what the user declined. So if `~/.claude/hooks/` already
has one, never overwrite it without asking, whatever the scope.

Then confirm it actually fires — `/penny-doctor` B12 and B12a run the selftest
and compare the interpreter in the entry against the one that resolves. A hook
wired to a path that does not resolve from where the hook runs fails silently,
and that is the whole failure mode this step exists to avoid.

Verify, in this order — all three, because each catches a different failure.
Detect the interpreter first (`python3`, `python`, or `py -3`) and point at
the hook path you installed (`~/.claude/hooks/filter-tool-output.py` for global,
`.claude/hooks/filter-tool-output.py` for repo-only scope):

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
if [ ${#PY[@]} -eq 0 ]; then echo "python 3 not found" >&2; exit 1; fi
repo_root=$(git rev-parse --show-toplevel 2>/dev/null || pwd -P)
repo_real=$(cd "$repo_root" && pwd -P)
HOOK=~/.claude/hooks/filter-tool-output.py   # or "$repo_real/.claude/hooks/filter-tool-output.py" for repo-only
"${PY[@]}" "$HOOK" --selftest || exit 1
echo '{"tool_input":{"command":"npm test"}}' | "${PY[@]}" "$HOOK"
```

Inspect the JSON printed by the sample command: it must contain
`hookSpecificOutput.updatedInput.command`. If it returns `{}` instead, report
that the filter is disabled (for example `TOKENMISER_FILTER_OFF` is set). And
`/hooks` in session must list it under `PreToolUse`.

**Use the same selected Python 3 interpreter in the settings entry.** Put `"${PY[*]}"`
(i.e. `python3`, `python`, or `py -3` from the check above) into the `command`
string:

```bash
echo "use: ${PY[*]}"
```

`python3` is absent on a standard Windows install. Getting this wrong fails
silently and expensively: Claude Code runs the command, the interpreter is not
found, the hook outputs nothing, and the Bash result enters context unfiltered.
Nothing reports it, so the user believes the filter is working. `/penny-doctor`
check B12a compares the settings entry against the interpreter that actually
resolves, for exactly this reason.

**Read the hook before installing it.** It executes shell commands with the
user's permissions. That is not a formality — say it to the user.

### What it leaves alone

Anything already piped or redirected, any compound command (`&&`, `||`, `;`),
and already-bounded forms like `git diff --stat`. Filtered test and build
commands re-exit with `${PIPESTATUS[0]:-${pipestatus[1]}}` and print a
`[tokenmiser] exit=N` marker, so a suppressed failure can never read as a pass.
The fallback is for zsh, which has no `PIPESTATUS` and indexes arrays from 1.

Turn it off for one shell with `TOKENMISER_FILTER_OFF=1`.

### Extending it

Built-in rules automatically add the status-preserving wrapper above; custom
user-rule templates in `${CLAUDE_CONFIG_DIR:-$HOME/.claude}/tokenmiser-filter.json` do not, so a custom
template must save and return the producer's exit status itself (no script edit
needed):

```json
{ "rules": [["^my-runner\\b", "{cmd} 2>&1 | tail -40; s=${{PIPESTATUS[0]:-${{pipestatus[1]}}}}; exit $s"]] }
```

Rule: a rewrite may filter *output*. It may never change *which command runs*.

---

## Step 3 — CLAUDE.md diet

```bash
wc -l CLAUDE.md ~/.claude/CLAUDE.md 2>/dev/null
```

Over ~200 lines, move workflow-specific sections into skills — a skill costs
~100 tokens of description until invoked, where a CLAUDE.md section costs its
full length on every session of every project.

The test: **if it is not needed in 80% of sessions, it is not CLAUDE.md
material.** Keep build/test commands, repo layout, hard constraints.

Do not simply delete. A right-sized AGENTS.md/CLAUDE.md measurably *saves*
tokens by sparing the agent exploratory navigation — the win is moving the rest
into skills, not having none. `/penny-miser audit` produces the ranked cut list and
`/penny-miser compress` does the rewrite.

---

## Step 4 — MCP prune

```bash
"${PY[@]}" -c "import json,os;d=json.load(open(os.path.expanduser('~/.claude.json')));print('\n'.join((d.get('mcpServers') or {}).keys()))"
```

Per server: used in the last month? No → disable via `/mcp`. Rarely → disable
and re-enable on demand. Prefer a CLI (`gh`, `aws`, `gcloud`, `psql`) where one
exists — Bash is already in context, so a CLI costs zero per-session listing.

Check the result with `/context` before and after. If the tools row does not
drop, the server is not actually disabled.

---

## Step 5 — permission allowlist

Each approval prompt costs a turn. Add the read-only commands this kit runs to
`permissions.allow` in `.claude/settings.json`:

```json
{
  "permissions": {
    "allow": [
      "Bash(git status)", "Bash(git diff --stat)"
    ]
  }
}
```

Propose exact commands the user actually runs — ask, or use what this session has
shown. Never add a write or network command on the user's behalf.

**No `:*` wildcards on commands that can launch or write something else.** They
look read-only and are not: `rg --pre <program>` runs a program per file, and
`git diff --output=<file>` writes one. A wildcard approves those unseen.

---

## Step 6 — response style

Append to `CLAUDE.md` so every agent in the repo inherits it. One line, ~25
tokens, pays for itself in one answer:

```markdown
## Response style
Terse. No filler, hedging, or restated diffs. Keep code, commands, and errors verbatim. Full prose for warnings, irreversible actions, and anything written to files or tickets.
```

---

## Step 7 — re-measure

A day of real work later (machine-wide scope; under repo-only scope, skip
`baseline` unless the user explicitly consents to a machine-wide snapshot in
`~/.claude/tokenmiser/`):

```bash
node "$AGENT_KIT/scripts/miser-bench.mjs" baseline list
# If 'post' already exists, ask before replacing it or choose an unused AFTER_LABEL:
AFTER_LABEL="post"
node "$AGENT_KIT/scripts/miser-bench.mjs" baseline save "$AFTER_LABEL"
node "$AGENT_KIT/scripts/miser-bench.mjs" baseline diff pre "$AFTER_LABEL"   # replace pre if you chose a different label during setup
```

Compare **per-turn** numbers, never totals — a bigger task legitimately costs
more. If per-turn did not move, say so plainly and work through `/penny-miser audit`
rather than claiming a win.
