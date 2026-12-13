# Codex setup

The Codex lane mirrors the Claude lane: one expensive parent session, a fleet of
cheap bounded subagents, verbose work kept off the parent thread.

Codex has native subagents, so the shape transfers almost exactly. What differs
is where things live and what a subagent file is allowed to override.

Propose every write as a diff first. Merge into existing files; never overwrite
a `config.toml`.

**Settle the scope before Step 1, not at Step 4.** Every step below writes
somewhere, and the home locations are read by every project on the machine, so
a scope chosen late has already been violated by the time you ask. Use the
right-hand column of the table below throughout for a repo-only install, and
say in the report which column you used.

Repo-only is not fully achievable here, and saying so is part of the job:
`~/.agents/skills/` is Codex's own shared location. The project-local
`.agents/skills/` works, but a user who expected Codex's documented behaviour
should be told which they got.

---

## Where things go

| What | Machine-wide | Repo-scoped |
|------|--------------|-------------|
| Config | `~/.codex/config.toml` | `.codex/config.toml` |
| Agent definitions | `~/.codex/agents/*.toml` | `.codex/agents/*.toml` |
| Instructions | `~/.codex/AGENTS.md` | `./AGENTS.md` |
| Skills | `~/.agents/skills/<name>/SKILL.md` | `.agents/skills/<name>/SKILL.md` |

Two things to know before writing a repo-scoped config:

- Codex loads `.codex/config.toml` **only for a trusted project**.
- A repo-scoped config **cannot** set `model_provider`, `model_providers`,
  `profile`, `profiles`, `notify`, or telemetry keys — Codex ignores them there.
  Those belong in user-level config.

Skills are the one piece that is genuinely shared: `~/.agents/skills/` is read
by Codex natively. The `penny-design`, `penny-craft` and `penny-miser` pillars are
plain guidance, so they work there as they are. `penny` and `penny-build` drive
Claude subagents; on Codex `AGENTS.md` does that job instead.

---

## Step 1 — config.toml

Start from `codex/config.toml.sample` in this package. The essentials:

```toml
model = "gpt-6.2-sol"
model_reasoning_effort = "xhigh"

# Keep reasoning out of the transcript the parent carries.
hide_agent_reasoning = true

# Cap how much of AGENTS.md is pulled into turn one (set above the merged AGENTS.md byte size so resume and council rules are not truncated).
project_doc_max_bytes = 32768

[agents]
enabled = true
max_concurrent_threads_per_session = 6
default_subagent_model = "gpt-6.2-sol"
default_subagent_reasoning_effort = "medium"
```

| Key | Why |
|-----|-----|
| `model` + `model_reasoning_effort` | The parent session: the orchestrator tier. `xhigh` is for the thinking that frames every brief. |
| `hide_agent_reasoning` | Suppresses reasoning events in the TUI and `codex exec`. Display only — reasoning still happens and is still billed. It buys a readable transcript, not tokens. Say that honestly; do not sell it as a saving. |
| `project_doc_max_bytes` | A hard ceiling on AGENTS.md bytes read into the first turn. The real fix is a short AGENTS.md; this is the backstop. |
| `max_concurrent_threads_per_session` | 6 — the council's 5 members plus a referee. Existing configs may use the legacy alias `max_threads`. |
| `default_subagent_*` | The fleet default. An agent file's own values beat these. |

Verify the model names against your plan before writing them. `/penny-doctor`
reads back what is configured rather than assuming these strings are available
to you.

### Compaction, if long sessions are the problem

```toml
model_auto_compact_token_limit_scope = "body_after_prefix"
model_post_turn_compact_threshold_percent = 80
```

`body_after_prefix` counts only growth past the carried compaction prefix rather
than the full active context, so compaction fires on what actually grew. The
turn-end threshold compacts after a final response once context reaches 80% of
the usable window. Both are optional — offer them when the user reports long
sessions, not by default.

---

## Step 2 — agent files

Copy the definitions:

