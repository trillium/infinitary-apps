# The iPhone's cards run the screen's full width, their buttons float, and Home starts without its top bar

- Status: kept (compared with upstream main a5f3b9c006 and release v0.8.20 205dcebba)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/fork_PhoneRoomier.swift` `ios/Infinitary/InfinitaryApp/fork_PhoneRoomierViews.swift`

## What

On a phone-sized window showing Home in one column, two device switches under Settings → Appearance, after More room for cards, both on by default, change how much of the screen a card gets.

Full-width cards: the card has no side margin, no raised surface, edge, corners or shadow, and its text stands 8 pt in from the screen's edge; it reaches from the clock, or the top bar, to the message box, and Swipe to decide's deck is the same. The head's buttons (link counts, menu, report, read aloud, minus) become one glass group 33 pt tall with 44-pt touch areas, fixed at the screen's top right so it stays put as cards slide under it and moves under the top bar when that shows; the card's kind, marks, task key and place become the head's first line and scroll away. The arrows and the count become a centred glass pill 6 pt above the message box, outside the layout, that steps aside as FORK-734's scroll down does, returns on scroll up, a pull or another card, and stays away while the keyboard is up. The last turn holds no room and floats above the message box only while the person types and for its 15-second reading clock after a reply.

Top bar hidden on Home: Home starts without the top bar and the project focus row, a pull (24 pt of scroll up or an 8-pt pull) or a 24-pt swipe up on the pill or message box shows it, and scrolling down, another card, another tab or the keyboard hides it; the other tabs keep it. Command-1 to Command-4 and Command-Comma show it first while it is away, and Shift-Command-T shows or hides it.

An iPad and a window that does not recede keep today's card and bar; with a switch off its half is as it was. Android is not edited: the fork builds its own phone features for iPhone and iPad unless they go upstream.

## Why

The person, from the alpha iPhone app, asked to reduce the areas around the card to give the cards more room and to hide the top bar by default until they swipe up, and chose the settings (buttons fixed at the screen's top right, an 8-pt text inset, a pull or a swipe to show the bar, the bar staying hidden while typing) from a mockup.

## Where it lives

ios/Infinitary/InfinitaryKit (fork_PhoneRoomier.swift, PhoneBarsRecede.swift's `returned`, fork_PhoneRoomierTests.swift, PhoneBarsRecedeTests.swift), ios/Infinitary/InfinitaryApp (fork_PhoneRoomierViews.swift, PhoneCards.swift's stage, pane and floating pager, PhoneCardParts.swift's `PhoneCardSurface`, PhoneCardDeck.swift, PhoneCardFoot.swift, PhonePanelCardPane.swift, MessageComposer.swift's floating last turn, PhoneWorkspace.swift's `topBarAway` and keys, PhoneAppearance.swift, PhoneSettingsSheet.swift), the five `phone` messages in the English catalog only, the journeys in ios/Infinitary/InfinitaryUITests, docs/ios.md, docs/keyboard.md and the docs site's iPhone and iPad page.

## Checked against upstream

Upstream main a5f3b9c006 has no `PhoneBarsRecede`, so it has none of this: its cards keep 16-pt margins and a raised surface, and its top bar always shows.

## For the merge

Keep. This builds on phone-bars-recede.md and keeps its `phoneStandsBack` and `phone-composer-receded` hooks. Where upstream edits `PhoneCardPane`'s head, `PhoneCards.stage` or the card surface, keep the `fullWidth` branches (`inset`, `cardShape`, `pillRoom`, the `PhoneFloatingControlsKey` preference) and keep `messageContext.topBarAway` where the navigation bar and the project focus row hide. Where upstream adds a switch to Settings → Appearance, keep Full-width cards and Top bar hidden on Home directly after More room for cards and keep Top bar hidden on Home as the `from` row of `arrowsReachRecordPin`.
