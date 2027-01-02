# A program guides the card on a phone, and sizes it or opens its pictures on any screen

- Status: kept (upstream has no connector, screens or moves)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/shared/fork_screenView.ts` `src/renderer/src/app/fork_shownCardView.ts` `src/renderer/src/app/stage/fork_useShownCardView.ts` `src/renderer/src/cards/fork_numberedPictures.ts` `src/shared/contract-changes/screen-view.md` `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/fork_PhoneScreenMoves.swift` `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/fork_PhoneScreenView.swift` `ios/Infinitary/InfinitaryApp/fork_PhoneCardViewing.swift` `ios/Infinitary/InfinitaryApp/fork_PhoneSteerDraft.swift`

## What

Each window, web view page, iPhone and iPad says how it views its front card: maximized or not, and the picture, diagram, recording, log, part or file open over it. `show` takes `maximized` and `picture` (a picture's number in the body, or null to close what is open), for that visit only and never the size the person keeps; `infinitary-axi screen show` takes `--maximize`, `--restore`, `--picture` and `--close-picture`. An iPhone or iPad also says how far down the card is and answers the moves of screen-moves.md: `show` without a pin, and `scroll` to a fraction, the top or the end. The switch Let programs move what your screens show covers it all. The `screen-view` contract change carries the new fields.

## Why

The captain wanted the phone to be a side viewer a program guides, and every screen to say whether its card is maximized, how far down it is and whether a picture is open.

## Where it lives

src/shared/fork_screenView.ts, src/shared/fork_screenMoves.ts, src/shared/screens.ts, src/core/devices/screens.ts, src/core/windowRunChannels.ts, src/core/connector/fork_screenMovesTool.ts, src/core/connector/screensTool.ts, src/core/connector/connectorTools.ts (show_card asks a phone again for a card it names already), src/core/axi/fork_screenCommands.ts, src/renderer/src/app/fork_screenMoves.ts, src/renderer/src/app/fork_screenPlace.ts, src/renderer/src/cards/fork_heldPoint.ts (a program's point kept while the words reflow; keepMagazinePlace yields to it), src/renderer/src/app/screenReport.ts, src/renderer/src/app/fork_shownCardView.ts, src/renderer/src/app/stage/fork_useShownCardView.ts, src/renderer/src/app/stage/CardLayer.tsx (small hooks: a program's size ask, the viewer's shown picture and the open part's state), src/renderer/src/plugins/frames/frameController.ts (the picture ask beside the reveal), src/shared/plugins/framePictureScript.ts and frameScript.ts (a picture's number; both are in the frame script's pinned hash), ios/Infinitary/InfinitaryKit (PhoneScreens.swift, fork_PhoneScreenMoves.swift, fork_PhoneScreenView.swift, fork_PhoneWindowRuns.swift), ios/Infinitary/InfinitaryApp (fork_PhoneCardViewing.swift, fork_PhoneRunBridge.swift and fork_PhoneWorkspaceSignals.swift (a card a program brings forward clears Home as a call's voice does), fork_PhoneSteerDraft.swift (a task's unsent steer, kept as a program's card closes its record), CardWebView.swift, PhoneCardPane.swift, PhoneWorkspace.swift, PhoneTaskRecord.swift, PhoneCardSize.swift), ios/Infinitary/CardRuntime/cardHost.ts, tests/e2e/fork_screen-moves.spec.ts, ios/Infinitary/InfinitaryUITests/PhoneJourney+Screens.swift, docs/screens.md, docs/ios.md

## Checked against upstream

Upstream has no connector, screens or web view, so nothing there replaces it.

## For the merge

Keep. It rides on connector-screens.md, screen-moves.md and axi-window-run.md. CardLayer.tsx, frameController.ts and the phone's upstream files keep upstream's own layout with the fork's hooks added in place; the bulk of the fork's code is in its own files, so a merge re-adds the hooks to upstream's version.
