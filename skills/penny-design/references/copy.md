# Copy

Words are most of an interface. Write them first.

## The test

> **Could a competitor paste this sentence unchanged?** Then it says nothing. Add
> the fact that makes it yours, or cut it.

"Powerful tools for modern teams" fits anyone. "Closes your books in two days, not
nine" fits whoever can prove it.

## Never invent

No made-up figures, customers, quotes, ratings, awards or urgency. An invented
statistic in a mock-up tends to ship. Missing facts get a visible gap,
`[customer quote]`, and a line in your report. This overrides everything below.

## Interface words

| Element | Rule | Weak | Better |
|---------|------|------|--------|
| Button | verb and object | Submit | Send invoice |
| Destructive button | name the loss | Yes | Delete 3 files |
| Dialog title | the question | Are you sure? | Delete this project? |
| Error | what happened, what to do | Something went wrong | Card declined. Try another, or call your bank. |
| Empty | what goes here, how to start | No data | No invoices yet. Create one and it appears here. |
| Loading | what is happening, if over 2 s | Loading... | Matching 1,204 transactions |
| Success | what changed | Success! | Sent to ana@example.com |
| Link | where it goes | Learn more | See pricing |
| Hint | format or reason | Enter your phone | For delivery texts only |

One name per thing. If it is a "workspace" in the menu, it is never a "project" in
a dialog. Sentence case. Errors do not blame and do not apologise at length.

## Headlines

Say what it is and for whom, in words a customer uses. One idea, under ten words if
possible. The supporting line adds a fact instead of restating. Ideas that work:
the outcome with a number; the problem, named exactly; the plain description, when
the product is new; a claim someone could disagree with.

## Sounding like a person

Machine prose is recognised by pattern more than vocabulary:

| Pattern | Looks like | Do |
|---------|------------|-----|
| Contrast formula | "It's not just X, it's Y" | say Y |
| Reflexive triples | "fast, simple, and secure" | say the true one |
| Inflated stakes | "in today's fast-paced world" | start at sentence two |
| Announcing | "Here's what you need to know" | say it |
| Closing moral | "Because great work deserves great tools." | stop earlier |
| Staged fragments | "No setup. No fees. No hassle." | one sentence |
| Vague authority | "experts agree" | name them or cut |
| Trailing analysis | "..., highlighting the importance of" | cut the clause |
| Hedge stacks | "may potentially help to" | pick one |
| Word rotation | user, then customer, then client | repeat the word |
| Objects with feelings | "our platform believes" | "we believe" |
| Evenness | every sentence 18 words, each bullet bold-first | vary it |

Words that usually mark padding: seamless, leverage, unlock, elevate, empower,
robust, cutting-edge, effortless, streamline, revolutionise, delve, landscape,
journey, game-changing, next-generation, crucial, vibrant, testament. The fix is
not a synonym but the fact the word was standing in for.

Punctuation: go easy on dashes, colons, exclamation marks, bold and emoji. Two
dashes in a paragraph is already a tic. Headings have no full stop or emoji.

**Do not flatten what is alive.** Leave dialect, jokes, odd rhythms, strong
opinions, deliberate fragments, and anything the user wrote as a sample. Their
sample outranks this page.

## Voice

With samples, note before writing: sentence length, formality, contractions, humor,
how they address the reader, words they favor or avoid. Without any, choose three
adjectives and a "not": *direct, dry, kind; not chirpy*.

Voice stays constant and tone moves. A confirmation may be warm. A failed payment is
plain. Anything about money lost, health or security carries no jokes.

## Editing

1. **Cut** the opening sentence, if the second one stands alone. Then any sentence
   whose removal costs nothing.
2. **Concrete:** swap each abstraction for a number, name or example.
3. **Active:** say who does it.
4. **Aloud:** rewrite anything you would not say.
5. **Check facts,** names, links, and that each button matches what follows.

## Translation

Leave room for text **40% longer** than the English. German and Finnish run
longest; a button sized to "Save" clips at "Speichern", and a nav bar that fits
exactly in English wraps or truncates in half the languages you will ship. Test
the longest realistic string, not the average one.

**Use CSS logical properties, not physical ones.** `margin-inline-start`,
`padding-inline`, `inset-inline-end`, `border-inline-start` — never `left`,
`right`, `margin-left`. In Arabic and Hebrew the whole layout mirrors, and a
physical property does not: the gap that sat beside the icon ends up on the
wrong side of it. Convert properties according to their layout purpose, and
check LTR and RTL; keep physical positioning when it expresses a physical or
symmetric position. See `references/layout.md`.

**Render once with pseudo-localization before you believe it works.**
Pseudo-localize translation-catalog entries through the normal localization
path — `[Ŝàṽé Ĉĥàñĝéŝ……]` — leave hard-coded strings unchanged, and look at the
page. In one pass this shows you the clipped buttons, the hard-coded English, the strings concatenated in code, and the text baked into
images. All four are invisible while the only locale is English, and all four
are expensive once translators are waiting.

**Plurals go through ICU message format, never string concatenation.**
`{count, plural, one {# item} other {# items}}`, not `count + " item" + (count
=== 1 ? "" : "s")`. English has two plural forms; Polish has four and Arabic
six, so concatenation is not merely ugly, it cannot be made correct by a
translator. The same rule kills sentences assembled from fragments: word order
differs, and a translator handed half a sentence cannot fix it.

No text inside images. Format dates, numbers and money by locale. Avoid idioms.
