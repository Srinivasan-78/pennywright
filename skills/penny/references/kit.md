# Kit: setup, doctor, help

Three jobs. Run only the one the request asks for.

| Request | Section |
|---------|---------|
| "set up", "configure", "install the kit" | §1 Setup |
| "check my setup", "doctor", "is this right" | §2 Doctor |
| "help", "what do I have", "where do I start" | §3 Help |

Everything written is reversible, shown as a diff first, and safe to re-run.

Read `references/model-policy.md` before writing any model or effort value. Do not
reproduce the numbers from memory, and do not invent a tier that is not in it.

---

## 1. Setup

Detect the runtimes rather than asking:

```bash
command -v claude >/dev/null && echo "claude: yes"
command -v codex  >/dev/null && echo "codex: yes"
ls -d ~/.claude ~/.codex ~/.agents 2>/dev/null
```

Run the setup sections for the requested runtimes (§1.1 for Claude Code, §1.2
for Codex); if none was specified, run them for each detected runtime. If both
are absent, say so and stop.

Ask once: **machine-wide** (`~/.claude`, `~/.codex`) or **this repo only**
(`.claude/`, `.codex/`)? Default to machine-wide, or repo-scoped when the repo
already commits a `.claude/settings.json`. State which you chose.

**Then honour it in every step, and say where you could not.** The scope is a
promise about which other projects you are allowed to affect, so a step that
writes to a home directory under repo-only scope has broken it whatever the
report says. Two places need care, both covered in their own guides: the Claude
hook is harmless on disk but its `PreToolUse` entry must go in the repo's
settings, and the Codex shared-skills directories are global by design, so
repo-only scope needs the project-scoped destinations or an explicit "I am
installing this globally" from the user. List anything you installed outside
the chosen scope in the report's `skipped:` line.

### 1.0 Measure first

A setup that cannot show a before and after cannot be defended.

`$AGENT_KIT` is this package's root. Validate that `"$AGENT_KIT/scripts/context-report.sh"`
exists even when `AGENT_KIT` is already set (a plugin update can leave it
pointing at a removed cache path). If it is unset or invalid, resolve the first
candidate that contains `scripts/context-report.sh` (for Codex, always resolve
`AGENT_KIT` inline in every shell call regardless of setup scope; on Claude,
export it for the session) —
or ask the user for the kit path if none resolves:

1. `$MISER`, the older name for the same thing
2. `.agents/pennywright`
3. `~/.agents/pennywright`
4. `~/.claude/pennywright`
5. two levels above this skill's own directory

```bash
bash "$AGENT_KIT/scripts/context-report.sh"
# Under repo-only scope, restrict Claude logs to this repo with --project .
# (or ask for consent before running without --project . across all projects):
node "$AGENT_KIT/scripts/miser-bench.mjs" report --since 7d
# Machine-wide Claude setup only (skip under repo-only scope unless the user
# explicitly consents to saving a machine-wide snapshot in ~/.claude/tokenmiser/):
node "$AGENT_KIT/scripts/miser-bench.mjs" baseline list     # does "pre" exist?
# Save under "pre" only after confirming it is absent; if it already exists,
# ask the user to approve replacement or choose another label (e.g. pre-YYYY-MM-DD).
```

Two things to get right here, both of which quietly destroy the measurement:

- **For Codex measurement, add `--codex`.** Under repo-only scope, first ask
  for consent to read session usage across projects (since `--codex` scans
  `$CODEX_HOME/sessions`); if consent is declined, skip the report and mark the
  measurement unavailable. Without `--codex`, the command reads Claude Code's
  session directory, which is absent on a Codex-only machine, and reports
  nothing while looking like it worked. `baseline` has no Codex mode at all, so
  say that plainly and skip it rather than saving an empty snapshot.
- **Never overwrite an existing `pre`.** Setup is safe to re-run, and a second
  run would replace the original snapshot — so the later `diff pre post` would
  silently exclude everything between the two setups, which is usually the
  period you most wanted to measure. If `baseline list` already shows `pre`,
  ask before replacing it, or save under a dated label instead.

Keep two numbers: **always-on tokens** and **eff input/turn**. With no session
logs yet, run the context report only and say there is no baseline.

### 1.1 Claude Code

Follow `references/claude-setup.md`, in this order: settings.json, the
tool-output filter hook, CLAUDE.md diet, MCP prune, permissions.

### 1.2 Codex

Follow `references/codex-setup.md`: `config.toml`, `agents/*.toml`, `AGENTS.md`,
shared skills.

