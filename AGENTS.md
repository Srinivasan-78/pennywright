# Repo rules

This repo **is** Pennywright — a plugin for coding agents. Almost every file here
is an instruction another agent will read and follow, not code that runs. That
changes what "correct" means, so read this before editing.

## What this repo ships

| Path | What it is |
|------|------------|
| `skills/penny/` | pillar 1, the front door: routing, the council, setup, doctor, the model policy |
| `skills/penny-build/` | pillar 2, making software: the 7-phase loop, phase contracts, Playwright and 7 examples |
| `skills/penny-design/` | pillar 3, anything people see or read: look, layout, accessibility, copy, plus `contrast.py` |
| `skills/penny-craft/` | pillar 4, code judgment: simplify, debug, review, test, structure, guard |
| `skills/penny-miser/` | pillar 5, tokens: 13 topics, one reference each |
| `agents/` | 14 Claude subagent definitions |
| `codex/agents/` | the same 14, mirrored as Codex `.toml` |
| `commands/` | 11 slash commands |
| `scripts/`, `hooks/`, `reference/` | the executable substrate the skills call |
| `tools/audit.mjs` | maintainer consistency check — run it before committing |
| `rust-cli/` | standalone Rust port of `scripts/context-report.sh` (a Cargo project; the plugin never loads it) |
| `tools/smoke.test.mjs` | the smoke tests — `node --test tools/smoke.test.mjs` |
| `tokenmiser/` | in-tree copy of upstream tokenmiser, with its own `package.json` and CLI (the plugin never loads it; CI exercises its installer) |
| `.github/` | CI, secret scan, Dependabot, issue and PR templates |

## Hard rules

**`skills/penny/references/model-policy.md` is the single source of truth for
models and effort.** Do not write a model or effort value anywhere else without
reading it first, and do not invent a tier. If you change a tier, change it there
and in every affected `agents/*.md` and `codex/agents/*.toml` in the same commit.

**No subagent runs on Opus.** If one seems to need it, the brief was too vague —
tighten the brief, not the tier.

**A Codex agent file sets `model` and `model_reasoning_effort` together, or
neither.** Codex resolves them independently, so setting only `model` leaves the
effort resolving from the `[agents]` default or the parent session — and a
cheap-model agent silently inherits the orchestrator's `xhigh`.

**Never add a header or watermark to `skills/*/templates/`.** Those files are
copied verbatim into the user's own repo, so anything in them lands in their
project.

**The plugin ships no build and no dependencies — keep it that way.** What a
user installs is prose, frontmatter, the scripts and hooks the skills invoke,
and one maintainer audit (`tools/audit.mjs`). The repo also carries code the
plugin never loads: `rust-cli/` (Cargo, with dependencies), `tokenmiser/` (the
upstream package and its CLI) and `.github/workflows/`. Do not make a skill,
agent or command depend on any of them, or the plugin gains a build step. If you
find yourself adding another `package.json`, workflow, or CLI, check first
whether a skill already instructs the agent to do the same thing: it almost
certainly does, and duplicated capability drifts out of sync. That is exactly
why the old installer was removed.

**Five pillars, and no sixth.** A skill's description is loaded into every session
whether or not it fires, so 31 small skills cost several times what 5 do. New
knowledge becomes a file in a pillar's `references/`, which costs nothing until
read, plus one row in that pillar's SKILL.md table so it can be found. The audit
fails on any other skill directory.

**Pillars are written here.** Do not paste in text from other projects' skills. It
brings their licence, their assumptions and their bugs, and makes users trust an
author who never agreed to it. Learn the idea, then write it in this repo's words
for this repo's agents. Run `skills/penny-craft/references/guard.md` over anything
third-party before it runs.

**Changing a count means changing it in two places.** The skill, agent and
command counts appear in `skills/penny/references/kit.md` (the help index) and
`skills/penny/references/doctor-checks.md` (checks B10/B11). Grep for the old
number before you commit.

## Writing instructions for agents

The product is prose that another model has to act on, so:

- **Say why, not just what.** An agent that knows the reason for a rule applies
  it correctly in a case the rule did not anticipate. An agent given a bare rule
  games it.
- **Name the failure mode.** "Do not read the whole state file" is weak; "it
  grows every iteration, so by iteration 3 reading it whole costs more than the
  phase did" is followed.
