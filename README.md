<p align="center"><img src="https://raw.githubusercontent.com/Srinivasan-78/pennywright/main/.github/banner.png" alt="Pennywright. /penny takes your request and picks whether to build it, decide it or find it." width="100%" /></p>

# Pennywright

**A coding agent handed a vague request either interviews you to death or
confidently builds the wrong thing.** Pennywright makes it classify the request
first, then follow a workflow with numeric caps and bounded subagents.

[![CI](https://github.com/Srinivasan-78/pennywright/actions/workflows/ci.yml/badge.svg)](https://github.com/Srinivasan-78/pennywright/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/Srinivasan-78/pennywright)](LICENSE)
[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-6f4cf0)](https://docs.claude.com/en/docs/claude-code/plugins)

- **One front door.** `/penny <anything>` picks the lane and routes it. You never
  have to know which tool to reach for.
- **A build loop that gates itself.** Seven phases, each its own subagent, each
  with a contract it hands off against.
- **Five bounded opinions, then a referee.** For decisions with real trade-offs,
  not for questions of fact.
- **Token discipline you can measure.** A tool-output filter hook, a context
  audit, and A/B measurement from your own session logs.
- **Prose, not a program.** No build step and no dependencies. Works on Claude
  Code, with a mirrored `codex/agents/` tree for Codex.

Full documentation: **[the Pennywright site](https://srinidevops.com/pennywright/)**.

---

## Quick start

```
/plugin marketplace add Srinivasan-78/pennywright
/plugin install pennywright
```

On Claude Code 2.1.275 or later, one step does both:

```
/plugin install pennywright --marketplace Srinivasan-78/pennywright
```

Restart, then configure once per machine and check it took:

```
/penny-setup       # shows every change as a diff, asks, backs up, merges
/penny-doctor      # read-only verification
```

Then just say what you want:

```
/penny add rate limiting to the orders endpoint
```

`/penny` answers with the lane it chose before it acts, so a wrong guess costs
you one word to correct:

```
Lane: BUILD — clear change, acceptance criteria recoverable. Running /penny-build.
```

To see what the kit costs you before you type anything, run `/penny-miser audit`
in session (or resolve `AGENT_KIT` via `/penny-doctor` and verify
`[ -f "$AGENT_KIT/scripts/context-report.sh" ]` before running
`bash "$AGENT_KIT/scripts/context-report.sh" --quiet`).

```
    2434  ESTIMATED ALWAYS-ON TOKENS (excludes the system prompt and built-in tools)
```

That figure is the kit alone, measured on a clean install. On your machine it
also counts your own skills, agents and MCP servers, so it will be higher — that
difference is the point of `/penny-miser audit`.

---

## Tools

Eleven commands. Five do the work; the rest are shortcuts into them.

| Command | What it does | Example |
|---|---|---|
| `/penny` | Classifies the request and routes it. Sharpens it first if no acceptance criteria are recoverable. | `/penny our checkout feels slow` |
| `/penny-build` | The seven-phase loop: PLAN → TEST → IMPLEMENT → REVIEW → VERIFY → REMEMBER → IMPROVE, one subagent per phase. `resume` picks up an interrupted run. | `/penny-build add CSV export to the reports page` |
| `/penny-craft` | Code judgment on existing code. Nine modes. | `/penny-craft secure src/api/` |
| `/penny-design` | Anything people look at or read, against a gate that must pass. | `/penny-design a11y the settings page` |
| `/penny-miser` | Finds and cuts token waste across thirteen topics. | `/penny-miser audit` |
| `/penny-council` | Five bounded subagents argue, rebut once, then a referee adjudicates. 11 agent runs. | `/penny-council Postgres or DynamoDB for the event store` |
| `/penny-scout` | One bounded question about the codebase, answered in a throwaway context. Returns the answer, not the files. | `/penny-scout every caller of parseOrder` |
| `/penny-playwright` | Browser testing: setup, patterns, debugging, and 7 example specs. | `/penny-playwright write` |
| `/penny-setup` | Writes model tiers, the filter hook and a context diet. Safe to re-run. | `/penny-setup both` |
| `/penny-doctor` | Read-only check of tiers, hook wiring and context health. | `/penny-doctor` |
| `/penny-help` | The five pillars, the shortcuts, and where to start. | `/penny-help` |

Modes worth knowing: `/penny-craft` takes `simplify`, `review`, `audit`,
`impact`, `debug`, `debt`, `guard`, `secure` and `upgrade`. `/penny-design`
takes `build`, `restyle`, `review`, `a11y` and `copy`.

Two scripts the skills call, usable directly:

| Script | What it does |
|---|---|
| `scripts/context-report.sh` | What loads into every session before you type. `--json` for scripts, `--quiet` for totals. |
| `scripts/miser-bench.mjs` | Token accounting from session logs: `report`, `session`, `compare`, `baseline`. `--by-agent` splits subagent spend; `--codex` reads Codex logs. |

---

## The five pillars

| Pillar | Owns |
|---|---|
| `penny` | Working out what you need: routing, the council, setup, doctor |
| `penny-build` | Making software: the loop, phase contracts, browser tests |
| `penny-design` | Anything people see or read: look, layout, accessibility, copy |
| `penny-craft` | Code judgment: simplify, debug, review, test, migrate, stay safe |
| `penny-miser` | Tokens: measure, find waste, cut it |

Five, on purpose. A skill's description is loaded every session whether or not it
fires, so thirty-one small skills cost several times what five do. New knowledge
becomes a file in a pillar's `references/`, which costs nothing until it is read.

---

## How it works

```mermaid
flowchart TD
    R["your request"] --> P["/penny — classify from the prompt alone"]
    P -->|REFINE| S["sharpen, then re-classify"]
    S --> P
    P -->|FIND| SC["scout-agent<br/>throwaway context"]
    P -->|DECIDE| C["council<br/>5 members + rebuttal + referee"]
    P -->|DESIGN| D["penny-design<br/>gate must pass"]
    P -->|CRAFT| K["penny-craft<br/>9 modes"]
    P -->|TUNE| M["penny-miser<br/>13 topics"]
    P -->|DO / EXPLAIN| X["answer directly"]
    P -->|BUILD| B["penny-build"]

    B --> L["PLAN → TEST → IMPLEMENT → REVIEW → VERIFY → REMEMBER → IMPROVE"]
    L <--> ST[("BUILD_STATE.md<br/>the only channel between phases")]

    SC --> A["the answer, not the files"]
    C --> A
    L --> A
```

Each phase runs as its own subagent and writes its section of `BUILD_STATE.md`.
That file is where the verbose evidence lives — full logs, long diffs — precisely
so it stays out of the orchestrator's context. REVIEW sends the run back to
IMPLEMENT while any blocking finding is unresolved; VERIFY sends failures back
to IMPLEMENT or PLAN and advances to REMEMBER on PASS, subject to the loop
limits.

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

## What it costs

**About 2,434 tokens every session, before you type anything.** Counted from
the real files rather than guessed, but still an estimate: frontmatter bytes
divided by four, plus a flat 15 tokens per command listing. Good enough to rank
what to cut; cross-check with `/context` in session.

| | Tokens |
|---|---|
| 5 skill descriptions | 703 |
| 14 agent descriptions | 1,566 |
| 11 command listings | 165 |
| **Total** | **2,434** |

Skill bodies and references load only when read. Agents cost nothing beyond their
listing until spawned, and then they cost real money: a council is 11 agent runs.
On a small codebase with quiet tests this may not pay for itself. Find out rather
than assume:

```bash
node "$AGENT_KIT/scripts/miser-bench.mjs" baseline list
# Set BEFORE_LABEL to an existing earlier snapshot (if none exists, save one before starting the measurement period).
# After the measurement period, pick an unused AFTER_LABEL:
node "$AGENT_KIT/scripts/miser-bench.mjs" baseline save "$AFTER_LABEL"
node "$AGENT_KIT/scripts/miser-bench.mjs" baseline diff "$BEFORE_LABEL" "$AFTER_LABEL"
```

---

## Limits

- **Most of this is instruction, not enforcement.** Model choice, tool lists and
  turn limits are enforced by the harness. Word caps and "do not edit the test"
  are followed because the reason is given, not because anything stops them.
- **No subagent is truly read-only if it has a shell.** The scout has no edit
  tool, but Bash can write. It is told not to.
- **The token figures are estimates at four characters per token**, good enough
  to rank what to cut. Cross-check with `/context` and `/usage` in session.

---

## Setup details, updating and uninstalling

`/penny-setup` is the supported path and is safe to re-run. For manual installs,
updating, and uninstalling by name, see
[the site's contributing page](https://srinidevops.com/pennywright/contributing.html)
or `skills/penny/references/claude-setup.md`.

Do not run a plugin install and a manual copy at the same time: everything is
advertised twice, and the two can be different versions. `/penny-doctor` checks
A7 and A8 for exactly that.

---

## Docs site

`docs/` is the site at [srinidevops.com/pennywright](https://srinidevops.com/pennywright/): plain HTML and one
stylesheet, no build step. It is its own Cloudflare Pages project, `pennywright`, served at that path by the
`srinidevops-router` Worker. Pages project settings:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Build command | `mkdir -p dist/pennywright && cp -R docs/. dist/pennywright/ && cp cloudflare/_redirects cloudflare/_headers dist/` |
| Output directory | `dist` |

The files go under `dist/pennywright/` so every path is the same on the live site and on previews
(`<branch>.pennywright.pages.dev/pennywright/`). Rollback: Cloudflare dashboard > Workers & Pages >
pennywright > Deployments > Rollback.

---

## Contributing

Read [`AGENTS.md`](AGENTS.md) first — it is the repo's own rulebook, and this
repo is almost entirely prose that another agent will act on, which changes what
"correct" means. Then:

```bash
node tools/audit.mjs                      # the gate; exits 1 with a grouped report
node --test tools/smoke.test.mjs          # 26 tests, no network, no dependencies
python3 hooks/filter-tool-output.py --selftest
```

Full contribution guide: [`CONTRIBUTING.md`](.github/CONTRIBUTING.md).

## Security

Please report vulnerabilities privately — see [`SECURITY.md`](.github/SECURITY.md).

## License

[MIT](LICENSE) © Shyam Srinivasan
