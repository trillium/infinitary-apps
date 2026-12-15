# The phone's Conversation keeps its page when the computer leaves reach

- Status: kept (compared with upstream main 736d425cd and release v0.8.18 3941e74d6)
- Commits: `d6ab769d0`
- Upstream change: none

## What

On the iPhone and iPad, the message box keeps one `PhoneConversationModel` for its whole life, and a press on the strip starts it afresh in place (`startAfresh`) instead of putting a new model in its place. The model counts its readings (`reading`); a read begun for an earlier reading keeps nothing it read, and the sheet reads again when the count moves (the sheet's `ReadKey` carries `reading` in place of the model's identity). Out of reach, the sheet keeps the rounds it already read and reads again once the computer is back. The phone journey's sent-pictures setup again answers a card before the conversation message, credited to it and to the oldest message, the shape that showed the problem.

## Why

The sheet and a tile's way back read the model through closures the message box built before the press, so a replaced model reached the sheet only at a later redraw, unread; out of reach the Conversation then dropped to the last turn's two messages, with a sent picture shown as the words A picture, until the computer came back.

## Where it lives

ios/Infinitary/InfinitaryApp/PhoneConversationSheet.swift (`PhoneConversationModel.startAfresh`, `reading`, `ReadKey`), ios/Infinitary/InfinitaryApp/MessageComposer.swift, docs/ios.md ("Talk and tasks"), and tests/helpers/phoneSentRows.ts

## Checked against upstream

Upstream main 736d425cd and v0.8.18 still replace the model on a press (`conversation = PhoneConversationModel()` in MessageComposer.swift) and key the sheet's read on `ObjectIdentifier(model)`, and have no `startAfresh`. The setup that showed the drop answers a card credited by the fork's reply tiles (reply-card-tiles.md), which upstream does not have, so upstream may never meet it. Upstream's one commit since the recorded sync point in these files, 5c7f99be6 (stop the app closing while a chosen library photo loads), edits MessageComposer.swift's photo picking, not the Conversation's opening.

## For the merge

Keep unless upstream's sheet keeps its rounds out of reach itself. MessageComposer.swift keeps 5c7f99be6's photo picking beside the press's `conversation.startAfresh()`, and PhoneConversationSheet.swift keeps the `reading` key and its guards. The tiled card in tests/helpers/phoneSentRows.ts stays with the reply tiles' entry (reply-card-tiles.md).
