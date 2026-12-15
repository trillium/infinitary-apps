# infinitary-axi window run and the spare command process

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `92a86ab12` `3a70dcbb0` `51cf7f4a3` `22148dd54` `96f7c88fd` `b7c95c17f` `f24ec0359` `38b0eeb37` `9a9358ab8` `7d514344e` `edd50ac75` `772596a7a` `b527f9c17` `73df44cb6` `08d252b4a` `bc7a3241c` `f3b496b95` `a26fd6d15` `29deb083b` `119f74b74` `61fcc195c` `947cf2d1c`
- Upstream change: none

## What

infinitary-axi window run runs the window's navigate and view commands from outside the window and answers ran false when the run itself refuses; it refuses the navigate commands that change saved or running state, browser control and saving a picture; --front brings the window forward through a spare command process the captain's door starts once the command has answered. On a computer whose window controls another first mate, the window's own door (`<data folder>/local-door`) answers `window run` for this computer from the window itself, with no trip to that first mate, and relays every other verb, `mcp-call` included, to the first mate over the window's connection as the captain at this computer; it refuses the crew's programs and obeys the first mate's command switch.

## Why

A crewmate or script needs to drive the window's own commands without the captain's hands, and must never change saved or running state through it.

## Where it lives

src/main/windowRuns.ts, src/main/windowDoor.ts, src/core/axi/commandRelay.ts, src/main/shellWindowRuns.ts, src/shared/windowRun.ts, src/core/windowRunChannels.ts, src/core/axi/cardWords.ts, tests/e2e/window-run-from-outside.spec.ts, docs/axi-commands.md

## Checked against upstream

git grep for windowRun and 'infinitary-axi window' over upstream main finds only an unrelated test. Upstream's axi commits since the sync point are 0e7363d73, 5c1f0784f, a50137c8f, 4d03c5a9e and 0c5730612; they add and fix other commands and do not add a window run.

## For the merge

Keep. Upstream's new axi commands may need the window-run refusal list updated.
