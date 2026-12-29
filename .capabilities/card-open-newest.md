# Open the newest card with infinitary-axi card open --newest

- Status: kept (compared with upstream main efe71e5cf)
- Commits: `c780ed8bf` `16560c8f7`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/axi/windowProgramCommands.ts` `src/core/axi/windowCommand.test.ts` `tests/e2e/window-run-from-outside.spec.ts`

## What

`infinitary-axi card open --newest` opens the card created last among those on the stack or put aside, after bringing the screen's window to the front. It reads the open cards and their places, picks the newest by its creation time, passing over a card waiting off the stack, a row inside an automation card and an ended card, which the window cannot go to, and runs `cards.go-to` on it through `inf:window:run` with the window brought forward, as `window run cards.go-to --target <id> --front` does. `--on` names the screen as `window run` does; the default is the window of the computer the command runs on, so on a computer whose window controls a first mate elsewhere, the window's own door relays the card reads and answers the run itself, opening the card in that computer's window. No card to open answers `opened: nothing` with exit 0 and asks no window.

`card list` prints each card's creation time in a `created` column by default; upstream's optional `age` field held the same ISO time under another name and is gone.

## Why

The captain asked for one command that opens the most recently created card, for example from the MacBook. Before it, `card list` showed no creation time by default, and opening a card from outside took its id in `window run cards.go-to --target <id> --front`.

## Where it lives

src/core/axi/windowProgramCommands.ts (`cardOpen`, `cardOpenFlags`, `newestOpenable`), src/core/axi/windowCommand.test.ts, tests/e2e/window-run-from-outside.spec.ts, docs/axi-commands.md, release-notes/changes/card-open-newest.json

It also edits a file shared with upstream: src/core/axi/captainCommands.ts (the card command's verb list, usage, description and flags, the hook that runs `card open`, and the `created` column in place of `age`).

## Checked against upstream

Upstream main efe71e5cf's card command takes list, show, thread, act, reply, close, aside and forward, and no open; its card list keeps the creation time only as the optional `age` field. Upstream has no window run, which `card open` rides on (axi-window-run.md).

## For the merge

In captainCommands.ts keep `open` in the card verbs, `--newest` and `--on` in its flags, the `forkCommands.cardOpenFlags` call before the first read and the `forkCommands.cardOpen` hook after the places read. Where upstream edits card list's rows, keep `created` in the default fields; if upstream renames or shows `age` itself, keep one column under the name `created`.
