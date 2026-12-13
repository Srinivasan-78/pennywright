---
name: penny-miser
description: >-
  Spend fewer tokens for the same result: find what eats context, measure usage,
  control sessions and caching, read code cheaply, trim tools and MCP, route
  models, filter noisy output, answer tersely. USE WHEN asked "why is my context
  so big", "reduce token usage", "be terse", "should I clear or compact", "which
  model", "how many tokens", "cut my API bill", or "shrink CLAUDE.md". NOT FOR
  installation or health checks; use `/penny-setup` or `/penny-doctor`.
---

# penny-miser — same work, fewer tokens

Every request re-sends the whole conversation. So the cost of anything in context
is its size **times every turn that follows**, and that one fact ranks all the
advice below.

```
turn cost = always-on (instructions, skills, tools) + history + tool results + output
```

History and tool results are usually most of it. Output is usually least, which is
why terse answers alone seldom move the bill.

## Habits that apply always

1. **Search before reading.** Names and line numbers first, then a range, then the
   file. Cap every command's output.
2. **Never read** a lockfile, log, build folder or generated file whole. One
   lockfile can be 50k tokens and answers nothing.
3. **Do not reread** unchanged content already in context. Reread edited content
   when verification requires it.
4. **Send bulk elsewhere.** More than about four large files goes to a bounded
   subagent that returns an answer rather than evidence.
5. **Leave the prefix alone mid-task.** Editing instructions, toggling MCP servers
   or switching models re-bills everything at full price.
6. **One subject per session.** Unrelated work starts fresh.

Never trade correctness for tokens. A cheap wrong answer is paid for twice.

## Pick the topic

Read one. Each is self-contained.

| Situation | Topic | Read |
|-----------|-------|------|
| "Why is my context so big?" | `audit` | `references/audit.md` |
| "Did that help?" Measure, compare | `bench` | `references/bench.md` |
| Context filling, clear or compact, caching | `session` | `references/session.md` |
| Exploring code | `read` | `references/read.md` |
| Noisy tests, builds, logs | `hooks` | `references/hooks.md` |
| MCP servers, tool schemas | `tools` | `references/tools.md` |
| Should this be a subagent? | `delegate` | `references/delegate.md` |
| Which model, how much thinking | `model` | `references/model.md` |
| Requests that trigger huge scans | `prompt` | `references/prompt.md` |
| A fat CLAUDE.md or AGENTS.md | `compress` | `references/compress.md` |
| Shorter answers | `speak` | `references/speak.md` |
| Commit messages, review comments | `git` | `references/git.md` |
| Code you write against an LLM API | `api` | `references/api.md` |

`/penny-miser <topic> [args]`. With no topic, run `audit`. `speak off` ends terse
mode. For `audit` and `bench`, reuse the scope the user already chose; if none
was chosen, use repo-only scope, and ask before reading logs from other
projects or saving a machine-wide baseline. The full catalog is at `"$AGENT_KIT/reference/techniques.md"`. Resolve `$AGENT_KIT` as described below.

### `$AGENT_KIT`

Every script path below is written `"$AGENT_KIT/scripts/…"`. Validate both
`"$AGENT_KIT/scripts/context-report.sh"` and
`"$AGENT_KIT/skills/penny-miser/templates/BENCH_RESULTS.md"` even when
`AGENT_KIT` is already set (a `/plugin update` can leave it pointing at a
removed cache path). If either is missing or `AGENT_KIT` is unset, resolve the
first candidate that contains both `scripts/context-report.sh` and
`skills/penny-miser/templates/BENCH_RESULTS.md` (or ask for the kit path if none
resolves). For
repo-only Codex, resolve `AGENT_KIT` in each command that uses it, or pass the
resolved absolute path directly; otherwise, export it for the session:

1. `$MISER`, the older name for the same directory
2. `<project-root>/.agents/pennywright` for a repo-only Codex install; use the session's project root, not the current shell directory. Then check `~/.agents/pennywright` for a machine-wide install.
3. `~/.claude/pennywright`
4. two levels above this skill's own directory

Quote it. The plugin installs under a versioned path that contains no spaces
today, but a manual copy under a home directory often does, and an unquoted
expansion fails with a confusing "No such file" naming only the first word.
`/penny-doctor` check A4 reports this when none of the three resolve.

## Order that pays

1. `bench`: under repo-only scope, use the repo-scoped report on Claude (`--project .`). Save a baseline only under machine-wide scope or with explicit consent. On Codex, follow the A/B procedure in `references/bench.md`.
2. `audit`: find the largest sink.
3. `/penny-setup`: filter hook, tiers, pruning. Once per machine.
4. `session`, `read`, `prompt`: the daily habits.
5. `bench` again. If per-turn cost did not fall, say so and undo it.

Change one thing at a time. Reported savings in these references come from their
sources or other people's workloads: treat them as reasons to try something, and
your own measurement as the result.
