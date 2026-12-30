# Shorten the code block sentence under the crewmate budget

The largest crewmate reading was 33,811 tokens against its 33,792 budget once the fork's main was merged in.
The fork's code block sentence in the card authoring text is shortened: it keeps its rule, that a block names its language and a block with no language class gets no code scopes, and drops the parenthesised rationale.
The reading now passes the budget.
Neither budget changes, and no protected sentence does.

What moved, and the one home of the rule:

- The code block rule stays in the card authoring text, read by the crewmate and the figures guide, where it was.

## Marked list (`node scripts/served-sentences.ts`)

Crewmate and figures:

1. prompt, figures guide
   - Before: "A block of code is <pre><code class="language-ts">, naming its language (ts, tsx, js, jsx, py, json, css, html, sh, yaml, go or rs); a block with no language class gets no code scopes (the function, class and similar targets a person can name by voice)."
   - After: "A block of code is <pre><code class="language-ts">, naming its language (ts, tsx, js, jsx, py, json, css, html, sh, yaml, go or rs); without one it gets no code scopes."
   - Mark: kept in meaning; "a block with no language class" is "without one", and the parenthesised rationale is dropped because it explains the rule rather than stating it.
