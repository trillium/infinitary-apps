# The phone's Home draws within an iPhone's main-thread stack

- Status: partly superseded (compared with upstream release v0.8.24 4bba6f4b7)
- Commits: `39af6045b` `b59065a4e` `93a43cd33`
- Upstream change: `ae4ad29af`
- Lifetime: permanent
- Remove when: the fork adds nothing to the phone's workspace
- Forwarded: no
- Present in the tree: `ios/Infinitary/InfinitaryApp/fork_PhoneWorkspaceSignals.swift` `ios/Infinitary/InfinitaryTests/PhoneCardStackTests.swift` `release-notes/changes/phone-card-fits-iphone-stack.json`

## What

`phoneWorkspaceSignals` holds everything the fork adds to the phone's whole workspace (the hats, the front card the computer's screens hear of, the first mate's window commands) in one modifier of its own, `PhoneWorkspaceSignals`, and boxes the workspace's tabs in `AnyView` with it. `PhoneWorkspace.body` stands under everything Home first draws, and each of its modifiers keeps a copy of the view it wraps on the main thread's stack. The tabs are about 14 KB, so boxed they cost each later modifier a pointer.

`PhoneCardStackTests` draws the sample's first card in the shipped workspace and reads the deepest use against an iPhone's 1008K.

The fork's first fix boxed the card's two sides in `PhoneCardPane.body`. Upstream's ae4ad29af, in v0.8.21, made each section of the card a named view, which replaces those boxes; they left the tree with the v0.8.24 merge.

## Why

A Release alpha built from the fork's main closed at every launch on an iPhone 17 Pro Max, before the first fix. After the v0.8.24 merge the fork's own modifiers on the workspace took the Debug build the phone checks run to the end of that stack, so the checks' app closed as Home drew and the rest part failed on every branch.

## Where it lives

ios/Infinitary/InfinitaryApp/fork_PhoneWorkspaceSignals.swift, one line of `PhoneWorkspace.body` (PhoneWorkspace.swift), ios/Infinitary/InfinitaryTests/PhoneCardStackTests.swift, docs/ios.md ("The main thread's stack", "Disposable verification"), scripts/fork_phone-part-owners.ts

## Checked against upstream

The main-thread stack in use once the sample's first card shows on Home, in an iPhone 16 and an iPad Pro 11-inch (M4) simulator on iOS 27.0, both devices alike.

| Version | Debug | Release |
| --- | --- | --- |
| The fork on v0.8.24 before this change | 1008K, all of it | 928K |
| The fork on v0.8.24 with this change | 480K | 432K |

With the fork's modifiers named and not boxed, the Debug build took 960K.

## For the merge

Keep `.phoneWorkspaceSignals(...)` on `PhoneWorkspace.body`, as near `workspaceTabs` as it stands, since only the modifiers after it copy the box. Put anything new the fork needs of the workspace in `PhoneWorkspaceSignals`. If upstream gives the workspace's tabs a named view of their own, drop the `AnyView` and keep the modifier. Keep the test, which reads the stack whatever the code looks like.
