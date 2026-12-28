# A phone card draws within an iPhone's main-thread stack

- Status: kept (compared with upstream main 8bc38014d and release v0.8.20 205dcebba)
- Commits: `39af6045b` `2b1faeae2`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `ios/Infinitary/InfinitaryApp/PhoneCards.swift` `ios/Infinitary/InfinitaryTests/PhoneCardStackTests.swift` `release-notes/changes/phone-card-fits-iphone-stack.json`

## What

`PhoneCardPane` boxes its face and its back in `AnyView` before the pane's own modifiers. Each modifier in that chain keeps a copy of the view it wraps on the main thread's stack, and there are about fifty, so a side held in line filled an iPhone's 1008K before the first card drew.

## Why

A Release alpha built from the fork's main closed at every launch on an iPhone 17 Pro Max. Reading a card aloud had added two modifiers and a larger side to a chain that already used nearly all of that stack in upstream's v0.8.20.

## Where it lives

ios/Infinitary/InfinitaryApp/PhoneCards.swift (the two `AnyView` calls in `PhoneCardPane.body`), ios/Infinitary/InfinitaryTests/PhoneCardStackTests.swift, docs/ios.md ("Disposable verification"), release-notes/changes/phone-card-fits-iphone-stack.json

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

Keep the two `AnyView` calls while the pane's body is one long chain. If upstream splits the chain or boxes its sides itself, keep upstream's and leave the test, which reads the stack whatever the code looks like.
