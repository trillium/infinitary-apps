# The phone's Conversation keeps its page when the computer leaves reach

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `d6ab769d0`
- Upstream change: none

## What

On the iPhone and iPad, the Conversation keeps the rounds it already read when the computer goes out of reach, and reads again once it is back. The message box keeps one Conversation reading for its whole life, and a tap on the strip starts it afresh in place (`PhoneConversationModel.startAfresh`, counted by `reading`); a read begun before that keeps nothing it read. The phone test of sent pictures keeps the setup that showed the problem: a card answered before the message, credited to it and to the oldest message.

## Why

The sheet read the model through closures built before the tap, so a model put in its place reached the sheet only at a later redraw, unread, and out of reach the sheet fell back to the last turn's two rounds.

## Where it lives

ios/Infinitary/InfinitaryApp/PhoneConversationSheet.swift and MessageComposer.swift, docs/ios.md ("Talk and tasks"), tests/helpers/phoneSentRows.ts

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 replace the model on each tap and key the sheet's read on `ObjectIdentifier(model)`; they have no `startAfresh`.

## For the merge

Keep unless upstream's sheet keeps its rounds out of reach itself. Through a conflict in PhoneConversationSheet.swift, keep the `reading` key and its guards; reply-card-tiles.md covers the reply tile credit in phoneSentRows.ts.