```bash
# machine-wide (or swap ~/.codex/agents for .codex/agents on repo-only scope)
dst_dir=~/.codex/agents   # or .codex/agents
if [ "$dst_dir" = ".codex/agents" ]; then
  repo_root=$(git rev-parse --show-toplevel 2>/dev/null || pwd -P)
  repo_real=$(cd "$repo_root" && pwd -P)
  dst_dir="$repo_real/.codex/agents"
  parent_dir=$(dirname "$dst_dir")
  if [ -e "$parent_dir" ] || [ -L "$parent_dir" ]; then
    parent_real=$(cd "$parent_dir" 2>/dev/null && pwd -P) || { echo "Invalid parent: $parent_dir" >&2; exit 1; }
    case "$parent_real" in "$repo_real"|"$repo_real"/*) ;; *) echo "Refusing to write outside repo: $parent_real" >&2; exit 1 ;; esac
  fi
  if [ -e "$dst_dir" ] || [ -L "$dst_dir" ]; then
    dst_real=$(cd "$dst_dir" 2>/dev/null && pwd -P) || { echo "Invalid destination: $dst_dir" >&2; exit 1; }
    case "$dst_real" in "$repo_real"|"$repo_real"/*) ;; *) echo "Refusing symlink outside repo: $dst_real" >&2; exit 1 ;; esac
  fi
fi
mkdir -p "$dst_dir"
for src in "$AGENT_KIT"/codex/agents/*.toml; do
  dst="$dst_dir/$(basename "$src")"
  if [ -e "$dst" ]; then
    diff -u "$dst" "$src" || echo "Existing $dst differs — ask before replacing it." >&2
  else
    cp "$src" "$dst" || exit 1
  fi
done
```

Each file is one agent. Required: `name`, `description`,
`developer_instructions`. This kit also sets `model` and
`model_reasoning_effort` on every one — see below for why both.

### The half-pin trap

Codex resolves each setting independently, first match winning: explicit spawn
value → the agent file → the `[agents]` default → the parent's value.

So an agent file that sets **only** `model` keeps whatever effort was resolved
one step down. A Luna agent silently inherits the parent's `xhigh`, and the cheap
tier is not cheap. **Set both, or neither.** Every file in `codex/agents/` sets
both; `/penny-doctor` flags any that does not.

### What an agent file cannot do

`sandbox_mode`, `approval_policy`, `model_provider`, and `mcp_servers` are
always the parent session's. Consequences worth stating plainly:

- A "read-only" agent is read-only because its `developer_instructions` say so.
  There is no separate read-only sandbox. Treat the instruction as advisory and
  never rely on it as a security boundary.
- MCP servers must be configured on the parent session for an agent to use them.
- Set the permission mode on the parent turn *before* asking for delegation —
  subagents inherit it, including `--yolo`.

Capabilities an agent file *can* drop, and this kit uses: `features.shell_tool`,
`features.apps`, `features.plugins`, `features.memories`,
`features.request_permissions_tool`, plus `skills.config` to disable individual
skills and `skills.include_instructions = false` to omit the skills block.

For a read-heavy agent, dropping `features.apps` and `features.plugins` and
setting `skills.include_instructions = false` removes standing context it will
never use.

---

## Step 3 — AGENTS.md

Codex will not run the loop or the council unless the instructions tell it to.
Copy `codex/AGENTS.md.sample` to the repo root (or `~/.codex/AGENTS.md` for
machine-wide) and merge it into any existing file.

Keep it short. It is read on turn one of every session, so it is the Codex
equivalent of CLAUDE.md and the same 80% rule applies: if it is not needed in
most sessions, it belongs in a skill. `project_doc_max_bytes` truncates the rest
anyway — a long AGENTS.md does not fail loudly, it gets silently cut.

---

## Step 4 — shared skills

**Repo-only scope stays repo-local on this side too.** `~/.agents/skills/` and
`~/.codex/agents/` are global by design: Codex reads them for every project, so
installing there changes behaviour everywhere. When `/penny-setup` already
selected repo-only scope (or `--project` was passed), install into
`.agents/skills/` and `.codex/agents/` in this repo without asking again. Only if
the user has not yet chosen a scope, offer the two options:

