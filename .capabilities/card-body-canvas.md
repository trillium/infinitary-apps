# A card body laid out as a pannable canvas in the card frame

- Status: kept (compared with upstream main a5f3b9c006 and release v0.8.19 ac237236f)
- Commits: `eccc85f36` `941f7906c` `3d2948ffa`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/shared/plugins/canvas.ts` `tests/browser/card-canvas-layout.test.ts`

## What

The card frame can lay a stamped body out at its desktop width, with words at 340 points and pictures at their own size. The bridge sets the canvas up before it gives any picture a keyboard stop, so a canvas's pictures take none wherever the host's keys message lands against the page's load. An overview map shows the view and jumps on a tap; arrows, +, -, 0, F and Escape pan and zoom. A host that grows the frame to the whole canvas tells it what is in view and takes its move requests, so the phone's own pinch works. On iPhone, iPad and Android a tap on a picture in a card's body opens the canvas at that picture in a full-screen cover, locked and showing the card's answers, and Done returns the card to the block the canvas rested on. A diagram, a recording, a sent picture and a past card's thumbnail keep the picture viewer. The switch Open card pictures on the canvas (`PhoneCardCanvas`, under Settings, Appearance, on by default, kept on the device) turns that tap back into the picture viewer at once.

## Why

A card body with a large picture or a long diagram could not be read at the desktop width the card frame gave it, and the person had no way to pan or zoom inside the card.

## Where it lives

src/shared/plugins (canvas.ts, frameCanvasScript.ts, frameScript.ts, framePictureScript.ts, bridge.ts), src/renderer/src/cards/prototypeSrcdoc.ts, docs/card-authoring.md, docs/keyboard.md, tests/browser/card-canvas-layout.test.ts, and the phones' cover in ios/Infinitary/InfinitaryApp (CardWebView.swift, CardMediaView.swift, PhoneCardPane.swift) and android/app/src/main/kotlin/com/getinfinitary/app (CardCanvas.kt, CardBody.kt, CardDiagram.kt, HomeScreen.kt, fork_CardCanvasSwitch.kt), with the switch in fork_PhoneCardCanvas in both kits and its iPhone row in ios/Infinitary/InfinitaryApp/fork_PhoneDeviceSwitchRow.swift.

## Checked against upstream

Upstream main a5f3b9c006 has no canvas.ts or frameCanvasScript.ts, and its card frame scripts have no pan, zoom or overview map.

## For the merge

Keep. Upstream has changed these files since 7fdd090c2 where this commit also edits them; keep both sides' additions in each:
- src/shared/plugins/frameScript.ts and bridge.ts: this commit's canvas hooks sit beside upstream's card frame and plugin bridge edits.
- src/renderer/src/cards/prototypeSrcdoc.ts and src/shared/plugins/framePictureScript.ts: this commit's canvas changes and upstream's edits to the same frame text. Upstream's `CARD_TABLE_STYLE` (fb0f08da4) scrolls a table inside its own box with a caption as wide as that box; on a canvas the page pans, so `CARD_CANVAS_STYLE` takes both back, or a narrow table stretches to the phone's width.
- docs/card-authoring.md (13 upstream commits): keep the canvas section beside upstream's new text.
