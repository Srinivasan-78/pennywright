# Screens

Product screens: dashboards, tables, charts, forms, and the states they pass
through.

## Every state

Design all of these before calling a component done. The full, happy one is the one
users see least.

| State | Must answer |
|-------|-------------|
| Empty, first time | what will appear, how to start |
| Empty, no results | what was searched, how to widen it |
| Loading | that it is working, and roughly the shape to come |
| Partial | what arrived, what did not |
| Error | what failed, what is safe, what to do |
| Offline or stale | how old this is |
| No permission | who can grant it |
| Too much | 10,000 rows, an 80-character name, a missing photo |
| Success | what changed, how to undo |

Loading: nothing under 300 ms; a skeleton of the real shape to about 3 s; then words
and progress. Keep old data on screen while refreshing. A skeleton that does not
match what arrives is worse than blank, since everything jumps.

Saving: show the result at once when failure is rare and reversible. Wait for
confirmation when money or people are involved.

Prefer **undo** to "are you sure?". People stop reading confirmations by the third.

## Dashboards

Begin with the question, not the widgets: *who opens this, how often, and what do
they do next?*

1. One answer at the top: is everything all right?
2. Then what needs action, as a list with actions.
3. Then trends, for explanation.
4. Detail on request.

A number alone means nothing. Give it a comparison: last week, the target, normal.
Show direction, and say whether up is good. Cut any tile that nobody would act on.

The stock arrangement (dark sidebar, four tiles, line chart, activity feed) is right
for some products. Use it because the work has that shape.

## Charts

| Question | Chart |
|----------|-------|
| Over time | line; bars for few points |
| Compare items | horizontal bars, sorted |
| Part of whole | stacked bar; pie only for two or three parts |
| Relationship | scatter |
| Spread | histogram, box |
| Exact values | a table |
| One number | the number |

- Title states the finding: "Refunds doubled in March".
- Bars start at zero. Lines need not, if labelled.
- Label lines directly instead of using a legend.
- Up to about six colors, also told apart by shape, dash or label.
- Grey for context, one color for the point.
- No 3D, no second y-axis, no gradient fills.
- Provide the numbers in text or a table for screen readers.

## Tables

- Text left, numbers right with tabular figures, headings aligned with their column.
- First column identifies the row and stays fixed; the header stays visible.
- Show the units once, in the header.
- Row actions are visible, or in one menu, not only on hover.
- Show sort, filters and "1 to 50 of 1,240". Keep them in the URL.
- Bulk selection says what it covers: this page, or all 1,240.
- Choose columns by what people compare. ID, Status, Created, Actions is what a
  database has, rarely what a person needs.

## Forms

- Ask for less. Each field needs a reason to exist today.
- One column, labels above, in the order people think.
- Mark optional fields, when most are required.
- Field width hints at the answer's length.
- Use good defaults, never for consent.
- Two to five choices: radio buttons. More: a select. Many: searchable.
- Split long forms by topic, show progress, save as they go.
- Never lose what was typed: not on error, back, or timeout.

## Settings

Group by task, not by system. Changes apply at once or with one Save, never a
mixture. Say what each does in the user's terms. Dangerous ones sit apart, at the
end.

## Sample data

Realistic, varied, and plainly sample: long names, accents, zeros, negatives, old
dates, one absurdly large value. Identical placeholder rows hide layout bugs, and
invented metrics get mistaken for real ones.
