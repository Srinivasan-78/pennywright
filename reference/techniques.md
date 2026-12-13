# Token-reduction technique catalog

Every technique found in research, sorted by lever. Column `skill` = which `penny-miser` topic applies it, or a `/command` where the work is not a topic — `penny-miser` has no `setup` topic, so setup techniques name `/penny-setup` instead.

## 1. Input-side: what enters context every turn

| # | Technique | Mechanism | Reported effect | skill |
|---|-----------|-----------|-----------------|-------|
| 1 | Prompt caching (prefix cache) | Stable prefix reused; cache read = 0.1x input, write = 1.25x | up to 90% off repeated prefix; "single biggest cost lever in the API" | api, session |
| 2 | Cache TTL choice | 5-min default vs 1-hour TTL; first message after gap = full reprocess | avoids full-context cache miss | session |
| 3 | CLAUDE.md diet | Loaded every session, every turn carries it | 100-line CLAUDE.md x 30 turns ~= 75k tokens; keep <200 lines | audit, /penny-setup |
| 4 | Move instructions to skills | Skill = ~100 token description until invoked (progressive disclosure) | 150k-token workflow -> ~2k at startup | audit |
| 5 | MCP schema bloat | Tool JSON schemas can be 40-50% of window; one big server 10-17k tokens, extremes 55k+ | disable unused servers; deferred tool search | tools |
| 6 | Prefer CLI over MCP | gh/aws/gcloud add zero per-tool listing cost | removes per-session tool tax | tools |
| 7 | MCP schema compression / minification | Strip descriptions, enums, nested docs; dedupe via $ref | 40% per tool; mcp-compressor proxy 70-97% | tools |
| 8 | Progressive tool disclosure | describe_tools first, load full schema on demand | large cut, costs extra round trip | tools |
| 9 | Aggregation tools | get_sales_summary_by_region not get_all_sales_records | processing before context | tools, api |
| 10 | Tool-output filtering hooks | PreToolUse rewrites cmd to grep only failures | 10k-line log -> hundreds of tokens | hooks, /penny-setup |
| 11 | Retrieval over full reads | grep/rg + line ranges instead of whole files | grep-only retrieval still 108-117k on hard tasks; full reads worse | read |
| 12 | Code intelligence / symbol nav | LSP go-to-definition replaces grep + N file reads | fewer speculative reads | read, /penny-setup |
| 13 | Structured index / knowledge graph | Pre-built symbol graph answers structural queries | 3.4k vs 412k tokens on 5 structural queries (vendor claim) | read |
| 14 | Repo map file | docs/repo_map.md: entrypoints, key modules, files to avoid | fewer wrong-file reads | read |
| 15 | RAG chunks not documents | Retrieve only needed chunks | 60-80% vs full docs | api |
| 16 | Prompt compression (LLMLingua) | Small model prunes low-perplexity tokens | up to 20x on compressible prompts | api |
| 17 | Session compaction | Summarize history server-side or via /compact | 132k conversation -> ~2k (API compaction example) | session |
| 18 | /clear between tasks | New session, no history carried; costs nothing | full reset of per-turn history cost | session |
| 19 | Handoff file | .claude/session-handoff.md keeps state across /clear | continuity without history | session |
| 20 | Deduplicate context | Do not re-paste what memory/skills already hold | removes repeated blocks | audit |
| 41 | Tool Search Tool (native deferral) | `defer_loading` past ~10k tokens of schemas; model calls `ToolSearch`, 3-5 tools load per turn; `alwaysLoad` keeps hot ones | ~85% tool tokens; Opus 4.5 MCP eval 79.5 -> 88.1% | tools |
| 42 | Code execution with MCP | Model writes sandboxed code that calls tools, filters/aggregates in-runtime, returns only the result | 150k -> ~2k tokens (98.7%) reported | tools, api |
| 43 | Compact data formats (TOON / CSV) | Row-oriented encoding drops repeated JSON keys and punctuation; explicit row count + field list | ~40% fewer tokens at matched retrieval accuracy | tools, api |
| 44 | GraphQL tool consolidation | Whole API as `search` + `introspect` + `execute`; schema is an on-demand catalog | avoids one-tool-per-endpoint schema bloat | tools |
| 45 | LLMLingua-2 / LongLLMLingua | L2: task-agnostic BERT-scale token classifier; LongLLMLingua: question-aware for RAG | L2 3-6x faster than original; LongLLMLingua +21.4% answer quality at ~1/4 tokens | api |
| 46 | Enforced read exclusion | `permissions.deny` in settings.json; `.claudeignore` is unofficial and unreliable | keeps lockfiles, `dist/`, generated code out of context | read |
| 47 | Repo instruction file present | A right-sized AGENTS.md / CLAUDE.md spares exploratory navigation | median runtime -28.6%, output tokens -16.6% (study; concentrated in high-cost runs) | audit |
| 48 | Re-seed after compaction | `SessionStart` `source: compact` / `PostCompact` hook injects a next-step brief | avoids the model re-deriving dropped context over later turns | session, hooks |

## 2. Output-side: what the model writes

| # | Technique | Mechanism | Reported effect | skill |
|---|-----------|-----------|-----------------|-------|
| 21 | Terse response style | Drop articles/filler/hedging, keep technical substance | 69 -> 19 tokens on sample answer | speak |
| 22 | Explicit length caps | max_tokens + "answer in <= N bullets" | 50-80% output cut on structured tasks | prompt, api |
| 23 | Structured output / JSON schema | Forces fields, kills prose | shorter, predictable | api |
| 24 | Thinking budget control | Thinking billed as output; /effort (adaptive-reasoning models ignore MAX_THINKING_TOKENS) | 50-75% thinking-token cut reported | model, /penny-setup |
| 25 | No restated diffs / no narration | Do not echo code just written | removes duplicate payloads | speak |
| 26 | Bounded subagent return contract | "return max 15 bullets, file:line only" | verbose work stays out of main context | delegate |

