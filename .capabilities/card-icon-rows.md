# A row of four marks that says what kind of card a card is

- Status: kept (compared with upstream release v0.8.24 4bba6f4b7)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream gives cards a sign of their kind
- Forwarded: no
- Present in the tree: `.claude/skills/infinitary-design/components/cards/fork_CardIconRows.prompt.md` `.claude/skills/infinitary-design/components/cards/fork_card-icon-rows.card.html`

## What

The design skill names twelve kinds of card and, for each, the four Lucide marks that open it: the first says what the card is, the other three answer what that kind always raises, each in the color of its answer. One is the row for upstream posts that was already in use; eleven are new: needs your hands, needs your yes, broken, blocked, now live, review finding, proof missing, plan, deletes things, going public and secret leaked. A sheet beside the page holds every row drawn, ready to copy. Nothing in the app reads either file.

## Why

The captain asked for icons that say what an upstream card checked, then for other kinds of card where the same would work. The page keeps one icon to one meaning, so the signs stay learnable as kinds are added.

## Where it lives

.claude/skills/infinitary-design/components/cards/fork_CardIconRows.prompt.md (the rules and the table), .claude/skills/infinitary-design/components/cards/fork_card-icon-rows.card.html (the drawn rows), one line in the index of .claude/skills/infinitary-design/readme.md, release-notes/changes/card-icon-rows.json

## Checked against upstream

Release v0.8.24's design skill has no page on a card's kind, and its card authoring text asks for none.

## For the merge

Keep. Both files are the fork's own; readme.md takes one added line in its index.
