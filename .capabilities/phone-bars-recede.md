# The iPhone's bars recede while a card scrolls down, and the deck shows no peeking edges

- Status: kept (compared with upstream main c61f81d4b)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhoneBarsRecede.swift` `ios/Infinitary/InfinitaryApp/PhoneRecedingBars.swift` `ios/Infinitary/InfinitaryUITests/PhoneBarsBack.swift`

## What

On a phone-sized window showing Home in one column, scrolling the shown card's face or thread down by a person's finger hides the navigation bar (Settings, the view strip, Filter), the project focus row, the pager under the card and the message box with its last turn, so the card fills the screen. Scrolling back up 24 pt, pulling past the top, another card, another view, the keyboard or the composer's focus brings them back. `PhoneBarsRecede` is the pure state machine; `phoneReadsBars` feeds it the scroll geometry, and `phoneStandsBack` folds a bar to no height while keeping its draft and key commands.

Swipe to decide's deck no longer shows the next two cards' edges above the shown card: they wait at 97% scale behind it, from its top, so the shown card stands where the row's card does.

## Why

The person asked the alpha iPhone app to give the card more of the screen: the deck's peeking edges took room for nothing, and the bars above and below the card stayed while a long card was read.

## Where it lives

ios/Infinitary/InfinitaryKit (PhoneBarsRecede.swift, PhoneSwipeToDecide.swift without `peekPt`, PhoneBarsRecedeTests.swift), ios/Infinitary/InfinitaryApp (PhoneRecedingBars.swift, PhoneWorkspace.swift's `barsAway`, `readBars` and `bringBarsBack` on `PhoneMessageContext`, PhoneCards.swift, PhoneCardParts.swift, PhoneCardDeck.swift), the journeys in ios/Infinitary/InfinitaryUITests (PhoneBarsBack.swift, PhoneJourney.swift, PhoneJourney+CardsTopBar.swift's step 6, PhoneJourney+CardsSwipe.swift, PhoneComposerJourney.swift, PhoneWaits.swift), docs/ios.md and the docs site's iPhone and iPad page in every language.

## Checked against upstream

Upstream main c61f81d4b still declares `PhoneSwipeToDecide.peekPt` and offsets the deck's cards by it, and docs/ios.md there says nothing recedes on scroll; it has no `PhoneBarsRecede`, `barsAway` or `phoneStandsBack`.

## For the merge

Keep. Where upstream edits the composer's or pager's placement in PhoneWorkspace.swift or PhoneCards.swift, keep `phoneStandsBack(away)` on them and the `phone-composer-receded` identifier, which the journeys read. Where upstream reintroduces a deck offset, keep the shown card at the row's top.