- **Project-scoped (`.agents/skills/` and `.codex/agents/`):** only this
  project sees them, and nothing in their home directory changes.
- **Global (`~/.agents/skills/` and `~/.codex/agents/`):** faster and shared
  across projects.

The commands below use the global paths; swap in `.agents/skills/` and
`.codex/agents/` for project-scoped installs.

```bash
# machine-wide (or swap ~/.agents/skills for .agents/skills on repo-only scope)
skills_dir=~/.agents/skills   # or .agents/skills
if [ "$skills_dir" = ".agents/skills" ]; then
  repo_root=$(git rev-parse --show-toplevel 2>/dev/null || pwd -P)
  repo_real=$(cd "$repo_root" && pwd -P)
  skills_dir="$repo_real/.agents/skills"
  parent_dir=$(dirname "$skills_dir")
  if [ -e "$parent_dir" ] || [ -L "$parent_dir" ]; then
    parent_real=$(cd "$parent_dir" 2>/dev/null && pwd -P) || { echo "Invalid parent: $parent_dir" >&2; exit 1; }
    case "$parent_real" in "$repo_real"|"$repo_real"/*) ;; *) echo "Refusing to write outside repo: $parent_real" >&2; exit 1 ;; esac
  fi
  if [ -e "$skills_dir" ] || [ -L "$skills_dir" ]; then
    dst_real=$(cd "$skills_dir" 2>/dev/null && pwd -P) || { echo "Invalid destination: $skills_dir" >&2; exit 1; }
    case "$dst_real" in "$repo_real"|"$repo_real"/*) ;; *) echo "Refusing symlink outside repo: $dst_real" >&2; exit 1 ;; esac
  fi
fi
mkdir -p "$skills_dir"
for s in penny-design penny-craft penny-miser; do
  src="$AGENT_KIT/skills/$s"
  dst="$skills_dir/$s"
  if [ -L "$dst" ] && [ "$(cd "$dst" 2>/dev/null && pwd -P)" = "$(cd "$src" 2>/dev/null && pwd -P)" ]; then
    continue
  elif [ -e "$dst" ] || [ -L "$dst" ]; then
    echo "$dst already exists and differs from $src. Ask before replacing it." >&2
  else
    tmp_dst=$(mktemp -d "$(dirname "$dst")/.skill.XXXXXX") || exit 1
    if cp -r "$src" "$tmp_dst/skill"; then
      mv "$tmp_dst/skill" "$dst" && rmdir "$tmp_dst" || { rm -rf "$tmp_dst"; exit 1; }
    else
      rm -rf "$tmp_dst"; exit 1
    fi
  fi
done
```

**`penny-miser` does not work from that copy alone.** Its references call
`$AGENT_KIT/scripts/miser-bench.mjs` and `$AGENT_KIT/scripts/context-report.sh`,
which the copy above does not include — so the skill loads and every command in
it fails. Either keep `AGENT_KIT` exported and pointing at a durable checkout,
or copy the scripts too and point the variable at their new home:

