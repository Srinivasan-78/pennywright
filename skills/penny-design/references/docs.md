# Developer-facing writing

READMEs, ADRs, API docs and error messages. The reader is a developer in a
hurry who did not choose to be here, which is the one fact that decides every
rule below. They are not reading for pleasure and they will not scroll twice.

## READMEs

**The first screen is ≤ 25 lines, and it shows a working example before any
explanation.**

Twenty-five lines is roughly what fits before a scroll. What goes in it, in
order: one sentence on what this is, the install command, and a complete
example someone can paste and run. Nothing else.

What does **not** go above that line, however tempting: badges beyond one or
two, a table of contents, the philosophy, the comparison table, the
contributing guide, the sponsor block. Each pushes the example below the fold,
and a reader who cannot see the thing working leaves.

The example must be complete and real. Imports included, no `...`, no
`<YOUR_KEY_HERE>` in the middle of a line that would not run anyway. A reader
tests your library by pasting that block, and an example that fails is worse
than no example, because now they think the library is broken rather than the
docs.

Below the first screen, order by how many readers need it: common usage, then
configuration, then the awkward cases, then internals.

## ADRs

**One page. Three headings: Context, Decision, Consequences.**

```
# NNNN — <the decision, as a statement>

## Context
What was true that forced a choice. Constraints, deadlines, what we already run.

## Decision
What we chose, and the options we rejected with one line each on why.

## Consequences
What this makes easy, what it makes hard, and what we will have to live with.
```

Numbered sequentially from the highest existing entry, never renumbered.

The rejected options are the valuable half. In two years nobody asks why you
chose Postgres; they ask whether you considered the thing they are now
proposing. An ADR without rejected options cannot answer that, so it gets
re-litigated from scratch.

Consequences are not a sales pitch. Write the costs down. An ADR listing only
benefits reads as advocacy, and the next reader discounts the whole thing.

One page because an ADR is read once, years later, by someone deciding whether
it still holds. Past a page they skim the headings and guess.

## API docs

Per function or endpoint, in this order: what it does in one line, the
parameters with their constraints, what it returns, what it throws, and one
example. Constraints are the part usually missing and the part always needed —
"a positive integer, max 1000" rather than "the limit".

Document the errors as carefully as the success case. A caller can read the
happy path off the type signature; they cannot guess that this throws on an
empty array.

## Error messages

**Say what happened, why, and what to do next.** All three, in that order.

| Bad | Good |
|-----|------|
| `Invalid configuration` | `config.port must be a number, got "8080" (a string). Remove the quotes in config.json line 12.` |
| `Request failed` | `Upload rejected: file is 24 MB, limit is 10 MB. Compress it or use the chunked endpoint.` |
| `Error: undefined` | `Cannot read settings: ~/.app/config.json does not exist. Run \`app init\` to create it.` |

The third part is what makes the difference, and it is the part almost always
left out. An error that states the problem accurately and offers no next step
still ends with the reader searching the web for your error string.

Include the actual value you received, not just the expected one. "Expected a
number" sends someone reading their own code; "expected a number, got
`"8080"`" tells them precisely what to fix.

Never put a stack trace in a message aimed at a user. Never put a secret, a
token or a full connection string in any message, since errors get pasted into
issue trackers.
