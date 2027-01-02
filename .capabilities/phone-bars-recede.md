# More room for cards switches the iPhone's full-screen card reading, and the deck shows no peeking edges

- Status: partly superseded (compared with upstream release v0.8.23 6808758448)
- Commits: `0c0da86ef` `97919bbe6` `206333d20` `062238cde` `342679949` `7524da305` `979dfc906` `2418d354a` `111b7c530` `85b9d5b01` `801d63a24` `0c27b9005`
- Upstream change: `a8a9b8e1c`
- Lifetime: permanent
- Remove when: upstream ships a switch for its full-screen card reading and a deck with no peeking edges
- Forwarded: no
- Absent from the tree: `ios/Infinitary/InfinitaryApp/PhoneRecedingBars.swift` `ios/Infinitary/InfinitaryUITests/PhoneBarsBack.swift` `ios/Infinitary/InfinitaryKit/Tests/InfinitaryKitTests/PhoneBarsRecedeTests.swift` `phoneStandsBack` `phoneReadsBars` `bringPhoneBarsBack` `phone-composer-receded`
- Present in the tree: `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhoneBarsRecede.swift` `ios/Infinitary/InfinitaryKit/Tests/InfinitaryKitTests/fork_PhoneCardsRoomTests.swift` `ios/Infinitary/InfinitaryUITests/fork_PhoneJourney+CardsRoomOff.swift` `ios/Infinitary/InfinitaryUITests/fork_PhoneJourney+ShownCard.swift`

## What

More room for cards (`PhoneCardsRoom`) is a device switch under Settings → Appearance's layout switches and above Read cards aloud and Show a pin on each task, on unless the person turns it off, as the fork ships every feature the captain asks for behind a setting turned on. It switches two things.

Upstream's full-screen card reading: on an iPhone, upright or on its side, or a narrow iPad window, a card on Home's one column puts the pager in a pill beside a shorter message box, and reading the card steps the top bar, that bottom row and the card's pinned foot aside (`PhoneMessageContext.besideRow`, `PhoneChrome`). The fork adds the switch to `besideRow` in PhoneWorkspace.swift; off, the pager stays under the card above a whole-width message box and nothing on Home steps aside while a card is read. Panels' column steps its bar aside either way.

Swipe to decide's deck shows no card edges above the shown card: the next two cards wait at 97% and 94% scale behind it, from its top, so the shown card stands where the row's card does. Off, their edges peek `peekPt` (8 pt) apart again.

## Why

The person asked the alpha iPhone app to give the card more of the screen: the deck's peeking edges took room for nothing, and the bars above and below the card stayed while a long card was read. The fork first built its own receding bars for the second ask; once upstream v0.8.23 brought its own reading of the same space, the captain chose upstream's reading alone, switched by More room for cards, so the fork's receding bars are gone.

## Where it lives

ios/Infinitary/InfinitaryKit (PhoneBarsRecede.swift, which now holds only `PhoneCardsRoom`; fork_PhoneCardsRoomTests.swift; PhoneSwipeToDecide.swift's `peekPt`), ios/Infinitary/InfinitaryApp (PhoneWorkspace.swift's `besideRow` reading `cardsRoom` and its `sidebar`, which builds the sidebar picker's segments itself, PhoneCards.swift's and PhoneCardDeck.swift's `peeks`, PhoneAppearance.swift's `cardsRoom`, PhoneSettingsSheet.swift's `cardsRoom` row and its place in `arrowsReachRecordPin`), the `phoneSettingsCardsRoom` messages in every catalog language that has them, the journeys in ios/Infinitary/InfinitaryUITests (PhoneJourney+CardsSwipe.swift's step 2, which reads the shown card's place through `shownCardFrame` in fork_PhoneJourney+ShownCard.swift, PhoneJourney+RecordPin.swift's arrow walk, and fork_PhoneJourney+CardsRoomOff.swift, the cards-top-bar part's last step: with the switch off the pager stands under the card above the message box, and reading the card down keeps the top bar and the message box), docs/ios.md and the docs site's iPhone and iPad page.

## Checked against upstream

Upstream release v0.8.23 6808758448's a8a9b8e1c (let cards fill the screen while reading) does what the fork's receding bars did, with no switch: `besideRow` holds wherever the layout fits, and `PhoneChrome` steps the bars aside. The fork took that whole and dropped its own `PhoneBarsRecede` rule, `phoneReadsBars`, `phoneStandsBack`, the `phone-composer-receded` identifier and the journeys' `bringPhoneBarsBack`. Upstream's deck still offsets the cards behind by `PhoneSwipeDecideMotion.peekPt`, and its Settings → Appearance has no More room for cards.

Upstream release v0.8.24 orders the deck's waiting cards with a new one first, so the next card's pane is often built before the shown card comes up. XCTest reads that waiting pane's frame, one edge (8 pt) higher with the switch off, before the shown card's, though the app hides it from accessibility, so `shownCardFrame` takes the frame that holds the shown card's title.

## For the merge

Keep the switch. Where upstream edits `besideRow` in PhoneWorkspace.swift, keep `(appearance?.cardsRoom ?? true)` in it, so the switch turns the pager beside the message box and its reading off together. Where upstream edits the deck's offsets, keep them behind `peeks`, so the shown card stands at the row's top while More room for cards is on. Where upstream adds a switch to Settings → Appearance, keep More room for cards directly under the arrow-linked layout switches (Swipe to decide, Split at the fold, Move the message box for Apple Pencil) and keep it as the `from` row of `arrowsReachRecordPin`, so the page's walk on to Read cards aloud and Show a pin on each task starts from it and the down arrows the journeys press keep their stops (the record pin journey presses one more for it).
