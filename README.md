# Pennywright

**Five skills that make a coding agent better at its job.** One works out what you
need. Four know how to do it: build it, design it, get the code right, and not
waste tokens on the way.

Works on **Claude Code**, with a mirror for **Codex**. No dependencies, no build
step.

```
/plugin marketplace add Srinivasan-78/pennywright
/plugin install pennywright
```

On Claude Code 2.1.275 or later, one step does both:
`/plugin install pennywright --marketplace Srinivasan-78/pennywright`

Then say what you want:

```
/penny add rate limiting to the orders endpoint
```

---

## The five pillars

```
                          penny
               what do you actually need?
                            |
      +--------------+------+-------+--------------+
      |              |              |              |
 penny-build    penny-design   penny-craft    penny-miser
   make it       make it look    make it        make it
                 intentional     correct         cheap
```

| Pillar | Use it for | Inside |
|--------|------------|--------|
| `penny` | "I have an idea", "which should we pick?", "where is X?" | routing, a five-agent council, bounded lookups, setup, health check |
| `penny-build` | features, fixes, refactors, browser tests | a seven-phase loop with a subagent per phase, Playwright guide, 7 examples |
| `penny-design` | pages, screens, dashboards, forms, words | direction, visuals, layout, accessibility, copy, speed, a contrast checker |
| `penny-craft` | simplify, review, audit, debug, stay safe | debugging, review, testing, structure, safety checks, principles |
| `penny-miser` | large bills, full context, slow sessions | 13 topics, from finding waste to caching to terse answers |

Only a short description of each is loaded up front. The depth sits in reference
files that cost nothing until one is needed.

## Commands

| Command | Does |
|---------|------|
| `/penny <anything>` | works out what you need and sends it there |
| `/penny-build <ask>` | plan, test, implement, review, verify, remember, improve |
| `/penny-design [build\|restyle\|review\|a11y\|copy] <what>` | interface work |
| `/penny-craft [simplify\|review\|audit\|impact\|debug\|debt\|guard] <target>` | code work |
| `/penny-miser [topic]` | token work; with no topic, finds the biggest waste |
| `/penny-council <question>` | five agents argue a decision, you make it |
| `/penny-scout <question>` | one cheap lookup: the answer, not the files |
| `/penny-playwright [topic]` | browser test help |
| `/penny-setup`, `/penny-doctor`, `/penny-help` | install, check, index |

Not sure which? `/penny`.

---

## How each one works

### penny: the front door

It reads your request and picks a lane, in one line, so you can redirect it with
one word:

```
REFINE   an idea, not yet a request     sharpen it, then look again
BUILD    a clear change                 penny-build
DESIGN   something people see or read   penny-design
CRAFT    code to judge or improve       penny-craft
DECIDE   a real trade-off               the council
FIND     a question of fact             a scout
TUNE     about the agent itself         penny-miser or setup
DO       smaller than the ceremony      just does it
EXPLAIN  a question                     answers it
```

The hard call is REFINE or BUILD: *can three checkable acceptance criteria be
written from this request without inventing anything?* Yes means build. No means
one round of questions, four at most, each with a recommended answer.

**The council** is for decisions you will live with. An architect, a skeptic, a
pragmatist, an operator and an economist each argue separately and rebut once,
then a referee sorts verified fact from confident assertion. You decide. It costs
about eleven agent runs, so it declines questions that are not really contested.

### penny-build: the loop

| Phase | Passes when |
|-------|-------------|
| PLAN | file-level tasks and numbered, checkable criteria exist |
| TEST | tests run and fail for the right reason |
| IMPLEMENT | they pass |
| REVIEW | no blocking findings |
| VERIFY | full suite, lint, types, build and a real run are green |
| REMEMBER | what was learned is written down |
| IMPROVE | retro done, backlog ranked |

Each phase is a separate agent whose context is thrown away afterwards. Only a few
lines come back; the detail goes to `BUILD_STATE.md`. Two rules keep it honest:
IMPLEMENT may not edit a test to pass it, and REVIEW and VERIFY may not touch code.
It stops and asks after four tries.

### penny-design: interfaces on purpose

The usual failure of generated design is the average page: centred headline,
violet gradient, three cards. So it starts with five lines about who the screen is
for and what it should be remembered by, and ends at a gate: measured contrast,
keyboard use, small screens, every state, nothing invented. An existing design
system always wins.

### penny-craft: write less, prove more

Six working rules and seven short guides. Find the smallest change that fully
works. Reproduce a bug before explaining it. Earn each review finding by building
the case that fails. Look before deleting.

### penny-miser: same work, fewer tokens

Every request re-sends the conversation, so anything in context costs its size
times every turn after. The topics follow from that: measure, find the sink, fix
the largest, measure again.

---

## Models

> **One expensive brain, many cheap hands.**

| Tier | Who | Model | Effort |
|---|---|---|---|
| **Orchestrator** | your session | `opus` | `xhigh` |
| **Judgment** | plan, review, architect, skeptic, referee | `sonnet` | `high` |
| **Craft** | test, implement, verify, improve, pragmatist | `sonnet` | `medium` |
| **Hands** | remember, scout, operator, economist | `haiku` | *(unset)* |

No subagent runs on Opus. If one seems to need it, the brief was too vague. The
reasoning, and the Codex tiers, are in
[the model policy](skills/penny/references/model-policy.md).

---

## Setup

```
/penny-setup      # shows each change as a diff, asks, backs up, merges
/penny-doctor     # read-only check
```

Setup writes model defaults, offers the output filter hook, and trims context. It
is safe to run again.

<details>
<summary>Manual install</summary>