## 3. Routing and orchestration

| # | Technique | Mechanism | Reported effect | skill |
|---|-----------|-----------|-----------------|-------|
| 27 | Model tiering | Haiku for mechanical, Sonnet default, Opus for hard reasoning | "Opus on everything" = top cost habit | model |
| 28 | Subagent isolation | Verbose output stays in subagent context, summary returns | 40-70% on focused tasks | delegate |
| 29 | Do not over-spawn | Subagent overhead beats savings on small tasks | wasteful under ~3-4 large files | delegate |
| 30 | Agent teams cost | Each teammate = own context window; ~7x tokens in plan mode | keep teams small/short | delegate |
| 31 | Plan mode first | Read-only exploration, approval before edits | avoids expensive rework | session |
| 32 | Deterministic tooling first | Linters/tests/formatters answer before any inference | zero-token answers | hooks |
| 33 | Batch API | Offline batching | 50% discount | api |
| 34 | Semantic / response cache | Match paraphrased repeat queries | eliminates 30-70% redundant calls | api |
| 35 | Scheduled task hygiene | Each /loop tick resends full context | fewer, longer intervals | session |
| 36 | Cross-session messages / goal check-ins | Idle turns resend full context | crossSessionInbound=hold, GOAL_CHECKIN_MINUTES=0 | /penny-setup |

## 4. Measurement

| # | Technique | Mechanism | skill |
|---|-----------|-----------|-------|
| 37 | /usage, /context, /insights | Built-in attribution: skills, subagents, plugins, MCP servers; behavior flags | bench |
| 38 | Session JSONL accounting | Parse ~/.claude/projects/*/*.jsonl usage fields | bench |
| 39 | A/B counterfactual | Same task, config A vs B, compare effective input tokens | bench |
| 40 | OpenTelemetry export | Per-user token/cost metrics to your stack | api |
| 49 | Native prompt-cache diagnostics | `/cost`: hit ratio, misses, re-cached tokens, warm/cold, likely cause of last miss (Claude Code 2.1.251+ / 2.1.260+) | bench, session |
| 50 | Live statusline token readout | `current_usage` + `prompt_cache` objects | bench |
| 51 | Golden-set regression | Replay a fixed prompt set after each config change, diff the output — catches quality drift token metrics miss | bench |
| 52 | Plugin context-cost transparency | `/plugin browse` shows per-turn and per-invocation token estimate before install | tools, audit |

## Sources
- https://code.claude.com/docs/en/costs
- https://composio.dev/content/ways-to-cut-token-consumption-in-claude-code
- https://www.mindstudio.ai/blog/reduce-token-usage-ai-agents-mcp-optimization
- https://www.mindstudio.ai/blog/token-reduction-strategies-ai-agents-cut-costs
- https://www.stackone.com/blog/mcp-token-optimization/
- https://www.atlassian.com/blog/development/mcp-compression-preventing-tool-bloat-in-ai-agents
- https://layered.dev/mcp-tool-schema-bloat-the-hidden-token-tax-and-how-to-fix-it/
- https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- https://mem0.ai/blog/the-2026-token-optimization-playbook-cut-ai-agent-memory-costs-3%E2%80%934x
- https://www.getmaxim.ai/articles/context-engineering-for-ai-agents-production-optimization-strategies/
- https://www.truefoundry.com/blog/context-engineering-gateway-session-management
- https://www.qt.io/software-insights/how-to-reduce-ai-token-usage-in-enterprise-agentic-development-workflows
- https://www.sitepoint.com/prompt-compression-cache-tuning-llm-api-costs/
- https://atlan.com/know/ai-agent/llm-cost-optimization-strategies/
- https://www.newsletter.swirlai.com/p/agent-skills-progressive-disclosure
- https://arxiv.org/abs/2606.17016 (TokenPilot)
- https://arxiv.org/pdf/2605.04107 (TSCG tool-schema compilation)
- https://particula.tech/blog/semantic-code-search-vs-grep-coding-agents
- https://www.anthropic.com/engineering/advanced-tool-use (Tool Search Tool, defer_loading)
- https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool
- https://www.anthropic.com/engineering/code-execution-with-mcp
- https://github.com/modelcontextprotocol/modelcontextprotocol/issues/1576 (SEP-1576: schema redundancy)
- https://github.com/toon-format/toon
- https://arxiv.org/abs/2603.03306 (TOON vs JSON benchmark)
- https://www.apollographql.com/blog/building-mcp-tools-with-graphql-a-better-way-to-connect-llms-to-your-api
- https://grafbase.com/blog/managing-mcp-context-graphql (search + introspect + execute)
- https://www.microsoft.com/en-us/research/project/llmlingua/
- https://arxiv.org/pdf/2310.06839 (LongLLMLingua)
- https://code.claude.com/docs/en/prompt-caching
- https://claude.com/blog/how-to-configure-hooks
- https://code.claude.com/docs/en/hooks
- https://github.com/anthropics/claude-code/issues/29455 (.claudeignore feature request)
- https://github.com/anthropics/claude-code/issues/36163 (.claudeignore unreliable)
- https://arxiv.org/abs/2601.20404 (AGENTS.md efficiency study)
