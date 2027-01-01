# Command search reads the window once for its whole list

- Status: kept (compared with upstream main d01525653)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: temporary
- Remove when: upstream reads the window once for command search's list
- Forwarded: no
- Present in the tree: `tests/browser/fork_command-search-one-reading.test.tsx`

## What

Command search (Cmd-K) answers an arrow key, a pointer move and a typed letter at once with many cards open. `windowCommandRefusals` in shellCommands.ts reads the window's facts once and answers every command of a list from that reading; command search and the `infinitary-axi window commands` list use it. `windowCommandRefusal`, for one command, goes through it too.

## Why

Each draw of the list asked `windowCommandRefusal` for every command, and each ask read the window again, a few dozen searches of the whole document. With 213 open cards, 44 projects and 600 open tasks in the browser test layer, one arrow key searched the document 9,185 times and took 222 ms to paint; with one reading it searches 65 times and takes 14 ms. A pointer move onto another row went from 194 to 13 ms, a typed letter from 100 to 24 ms, and opening from 587 to 108 ms. The list was not fetched again: the home was asked for the cards' places once.

## Where it lives

src/renderer/src/app/shellCommands.ts (`windowCommandRefusals`), src/renderer/src/app/CommandSearch.tsx, tests/browser/fork_command-search-one-reading.test.tsx, release-notes/changes/command-search-one-reading.json

## Checked against upstream

Upstream main d01525653 has the same loop: its `windowCommandRefusal` calls `windowFacts` for each command, and its CommandSearch.tsx asks it for every row.

## For the merge

Keep until upstream reads the window once itself. In CommandSearch.tsx the change is the one argument to `commandRows`; in shellCommands.ts it is the function after `windowCommandRefusal` and the list in `answerWindowRun`.