```bash
cp -r skills/*    ~/.claude/skills/
cp agents/*.md    ~/.claude/agents/
cp commands/*.md  ~/.claude/commands/
export AGENT_KIT="/path/to/pennywright"     # in your shell profile
```

For the hook, see
[the Claude Code guide](skills/penny/references/claude-setup.md). Copying the file
is not enough: `settings.json` has to name it. Detect the interpreter rather
than assuming: `python3`, then `python`, then `py -3`. On a standard Windows
install only the last two exist, and a `settings.json` naming a missing
interpreter fails silently.

A manual copy has no version marker of its own, so record one when you copy:

```bash
node -e "console.log(require('./.claude-plugin/plugin.json').version)" \
  > ~/.claude/.pennywright-version
```

Keep it outside `skills/*/templates/`, which is copied verbatim into user
repos — a version header in there would land in their project.

</details>

## Updating and uninstalling

**Plugin install.** `/plugin update pennywright`, or remove it with
`/plugin uninstall pennywright`. The cache directory goes with it; nothing is
left in `~/.claude/skills`, `agents` or `commands`, because a plugin never
wrote there.

**Manual copy.** Update by re-copying the four paths, which overwrites in place:

```bash
cp -r skills/*    ~/.claude/skills/
cp agents/*.md    ~/.claude/agents/
cp commands/*.md  ~/.claude/commands/
node -e "console.log(require('./.claude-plugin/plugin.json').version)" \
  > ~/.claude/.pennywright-version
```

Uninstall by name rather than wildcard, so nothing of yours is caught:

```bash
rm -rf ~/.claude/skills/penny ~/.claude/skills/penny-{build,craft,design,miser}
rm -f  ~/.claude/agents/{plan,test,implement,review,verify,remember,improve,scout}-agent.md
rm -f  ~/.claude/agents/council-{architect,skeptic,pragmatist,operator,economist,referee}.md
rm -f  ~/.claude/commands/penny*.md
rm -f  ~/.claude/.pennywright-version
```

Then remove the `PreToolUse` entry from `settings.json` and `AGENT_KIT` from
your shell profile. The hook file itself is `~/.claude/hooks/filter-tool-output.py`;
delete it only if nothing else uses it.

**Do not run both at once.** A plugin install and a manual copy advertise every
skill, agent and command twice, so you pay about 2,270 tokens a session for
nothing, and the two can be different versions — which is worse than the
duplicate cost, because you cannot tell which instructions an agent actually
followed. `/penny-doctor` checks A6 and A7 for this.

<details>
<summary>Codex</summary>

```bash
mkdir -p ~/.codex/agents ~/.agents/skills
cp codex/agents/*.toml ~/.codex/agents/
cp -r skills/penny-design skills/penny-craft skills/penny-miser ~/.agents/skills/
```

Merge `codex/config.toml.sample` and `codex/AGENTS.md.sample` by hand; see
[the Codex guide](skills/penny/references/codex-setup.md). There are no slash
commands, so name the workflow: *"Run the build loop on this: ..."*

A Codex agent file is not a security boundary. Permissions come from the parent
session.

</details>

<details>
<summary>Coming from version 1</summary>

| Before | Now |
|--------|-----|
| the 14 separate token skills | `/penny-miser <topic>`, same topic names |
| council, kit and Playwright skills | inside `penny` and `penny-build`; the commands are unchanged |
| minimal-code skills | `/penny-craft simplify`, `review`, `audit`, `debt` |
| interface-quality skills | `/penny-design` |

If you copied files by hand, remove the old directories from `~/.claude/skills`, or
you will pay for both sets. If you turned on the old optional session hooks, remove
their entries from `settings.json` too: the files they point at are gone.

</details>

---

## What it costs

| | Version 1 | Now |
|---|---|---|
| Skills | 31 | 5 |
| Skill descriptions, every session | about 2,300 tokens | 539 |
| Skill, command and agent descriptions together | about 4,300 | 2,270 |

The "Now" column is measured at four characters per token: 539 for 5 skill
descriptions, 1,566 for 14 agent descriptions, 165 for 11 command listings. The
agents are the bulk, and the part you cannot trim without making routing worse.
Beyond that you pay when you use something,
and a council or a full build loop is many agent runs. On a small project with
quiet tests this may not pay for itself. Find out:

```bash
node "$AGENT_KIT/scripts/miser-bench.mjs" baseline save pre
# a week later
node "$AGENT_KIT/scripts/miser-bench.mjs" baseline save post
node "$AGENT_KIT/scripts/miser-bench.mjs" baseline diff pre post
```

## Limits

- **Most of this is instruction, not enforcement.** Model choice, tool lists and
  turn limits are enforced by the harness. Word caps and "do not edit the test" are
  followed because the reason is given.
- **No subagent is truly read-only if it has a shell.** The scout has no edit tool,
  but Bash can write. It is told not to.
- **Model names change.** The Codex ones are examples: check what your plan serves.

## Security

- **Nothing runs by default.** The plugin registers no hooks and no MCP servers.
- **One optional hook,** `hooks/filter-tool-output.py`, shortens noisy output. It
  rewrites shell commands that run with your permissions, so read it first; it is
  short. It is built to trim what is shown, not change what runs, and test and
  build commands keep their exit code.
- **No network calls** in any script or hook the plugin uses.
- **Skills are text an agent obeys.** Before installing any, including these,
  `/penny-craft guard <path>` shows how to check one.

Report problems through [SECURITY.md](SECURITY.md).

## Contributing

Run `node tools/audit.mjs` before committing. [AGENTS.md](AGENTS.md) has the rules:
five pillars and no sixth, written here rather than pasted in.

MIT, see [LICENSE](LICENSE).