```bash
# If the destination already exists with local edits or extra files, ask before
# overwriting it. Stage, back up the existing directory, swap, and restore on failure:

# machine-wide
mkdir -p ~/.agents
if mkdir ~/.agents/.pennywright.lock 2>/dev/null; then
  trap 'rmdir ~/.agents/.pennywright.lock 2>/dev/null || true' EXIT
  if [ ! -e ~/.agents/pennywright ] && [ ! -L ~/.agents/pennywright ]; then
    latest_bak=$(ls -dt ~/.agents/pennywright.bak.* 2>/dev/null | head -n 1)
    if [ -n "$latest_bak" ] && [ ! -L "$latest_bak" ] && [ -d "$latest_bak" ]; then
      mv "$latest_bak" ~/.agents/pennywright || { rmdir ~/.agents/.pennywright.lock 2>/dev/null; echo "Failed to recover $latest_bak" >&2; exit 1; }
    fi
  fi
  rmdir ~/.agents/.pennywright.lock 2>/dev/null || true
else
  echo "Another setup is running; restart classification." >&2; exit 1
fi
mkdir -p ~/.agents/pennywright
src=$(cd "$AGENT_KIT" && pwd -P); dst=$(cd ~/.agents/pennywright && pwd -P)
if [ "$src" != "$dst" ]; then
  case "$src" in "$dst"/*) echo "Refusing source inside destination: $src" >&2; exit 1 ;; esac
  stage=$(mktemp -d ~/.agents/.pennywright.XXXXXX) &&
  cp -r "$AGENT_KIT"/{scripts,hooks,reference,skills,codex} "$stage/" &&
  [ -f "$stage/scripts/context-report.sh" ] && {
    backup="$dst.bak.$$"
    mv "$dst" "$backup" &&
    if mv "$stage" "$dst"; then rm -rf "$backup"; else mv "$backup" "$dst"; rm -rf "$stage"; exit 1; fi
  } || { rm -rf "$stage"; exit 1; }
fi
export AGENT_KIT=~/.agents/pennywright     # in your shell profile

# repo-only
repo_root=$(git rev-parse --show-toplevel 2>/dev/null || pwd -P)
repo_real=$(cd "$repo_root" && pwd -P)
kit_dst="$repo_real/.agents/pennywright"
parent_dir=$(dirname "$kit_dst")
if [ -e "$parent_dir" ] || [ -L "$parent_dir" ]; then
  parent_real=$(cd "$parent_dir" 2>/dev/null && pwd -P) || { echo "Invalid parent: $parent_dir" >&2; exit 1; }
  case "$parent_real" in "$repo_real"|"$repo_real"/*) ;; *) echo "Refusing to write outside repo: $parent_real" >&2; exit 1 ;; esac
fi
if [ -L "$kit_dst" ]; then
  echo "refusing symlinked destination: $kit_dst" >&2; exit 1
fi
mkdir -p "$parent_dir"
parent_real=$(cd "$parent_dir" && pwd -P)
if mkdir "$parent_real/.pennywright.lock" 2>/dev/null; then
  trap 'rmdir "$parent_real/.pennywright.lock" 2>/dev/null || true' EXIT
  if [ ! -e "$kit_dst" ] && [ ! -L "$kit_dst" ]; then
    latest_bak=$(ls -dt "$kit_dst.bak."* 2>/dev/null | head -n 1)
    if [ -n "$latest_bak" ] && [ ! -L "$latest_bak" ] && [ -d "$latest_bak" ]; then
      mv "$latest_bak" "$kit_dst" || { rmdir "$parent_real/.pennywright.lock" 2>/dev/null; echo "Failed to recover $latest_bak" >&2; exit 1; }
    fi
  fi
  rmdir "$parent_real/.pennywright.lock" 2>/dev/null || true
else
  echo "Another setup is running; restart classification." >&2; exit 1
fi
mkdir -p "$kit_dst"
src=$(cd "$AGENT_KIT" && pwd -P); dst=$(cd "$kit_dst" && pwd -P)
case "$dst" in "$repo_real"/*) ;; *) echo "refusing destination outside repo: $dst" >&2; exit 1 ;; esac
if [ "$src" != "$dst" ]; then
  case "$src" in "$dst"/*) echo "Refusing source inside destination: $src" >&2; exit 1 ;; esac
  parent_real=$(cd "$(dirname "$dst")" && pwd -P)
  stage=$(mktemp -d "$parent_real/.pennywright.XXXXXX") &&
  cp -r "$AGENT_KIT"/{scripts,hooks,reference,skills,codex} "$stage/" &&
  [ -f "$stage/scripts/context-report.sh" ] && {
    backup="$dst.bak.$$"
    mv "$dst" "$backup" &&
    if mv "$stage" "$dst"; then rm -rf "$backup"; else mv "$backup" "$dst"; rm -rf "$stage"; exit 1; fi
  } || { rm -rf "$stage"; exit 1; }
fi
# repo-only: Codex runs each shell tool call in a fresh environment, so a prior
# `export` does not persist across calls. Resolve AGENT_KIT inline in each
# command that uses it (for `penny-miser` scripts and the AGENTS.md SETUP lane),
# or pass the resolved absolute path directly to each agent. Note: `report --codex`
# reads `$CODEX_HOME/sessions` across projects, so under repo-only scope ask
# for consent before running it (or skip it):
repo_root=$(git rev-parse --show-toplevel 2>/dev/null || pwd -P); AGENT_KIT="$(cd "$repo_root/.agents/pennywright" && pwd -P)"; node "$AGENT_KIT/scripts/miser-bench.mjs" report --codex --since 7d
```

