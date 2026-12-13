# Hooks

A hook runs outside the model. Anything it filters is never paid for. Reported: a 10,000-line log reduced from tens of thousands of tokens to hundreds.

## Install the filter

Two steps, and the second is the one people forget — a hook on disk that
`settings.json` does not reference does nothing, and nothing warns you.

```bash
HOOK_DIR="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/hooks"
mkdir -p "$HOOK_DIR"
if [ -e "$HOOK_DIR/filter-tool-output.py" ]; then
  echo "Hook already exists at $HOOK_DIR/filter-tool-output.py — ask before replacing it." >&2
else
  cp "$AGENT_KIT/hooks/filter-tool-output.py" "$HOOK_DIR/"
  chmod +x "$HOOK_DIR/filter-tool-output.py"
fi
```

Read the existing `${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json` and append this hook to `hooks.PreToolUse` (using the resolved `$HOOK_DIR` path); preserve all other settings and hooks rather than replacing the file:

```json
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "python3 \"$HOOK_DIR/filter-tool-output.py\"" } ] }
    ]
  }
}
```

Verify: `/hooks` lists it under PreToolUse; `claude --debug` shows `modified tool input keys: [command]` on a rewritten command. Detect the Python interpreter first (`python3` on Linux/macOS; `python` or `py -3` on Windows), then test offline using the same `"$HOOK_DIR"`:

```bash
if command -v python3 >/dev/null 2>&1; then PY=(python3)
elif command -v python >/dev/null 2>&1; then PY=(python)
else PY=(py -3)
fi
"${PY[@]}" "$HOOK_DIR/filter-tool-output.py" --selftest                      # 18 cases + 2 structural guards per rule
echo '{"tool_input":{"command":"npm test"}}' | "${PY[@]}" "$HOOK_DIR/filter-tool-output.py"
```

## What it rewrites

Test runners keep failures with 5 lines of context; builds and type checks keep errors; installs keep the tail; linters keep findings; container and journal logs keep error lines; `git log` gets `--oneline | head -30`; `git diff` and `git show` are capped; unbounded `find` is capped.

Left untouched: anything already piped or redirected, any compound command (`&&`, `||`, `;`), and already-bounded forms such as `git log -1 --format=%H` or `git diff --stat` — appending a pipe there would change what runs.

Built-in test and build rules re-exit with `${PIPESTATUS[0]:-${pipestatus[1]}}` and print a one-line `[tokenmiser] exit=N` marker, so a suppressed failure can never read as a pass. The fallback covers zsh, which has no `PIPESTATUS` and indexes arrays from 1; without it every filtered command reports exit 0 under zsh. User-rule templates receive no status wrapper, so any custom template must preserve the wrapped command's exit status itself.

Output caps use `awk 'NR<=N'`, not `head -N`. `head` closes the pipe once it has N lines, which SIGPIPEs the producer, so a suite that passes after 10,000 lines reports exit 141 and reads as a failure. `awk` reads to EOF and the status survives. The honest cost: the command still runs to completion, so this buys context, not time.

Custom rules go in `${CLAUDE_CONFIG_DIR:-$HOME/.claude}/tokenmiser-filter.json`. Two constraints, both
enforced by the hook rather than left to you:

- **No nested quantifiers** — `(a+)+`, `(a*)*`, `(a|aa)+`, `((a)+)+`. The hook
  runs on every Bash call and Python's `re` has no timeout, so one backtracking
  pattern hangs every tool call in every session with nothing on screen to
  explain it. Measured: `^(a+)+$` against 35 characters does not finish in 10
  seconds. Such a rule is skipped with a line on stderr.

  This check is a **heuristic, not a guarantee**. It walks the parentheses and
  rejects any quantified group that itself contains a quantifier or an
  alternation, which covers the shapes above, but catastrophic backtracking has
  other forms it will not recognise. If your tool calls suddenly hang, your own
  last rule is the first thing to suspect.
- **A pattern that does not compile** is skipped the same way, rather than
  taking the whole hook down. The catch is deliberately broad, because
  `re.compile` does not raise only `re.error`: `a{4294967296}` raises
  `OverflowError`, and an uncaught exception here would break every Bash call
  in the session.

A skipped rule is a visible no-op; a hung hook is an unusable agent. Backslashes
are JSON-escaped: write `"^my-runner\\b"` to get the regex `\b`.

The `python3` above is the Linux and macOS name. On Windows it is `python`, or
`py -3` when neither is on `PATH`. Detect it rather than assuming, and write
the one that answered into the settings entry:

```bash
for i in python3 python "py -3"; do
  $i --version >/dev/null 2>&1 && echo "use: $i" && break
done
```

A settings entry naming an interpreter that does not exist fails silently: the
command is not found, the hook emits nothing, and the tool output enters
context unfiltered with no warning. `/penny-doctor` B12a checks for exactly
this mismatch.

Turn it off for one shell: `TOKENMISER_FILTER_OFF=1`.

## Extend it

Add rules without editing the script — `${CLAUDE_CONFIG_DIR:-$HOME/.claude}/tokenmiser-filter.json`:

```json
{ "rules": [["^my-runner\\b", "({cmd}) 2>&1 | awk 'NR<=120'; exit ${{PIPESTATUS[0]}}"], ["^chatty-lint\\b", "({cmd}) | grep -v '^info'; exit ${{PIPESTATUS[0]}}"]] }
```
`{cmd}` is the original command, `{args}` everything after the first word. User rules run after the built-ins. Or add a `(regex, template)` pair to `RULES` in the script itself. Rules for your repo:
- Custom test runner: keep the failure summary block only, and escape `${{PIPESTATUS[0]}}` in JSON templates so `template.format()` preserves `${PIPESTATUS[0]}` for the shell.
- Chatty linter: `| grep -v '^info'`.
- Data files: `head -5` plus `wc -l` instead of the file.

Keep every rewrite semantically identical to what the agent asked for — filtering output is fine, changing which command runs is not.

## Deterministic checks before inference

The cheapest token is the one no model spends. Run linters, type checks, formatters, and schema validators in a PostToolUse hook or a pre-commit hook. They answer mechanical questions for free and stop the agent from reading files to find what a compiler already knows.

## Other hook levers

- **PostToolUse** on `Edit`: run the formatter and the type checker, feed back only errors.
- **SessionStart**: inject a 10-line project brief instead of a 200-line CLAUDE.md. Fires again on resume and after a compaction with `source` set to `resume` / `compact` — use the `compact` matcher to re-inject the few facts the next turns will need (open files, next step) so the model does not re-derive them.
- **PreCompact**: back up the transcript before the compaction runs.
- **Stop**: append a handoff file so the next session starts small (`references/session.md`).
- **UserPromptSubmit**: conditionally inject only the context this prompt needs. Its output is added on **every** prompt, so keep it minimal and targeted — an unconditional block here is a per-turn tax.

A hook that emits context runs on every matching event, useful turn or not — weigh its standing cost like any always-on block.

Hooks execute shell commands with your permissions. Read any hook before installing it.