### 1.3 Report

Re-run the context report after the changes land (Claude Code only; on a
Codex-only setup, report `always-on: unavailable` because `context-report.sh`
counts Claude skills and agents rather than Codex's) — the "after" number in the
report below is a measurement, not a projection, and you do not have it until
you take it:

```bash
bash "$AGENT_KIT/scripts/context-report.sh"
```

End with exactly this shape, and no prose around it:

```
scope:      machine (~/.claude, ~/.codex)
always-on:  4,620 -> 2,840 tokens   (the kit is ~2,300 of the after)
eff in/turn (sessions active in the last 7 days): 142,354   [baseline saved as "pre"]

claude:  settings.json (model=opus, effortLevel=xhigh, subagent=sonnet/medium)
         hook wired (PreToolUse/Bash)
         14 agents + 5 skills available after restart
codex:   config.toml ([agents] sol/xhigh parent, luna/high hands)
         14 agent files -> ~/.codex/agents/
         3 shared skills -> ~/.agents/skills/

skipped: MCP prune (user declined)
next:    restart the agent, then /penny-doctor
```

---

## 2. Doctor

Read-only. Report, and offer `/penny-setup` for what is wrong.

First resolve and validate `AGENT_KIT` using the kit-root resolution procedure
in §1.0 (checking `~/.claude/pennywright`, `.claude/pennywright`,
`~/.agents/pennywright`, `.agents/pennywright`, or the parent of the loaded
`SKILL.md`) so script checks can run without mutating anything. Then run
`references/doctor-checks.md`, print one line per check (`ok`, `warn`, `fail`,
`skip`), and finish with the single highest-value fix. Section A comes first:
those are the faults that leave the kit looking installed while doing nothing.

In session, pair the output with `/context`, `/usage` and `/cost`, which see live
state the scripts cannot.

---

## 3. Help

Print this index and stop. Do not start doing work.

### The five pillars

| Pillar | Owns | Say |
|--------|------|-----|
| `penny` | working out what you need: routing, decisions, setup | `/penny <anything>` |
| `penny-build` | making software: the seven-phase loop, browser tests | `/penny-build <ask>` |
| `penny-design` | anything people see or read: look, layout, accessibility, copy | `/penny-design <ask>` |
| `penny-craft` | code judgment: simplify, debug, review, test, stay safe | `/penny-craft <mode>` |
| `penny-miser` | tokens: measure, find waste, cut it | `/penny-miser <topic>` |

Not sure? Use `/penny`. Choosing is its job.

### Shortcuts

| Command | Goes straight to |
|---------|------------------|
| `/penny-council <question>` | five agents argue a decision, a referee weighs it, you decide |
| `/penny-scout <question>` | one bounded lookup: the answer, not the files |
| `/penny-playwright [topic]` | browser test setup, patterns and 7 examples |
| `/penny-setup` | install and configure (§1) |
| `/penny-doctor` | verify, read-only (§2) |
| `/penny-help` | this index |

### Start here

1. `/penny-setup`, once per machine, then `/penny-doctor`.
2. Send work through `/penny`.
3. `/penny-miser audit` when a session feels expensive.
4. After a week, `baseline save post` and `baseline diff <setup-label> post`
   (using the baseline label saved during setup, e.g. `pre` or the dated label).
   Prove it or undo it. Under repo-only setup, skip `baseline` commands unless
   the user explicitly consents to a machine-wide snapshot in
   `~/.claude/tokenmiser/`; otherwise report the comparison as unavailable. If
   machine-wide setup found no session logs it saved no baseline, and the diff
   will fail — check `baseline list` first, and if there is none, save one now
   and compare in another week instead. On Codex-only installs, baseline
   comparison is unavailable (`baseline` reads Claude sessions only).

### What it costs

About **2,434 tokens every session, before you type anything.** Counted from
the real files rather than guessed, but still an estimate — frontmatter bytes
divided by four, plus a flat 15 tokens per command: 703 for the 5 skill
descriptions, 1,566 for the 14 agent descriptions, 165 for the 11 command
listings. The agents are the bulk of it,
and they are the part you cannot avoid paying for — a description has to be
specific enough to route on.

Skill bodies and references load only when read, so they are free until used.
Agents cost nothing beyond their listing until spawned, and then they cost real
money: a council is normally 11 agent runs (5 + 5 + 1); abstentions or an early stop can reduce this. On a small codebase with quiet tests the
kit may not pay for itself. `scripts/miser-bench.mjs` is how you find out, and
`baseline diff` is how you prove it.
