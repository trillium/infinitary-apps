# A card body laid out as a pannable canvas in the card frame

- Status: kept (compared with upstream main 9d6fd513b and release v0.8.18 3941e74d6)
- Commits: `eccc85f36`
- Upstream change: none
- Present in the tree: `src/shared/plugins/canvas.ts` `tests/browser/card-canvas-layout.test.ts`

## What

The card frame can lay a stamped body out at its desktop width, with words at 340 points and pictures at their own size. An overview map shows the view and jumps on a tap; arrows, +, -, 0, F and Escape pan and zoom. A host that grows the frame to the whole canvas tells it what is in view and takes its move requests, so the phone's own pinch works. No screen opens a canvas yet; a card is laid out as before until a later change adds the phones' picture tap.

## Why

A card body with a large picture or a long diagram could not be read at the desktop width the card frame gave it, and the person had no way to pan or zoom inside the card.

## Where it lives

src/shared/plugins (canvas.ts, frameCanvasScript.ts, frameScript.ts, framePictureScript.ts, bridge.ts), src/renderer/src/cards/prototypeSrcdoc.ts, docs/card-authoring.md, docs/keyboard.md, tests/browser/card-canvas-layout.test.ts.

## Checked against upstream

Upstream main 9d6fd513b has no canvas.ts or frameCanvasScript.ts, and its card frame scripts have no pan, zoom or overview map.

## For the merge

Keep. Upstream has changed these files since 7fdd090c2 where this commit also edits them; keep both sides' additions in each:
- src/shared/plugins/frameScript.ts and bridge.ts: this commit's canvas hooks sit beside upstream's card frame and plugin bridge edits.
- src/renderer/src/cards/prototypeSrcdoc.ts and src/shared/plugins/framePictureScript.ts: this commit's canvas changes and upstream's edits to the same frame text.
- docs/card-authoring.md (13 upstream commits): keep the canvas section beside upstream's new text.
