# The iPhone's bars recede while a card scrolls down, and the deck shows no peeking edges

- Status: kept (compared with upstream main c61f81d4b)
- Commits: `0c0da86ef` `97919bbe6` `924749772` `206333d20` `062238cde` `342679949` `7524da305` `979dfc906` `2418d354a` `111b7c530` `47e1622be`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhoneBarsRecede.swift` `ios/Infinitary/InfinitaryApp/PhoneRecedingBars.swift` `ios/Infinitary/InfinitaryUITests/PhoneBarsBack.swift`

## What

On a phone-sized window showing Home in one column, scrolling the shown card's face or thread down by a person's finger hides the navigation bar (Settings, the view strip, Filter), the project focus row, the pager under the card and the message box with its last turn, so the card fills the screen. Scrolling back up 24 pt, pulling past the top, another card, another view, the keyboard or the composer's focus brings them back. `PhoneBarsRecede` is the pure state machine; `phoneReadsBars` feeds it the scroll geometry, and `phoneStandsBack` folds a bar to no height while keeping its draft and key commands.

During a call the call's row leaves with the message box, so `callCovered` counts the bars being away: the call's chip stands at the top with the time, Mute and End, and Option-Command-C waits for the message box to start a call, as on another tab.

Swipe to decide's deck no longer shows the next two cards' edges above the shown card: they wait at 97% and 94% scale behind it, from its top, so the shown card stands where the row's card does.

Both sit behind More room for cards (`PhoneCardsRoom`), a device switch under Settings → Appearance's layout switches and above Read cards aloud and Show a pin on each task, on unless the person turns it off, as the fork ships every feature the captain asks for behind a setting turned on. Off, the bars stay and the deck's edges peek `peekPt` (8 pt) apart again.

## Why

The person asked the alpha iPhone app to give the card more of the screen: the deck's peeking edges took room for nothing, and the bars above and below the card stayed while a long card was read.

## Where it lives

ios/Infinitary/InfinitaryKit (PhoneBarsRecede.swift with `PhoneCardsRoom`, PhoneBarsRecedeTests.swift), ios/Infinitary/InfinitaryApp (PhoneRecedingBars.swift, PhoneWorkspace.swift's `barsAway`, `readBars` and `bringBarsBack` on `PhoneMessageContext` and its `callCovered`, PhoneCards.swift, PhoneCardParts.swift, PhoneCardDeck.swift's `peeks`, PhoneAppearance.swift's `cardsRoom`, PhoneSettingsSheet.swift's `cardsRoom` row), the `phoneSettingsCardsRoom` messages in every catalog language, the journeys in ios/Infinitary/InfinitaryUITests (PhoneBarsBack.swift, PhoneJourney.swift, PhoneJourney+CardsTopBar.swift's step 6, PhoneJourney+CardsSwipe.swift's step 2, PhoneJourney+Call.swift's `callWhileReading`, PhoneComposerJourney.swift, PhoneWaits.swift), docs/ios.md and the docs site's iPhone and iPad page in every language.

## Checked against upstream

Upstream main c61f81d4b still declares `PhoneSwipeToDecide.peekPt` and offsets the deck's cards by it, and docs/ios.md there says nothing recedes on scroll; it has no `PhoneBarsRecede`, `barsAway` or `phoneStandsBack`.

## For the merge

Keep. Where upstream edits the composer's or pager's placement in PhoneWorkspace.swift or PhoneCards.swift, keep `phoneStandsBack(away)` on them and the `phone-composer-receded` identifier, which the journeys read, and keep `messageContext.barsAway` in `callCovered`, so a call's chip stands in while the message box is away. Where upstream edits the deck's offsets, keep them behind `peeks`, so the shown card stands at the row's top while More room for cards is on. Where upstream adds a switch to Settings → Appearance, keep More room for cards directly under the arrow-linked layout switches (Swipe to decide, Split at the fold, Move the message box for Apple Pencil) and keep it as the `from` row of `arrowsReachRecordPin`, so the page's walk on to Read cards aloud and Show a pin on each task starts from it and the down arrows the journeys press keep their stops (the record pin journey presses one more for it).