- **Keep the caps numeric.** Word caps, turn caps, line caps. "Be concise" is not
  a cap.
- **Be honest about cost in the user-facing text.** A council is 11 agent runs
  (5 + 5 + 1) — an exact count, so state it as one. What those runs cost in
  tokens is not measured, so do not put a token or dollar figure on it
  anywhere; point at `miser-bench ... --by-agent` instead. A measured number
  replaces an estimate; an estimate dressed as a measurement is the thing this
  rule exists to stop.
  Every skill, agent and command costs tokens every session. `hide_agent_reasoning` saves no
  tokens. If a lever does not pay on a small repo, say so. Overselling this kit
  is the one failure the tests cannot catch.
- **Verify platform facts before writing them down.** Model names, config keys,
  frontmatter fields and effort levels all move. Check the live docs rather than
  recalling them — a confidently wrong config key is worse than an omission,
  because it looks installed and does nothing.

## Before you commit

```bash
node tools/audit.mjs
```

CI also type-checks `skills/penny-build/examples/*.spec.ts` against real
Playwright types, in its own job. The pins (`@playwright/test@1.66.0`,
`typescript@7.0.2`) are inline in `.github/workflows/ci.yml` and are bumped by
editing them there: Dependabot cannot see them, because by design this repo
ships no manifest for it to read. It installs into a temp directory for the
same reason — a `package.json` or `node_modules` must never land in the repo.
**That job costs about 45–60 s of CI**, almost all of it the npm install, and
it exists because three example specs shipped calls that do not exist and only
a type checker finds that class.

Exits 0 when clean, 1 with a grouped report otherwise. CI runs it alongside
the smoke tests (`node --test tools/smoke.test.mjs`), the hook selftest and the
`rust-cli` cargo checks.
It checks the things that are invisible at a glance and make the kit quietly
worse rather than loudly broken:

- **Skills** — frontmatter valid, `name` matches the directory (a mismatch stops
  the skill loading), description present and the right length to route on.
- **Agents** — every field is in the real subagent schema, a model is pinned and
  is never Opus, Sonnet carries an effort and Haiku does not, `maxTurns` and a
  `tools` allowlist are set, `scout-agent` has no write tool.
- **Codex agents** — the three required fields, `model` and
  `model_reasoning_effort` pinned together, balanced `"""` blocks, and no
  agent-defining key after a `[table]` header (TOML would reparent it).
- **Tier coherence** — the tier tables in `model-policy.md` and the README agree
  with each other and with every agent's actual pins.
- **References** — every `references/…`, repo-relative path and markdown link
  resolves; every agent and `/command` named in prose exists; README
  table-of-contents anchors match real headings.
- **Completeness** — every agent is reachable from some skill or command, every
  skill appears in the indexes that claim to list it, every documented count
  matches reality.
- **Stale identifiers, manifests, hygiene** — pre-rename names, deleted paths,
  invalid JSON, CRLF, trailing whitespace, unresolved markers, and any header
  that crept into `skills/*/templates/`.

A reference path that does not resolve is the worst failure in this design: the
subagent spawns anyway and runs with no contract at all.

Adding an agent means adding it to `TIER_OF` in the audit. It reports an unknown
agent rather than passing silently, so you will be told.

## The in-tree tokenmiser copy

`scripts/`, `hooks/` and `reference/` come from
[tokenmiser](https://github.com/Srinivasan-78/tokenmiser), by the same author, as
did the first version of `penny-miser`. That tree is also kept here at
`tokenmiser/`. Four files must stay byte-identical between the two, and CI fails
when they are not, because the smoke tests run the shipped copies and the diff
step is the only thing covering the `tokenmiser/` ones:
`hooks/filter-tool-output.py`, `scripts/context-report.sh`,
`scripts/miser-bench.mjs` and `scripts/rates.json`. Change both in the same commit.

Two deliberate differences, so nobody "corrects" them back:

- **The `MAX_THINKING_TOKENS` advice is dropped.** Adaptive-reasoning models
  ignore the number, so setting it reads as a working budget cap while capping
  nothing. Effort is the control.
- **There is no setup topic in `penny-miser`.** Setup lives in
  `skills/penny/references/claude-setup.md`, which knows about the subagent tiers.
