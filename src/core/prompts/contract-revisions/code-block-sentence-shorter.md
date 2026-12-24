# Shorten the code block sentence under the crewmate budget

The largest crewmate reading was 33,809 tokens against its 33,792 budget after the merge brought main in.
The fork's code block sentence in the card authoring text is shortened to a code block that names its language, without the rationale clause that followed it, and the reading now passes the budget.
Neither budget changes, and no protected sentence does.

What moved, and the one home of the rule:

- The code block rule stays in the card authoring text, read by the crewmate and the figures guide, where it was.

## Marked list (`node scripts/served-sentences.ts`)

Crewmate and figures:

1. prompt, figures guide
   - Before: "A block of code is <pre><code class="language-ts">, naming its language (ts, tsx, js, jsx, py, json, css, html, sh, yaml, go or rs); with no language class it gets no code scopes (functions, classes and the like, which a person names by voice)."
   - After: "A code block is <pre><code class="language-ts">, naming its language (ts, tsx, js, jsx, py, json, css, html, sh, yaml, go or rs); without one it gets no code scopes."
   - Mark: kept in meaning; "a block of code" reads as "a code block", and the reason for no code scopes is dropped because it explains the rule rather than stating it.
