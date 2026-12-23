# Hat shapes as pane selectors

- Status: kept
- Commits: see `git log -- src/shared/paneShapes.ts`
- Upstream change: none
- Present in the tree: `src/shared/paneShapes.ts` `src/renderer/src/hats/paneSwap.ts` `src/renderer/src/hats/paneSwapRun.ts` `src/renderer/src/hats/hatShapes.tsx` `src/renderer/src/hats/hatFit.ts` `talon/infinitary_pane_shapes.talon` `talon/infinitary_pane_shapes.py` `docs/hats.md` `tests/browser/pane-shapes.test.ts` `tests/browser/pane-shapes-whole.test.tsx` `tests/pane-shapes-talon.test.ts`

## What

Hat shapes for panes (Settings → Keyboard → Cursorless, on by default) gives the Activity, Automation and Inference use side panels a hat shape each, fox, curve and bolt, and every other word the plain hat. `hats.swap-activity`, `hats.swap-automation` and `hats.swap-inference-use`, and the door request `infinitary.swapPaneHats`, swap the plain hat between the card area and a pane, each word keeping its letter and colour. Shapes are SVG outlines drawn whole, and a hat that would cover another hat, other text or the window's edge goes bare.

## Why

A person who works by voice can name a panel by saying its hat shape, as they name a word by its hat.

## Where it lives

src/shared/paneShapes.ts, src/shared/hats.ts (`paneShapes`, `hatBox`, `SHAPED_HAT_ROOM`), src/renderer/src/hats (hatAllocator.ts, HatsOverlay.tsx, hatFit.ts, hatShapes.tsx, paneSwap.ts, paneSwapRun.ts, hats.css), the `allowStyle` option in the vendored src/renderer/src/cursorless/lib-engine/util/allocateHats/allocateHats.ts, src/shared/hatsCommands.ts, src/renderer/src/commandServer/runRequest.ts, talon/, docs/hats.md, docs/talon-door.md, docs/keyboard.md.

## Checked against upstream

Upstream has no Cursorless support of any kind, so nothing here has an upstream counterpart.

## For the merge

Keep. The only edit inside the vendored engine is the six-line `allowStyle` option; keep it when the engine is refreshed. The words are English only and listed in `.capabilities/english-only/messages.txt`. The Inference use pane has the id `claude-use`, the captain's own panel, which is absent where it is not installed and then refuses in words.
