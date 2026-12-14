# Token bench results

One row per A/B run. One variable per row, or the row means nothing.

Fill `per-turn delta` (resolving `AGENT_KIT` per `skills/penny-miser/SKILL.md`
first; repo-only Codex must resolve `AGENT_KIT` in the same shell call before
running these commands) from
`node "$AGENT_KIT/scripts/miser-bench.mjs" compare <A> <B> --json` and record
`delta.perTurn.pct` (if it is `null`, record `N/A` and verify that run A logged
usage before drawing a conclusion — do not record `+0.0% noise`; for Codex
sessions, extract both sessions from
`node "$AGENT_KIT/scripts/miser-bench.mjs" report --codex --json`, calculate
each selected session's per-turn usage as
`(input + cacheRead + cacheWrite + output) / turns`, which is usage per counted
request since `turns` counts usage updates, and record
`100 × (B − A) / A`, or `N/A` when A is zero — `compare` reads Claude logs only), and answer
`task still passed` honestly — a change that saves 30% of the tokens and gets
the answer wrong is a loss, and this column is the only place that shows up.

| Date | Change (one variable) | Per-turn / per-request delta | Task still passed |
|------|-----------------------|----------------|-------------------|
| | | | |

## Notes

Anything the table cannot hold: which prompt you replayed, why a result looked
odd, what you reverted and when. A result you cannot reproduce in six months is
a result you will not trust in six months.