Do not write `export AGENT_KIT=...` into the shell profile under repo-only
scope: that is a machine-wide change by another route, and it points every other
project's `$AGENT_KIT` at this repo. Add the per-command resolver note (or the
resolved absolute path) to the repo's `AGENTS.md` startup note rather than
requiring `.envrc`.

Copy `skills/` alongside them, or keep `AGENT_KIT` on a full checkout. The
Codex `AGENTS.md` SETUP lane points at
`$AGENT_KIT/skills/penny/references/kit.md`, so a scripts-only copy leaves that
lane pointing at a file that is not there.

Do not leave `AGENT_KIT` pointing into a plugin cache directory: that path
contains a version number and is replaced on the next `/plugin update`, so the
skills break at an upgrade rather than at install time, which is much harder to
connect to its cause. `/penny-doctor` check A4 catches it once it happens.

Codex follows symlinked skill directories, so a symlink works as well as a copy
and keeps one source of truth when the user has this repo as a checkout:

```bash
src="$AGENT_KIT/skills/penny-miser"
# machine-wide: ~/.agents/skills/penny-miser; repo-only: "$skills_dir/penny-miser" (from Step 4)
dst=~/.agents/skills/penny-miser
if [ -L "$dst" ] && [ "$(cd "$dst" 2>/dev/null && pwd -P)" = "$(cd "$src" 2>/dev/null && pwd -P)" ]; then
  : # already linked to the intended source
elif [ -e "$dst" ] || [ -L "$dst" ]; then
  echo "$dst already exists and differs from $src. Ask before replacing it." >&2
else
  ln -s "$src" "$dst"
fi
```

Prefer a symlink from a checkout the user controls, and a copy from anywhere
volatile — a link into a temp directory dangles once that directory is cleaned
up, and a dangling skill directory fails quietly.

Verify with Codex's own skill listing. Two skills sharing a `name` are not
merged — both appear in selectors, which is confusing rather than broken. If
`~/.agents/skills` still has `miser-*` directories from an earlier version or a
standalone tokenmiser install, offer to remove them: `penny-miser` covers all of
them, and both sets would be advertised every session.

---

## Step 5 — triggering the workflows

Codex delegates when you ask directly or when `AGENTS.md`/skill instructions
request it. There is no `/penny-build` slash command — the `AGENTS.md.sample`
carries the trigger phrases, and a prompt that names the workflow works:

```text
Run the build loop on this: add rate limiting to the orders endpoint.
```

```text
Convene the council on this: should sessions live in Redis or Postgres?
Spawn one agent per role, wait for all five, then have the referee adjudicate.
```

A good delegation prompt states three things: **how to divide the work**,
**whether to wait for all agents**, and **what summary to return**. Leaving any
of them out is how a council turns into five essays.

Be straight with the user about the tradeoff: subagent workflows spend *more*
tokens than a single-agent run of the same task, because each subagent does its
own model and tool work. What they buy is a parent thread that stays clean and
work that runs in parallel. The saving is on the orchestrator's context and on
not having to redo work the parent got confused into — not on the raw total.
