# A phone card draws within an iPhone's main-thread stack

- Status: partly superseded by upstream ae4ad29afe (alpha.277): upstream replaced the two `AnyView` calls with named sections, so the fork keeps only the test and its docs line
- Commits: `39af6045b`
- Upstream change: `ae4ad29afe` (PhoneCardSections.swift; PhoneCardPane.swift lines ~332-333)
- Present in the tree: `ios/Infinitary/InfinitaryTests/PhoneCardStackTests.swift` `release-notes/changes/phone-card-fits-iphone-stack.json`

## What

Before upstream ae4ad29afe, `PhoneCardPane` boxed its face and its back in `AnyView` before the pane's own modifiers; the named sections now replace those calls. Each modifier in that chain keeps a copy of the view it wraps on the main thread's stack, and there are about fifty, so a side held in line filled an iPhone's 1008K before the first card drew.

## Why

A Release alpha built from the fork's main closed at every launch on an iPhone 17 Pro Max. Reading a card aloud had added two modifiers and a larger side to a chain that already used nearly all of that stack in upstream's v0.8.20.

## Where it lives

ios/Infinitary/InfinitaryTests/PhoneCardStackTests.swift, docs/ios.md ("Disposable verification"), release-notes/changes/phone-card-fits-iphone-stack.json. The fork's `AnyView` calls in `PhoneCardPane.body` are gone with upstream's named sections in PhoneCardSections.swift.

## Checked against upstream

Release builds in an iPhone 17 Pro Max simulator on iOS 27.2, opened on the sample's first card. The second column is the main-thread stack in use with the simulator's own 8176K, the third what happens with an iPhone's 1008K.

| Version | Used | With 1008K |
| --- | --- | --- |
| Upstream v0.8.20 205dcebba | 1008K | opens, under 16K to spare |
| Upstream main 8bc38014d | 1056K | closes after about 2 seconds |
| The fork before this change | 1088K | closes after about 2 seconds |
| The fork with this change | 800K | opens |

Upstream main has the same chain with two more modifiers, and no box around either side.

## For the merge

Upstream's named sections (ae4ad29afe) replace the fork's two `AnyView` calls, so keep upstream's and leave the test, which reads the stack whatever the code looks like. Restore the boxing only if the chain grows back past an iPhone's main-thread stack.
