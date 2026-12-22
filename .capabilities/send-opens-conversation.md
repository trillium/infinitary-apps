# A sent message opens the conversation

- Status: kept (compared with upstream 7fdd090c2, the commit the fork carries; upstream shows only the lines above the message box)
- Commits: `45eb52d44` `4ae2a3509` `be95e7772` `4d0c50418` `120132456`
- Upstream change: none

## What

A message sent from a window's main message box opens the conversation there, with the message at its foot and the first mate's reply following, instead of only the two rounds above the box; the box keeps the keyboard and Esc closes the conversation. When the reply's turn shows a card that is on the stack, that card comes in front of the conversation as the turn ends, without the keyboard, and Esc on it brings the conversation back. A card that arrives on an empty stage still takes it, closing a conversation a send opened. Settings, Appearance, "Open the conversation when you send a message" turns it off; it is on by default.

## Why

The person found the two lines above the message box too small to hold a conversation with the first mate, and wanted the whole conversation brought up when they talk to it, unless the first mate sends them to a card.

## Where it lives

src/renderer/src/app/composer.ts (`emptyStage`, the call to `showSentMessage`, and the turn's hint taken from the entry behind a conversation a message brought up), src/renderer/src/app/stackActions.ts (`showSentMessage`, `openCardFromConversation` and `focusCard` without the keyboard), src/renderer/src/app/stack.ts (the conversation entry's `answering`, `sent` and `brought`, and the arrival rule in `reconcileStack`), src/renderer/src/app/answerCard.ts (`answerCard`, `followAnswerCards`), src/renderer/src/app/store.ts, src/renderer/src/app/ConversationCard.tsx (no new landing when only the awaited answer is spent, and Everything for a message that joins), the `send-opens-conversation` appearance line and settings row, src/shared/contract-changes/send-opens-conversation.md, docs/composer.md ("The conversation"), docs/renderer.md, docs/saved-data-compatibility.md ("A sent message opens the conversation"), src/renderer/src/character/Firstmate.tsx (a reduced-motion still drawn again once the turn or emote it shows ends, as a still shown again from behind the conversation often is), the docs site's the-first-mate and settings pages, tests/e2e/send-opens-conversation.spec.ts, tests/browser/conversation-sent.test.tsx and tests/browser/still-character-turn.test.tsx

## Checked against upstream

Upstream 7fdd090c2 has no `showSentMessage`; its composer.ts sends a message without touching the stage, so the reply shows only in the lines above the box until the person opens the conversation.

## For the merge

Keep. No saved-data migration: the setting is its own `send-opens-conversation` row, written only while off, and a named contract change. Through a conflict in a journey that sends from the main message box and then reads the stage, the side panels the conversation folds away or the lines above the box, keep the `leaveConversation` call after the send, or the bridge send where the journey's comment says the main box would bring a card in front or where a paused page clock could not close the conversation (quiet-messages.spec.ts). Keep personal-runbooks.spec.ts's `leaveConversation` after its first catalog ask too: Esc from Settings brings an open conversation back over the folded side panels, where the journey's End on the Activity lines finds nothing to focus. Keep project-setup-card.spec.ts's `leaveConversation` call after the send in its first journey: the joined Mac mini's Finish setting up card already stands on the stage there, so the conversation the send brings up stays in front and the setup card waits behind it as new, where the file's other journeys start on an empty stage that the arriving card takes. Keep last-turn.spec.ts's reduced-motion journey launching with the setting saved off and waiting for a still reading idle before it types: both keep the still it reads unchanged through the turn.

Keep phase7-shellops.spec.ts's `leaveConversation` call after its commission message: the purge dismisses the tasks but leaves the conversation open, so without it the stage reads Working where the journey expects Null state. Keep task-crewmate.spec.ts's `leaveConversation` calls in its steer and ⌃C journeys before the row press: the conversation comes up once the core has taken the message, which can be after the press, and then covers the crewmate's record. Keep spawn-model.spec.ts's `leaveConversation` call before the named-model wait's Activity line is scrolled to: the asks leave the conversation in front with the side panels folded. Keep create-panel-slot.spec.ts's `leaveConversation` call after the message that removes the panel: without it the conversation folds the side panels and the slot it checks is out of reach. Keep task-move.spec.ts's `leaveConversation` call at the end of its `ask` helper: the move journeys read the stage and its cards after each ask, and the conversation the send brought up covers them. Keep custom-api.spec.ts's `leaveConversation` call before its crew task's row press: the spawn message goes in over the answer card, so the conversation it brings up stays in front, and on a slow machine it comes up after the press and covers the crewmate's record.

Keep the `leaveConversation` call after a main-box send in any journey or browser test that then reads the stage, the side panels the conversation folds away or the last-turn lines (card-containment.spec.ts, feedback.spec.ts and live-voice-call.spec.ts make it). tests/browser/waiting-pastes.test.tsx runs its send section last, after the card sections that read the stage.

