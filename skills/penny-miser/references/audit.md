# Audit

Diagnose before changing anything. Read-only; propose, do not apply.

**On Codex:** under repo-only scope, ask for consent to read cross-project
session logs before running `node "$AGENT_KIT/scripts/miser-bench.mjs" report --codex --since 7d`.
Skip §§1–2 and the Claude log scan below. Use only the Codex report above (if
consent is declined, report usage metrics as unavailable). Report always-on
context and any unsupported attribution as unavailable.

**On Claude:** under repo-only scope, run `report --project . --since 7d` and
select a verified session from that project. Restrict the tool-result scan to
that project's logs. If no in-scope session is available, mark those metrics
unavailable. Ask before reading other projects' logs.

## 1. Always-on load

```bash
bash "$AGENT_KIT/scripts/context-report.sh"
```
Plus, in session, `/context` (live breakdown: system prompt, tools, MCP, memory, messages) and `/usage` (attribution to skills, subagents, plugins, MCP servers, plus behavior flags such as long context or cache misses). `/cost` adds prompt-cache hit ratio, miss count, and the likely cause of the last miss (Claude Code 2.1.251+ / 2.1.260+). `/plugin browse` shows each plugin's projected context cost before you install it.

## 2. Per-turn cost

```bash
# Repo-scoped (default): run from the session's launch directory so --project . matches it
cd "$SESSION_DIR" && node "$AGENT_KIT/scripts/miser-bench.mjs" report --project . --since 7d
# Only run session when SESSION_ID is non-empty and verified from the scoped report; otherwise report session metrics as unavailable
if [ -n "${SESSION_ID:-}" ]; then
  node "$AGENT_KIT/scripts/miser-bench.mjs" session "$SESSION_ID"
fi

# Machine-wide only (requires explicit machine-wide scope or consent):
# node "$AGENT_KIT/scripts/miser-bench.mjs" report --since 7d
# node "$AGENT_KIT/scripts/miser-bench.mjs" session latest
```
Read three numbers:
- **eff input/turn** — context size per request. The dominant term; everything below is about shrinking it.
- **cache read share** — under ~80% means cache misses (gaps > TTL, or an edited prefix). See `references/session.md`.
- **thinking share of output** — over ~35% on routine work means the effort level is too high. See `references/model.md`.

## 3. Rank the sinks

Score each candidate `tokens x sessions_hit` and sort:

| Sink | Check | Typical fix |
|------|-------|-------------|
| CLAUDE.md / AGENTS.md | `wc -l` > 200 | `references/compress.md`, move workflows to skills — right-size, do not delete: a study found a present AGENTS.md cut median runtime ~29% and output tokens ~17% by sparing the agent exploratory navigation |
| memory index | MEMORY.md line count | prune stale, one line each |
| skill listing | N skills x ~100 tokens | uninstall unused plugins/skills |
| MCP servers | `/context` MCP row | disable, or use CLI (`references/tools.md`) |
| tool results | biggest Bash outputs in the log | filter hook (`references/hooks.md`) |
| file reads | Read calls in the selected session | grep + line ranges (`references/read.md`) |
| history | long single session | `/clear` + handoff (`references/session.md`) |
| subagents | `/usage` attribution | bounded contracts (`references/delegate.md`) |

Find the fattest tool results directly (for repo-only audits, pass the verified
`"$SESSION_LOG"` from the current project as an argument; if `SESSION_LOG` is
unset or empty, report tool-result usage as unavailable. For machine-wide audits
after explicit consent, pass `--machine-wide` explicitly):

```bash
python3 - "${SESSION_LOG:-}" <<'PY'
import json,glob,os,sys
arg = sys.argv[1] if len(sys.argv) > 1 else ""
if arg == "--machine-wide":
    config_dir = os.environ.get('CLAUDE_CONFIG_DIR') or os.path.expanduser('~/.claude')
    f=max(glob.glob(os.path.join(glob.escape(config_dir),'projects','*','*.jsonl')),key=os.path.getmtime,default=None)
elif arg:
    f = arg
else:
    f = None
if f is None or not os.path.isfile(f):
    print('No in-scope session log; tool-result usage is unavailable.')
    raise SystemExit(0)
rows=[]
for line in open(f, encoding='utf-8', errors='replace'):
    try: o=json.loads(line)
    except: continue
    if not isinstance(o, dict): continue
    msg = o.get('message')
    if not isinstance(msg, dict): continue
    c = msg.get('content')
    if isinstance(c,list):
        for b in c:
            if isinstance(b, dict) and b.get('type')=='tool_result':
                t=b.get('content')
                s=t if isinstance(t,str) else json.dumps(t)
                rows.append((len(s)//4,(b.get('tool_use_id') or '')[-8:]))
rows.sort(reverse=True)
print(f"{sum(r[0] for r in rows):,} est tokens in tool results; top 10:")
for t,i in rows[:10]: print(f"  ~{t:>7,} tok  {i}")
PY
```

## 4. Output

One table, most expensive first, each row: sink, estimated tokens/session, fix, which skill applies it, and effort. No changes without approval. End with the single highest-value action.
