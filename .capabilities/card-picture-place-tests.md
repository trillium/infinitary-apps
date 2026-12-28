# Tests that a part of a card's picture lands in its place in the phone's viewer

- Status: kept (compared with upstream main c6b49504a)
- Commits: `8962c7faf` `0623c5235`
- Upstream change: none
- Lifetime: temporary
- Remove when: If upstream replaces the viewer, point the test's viewer lookup at the new one, or drop the tests when upstream has its own for a part's place.
- Forwarded: no
- Present in the tree: `ios/Infinitary/InfinitaryTests/CardPicturePlaceTests.swift` `release-notes/changes/card-picture-place-tests.json`

## What

Five tests open a picture 900 by 420 in the phone's full-screen viewer, cut known parts out of it and look for each part's own pixels on the drawn window. A part must sit within a point of its place while the picture is fitted, and after a double-tap on the middle, the left edge and the last corner. A viewer that stays empty, enlarges to another part or draws the picture at the wrong size fails them.

## Why

The fork's owner reported that a card's wide picture did not open in the alpha, and asked for tests that a part of the picture finds its position. No app code changes. The tests do not cover a picture that disappears after iOS ends the viewer's web process: the viewer does not load it again, upstream's code has the same fault, and it is reported there.

## Where it lives

ios/Infinitary/InfinitaryTests/CardPicturePlaceTests.swift and its five names in tests/fixtures/phone-test-plan/xcode-27.1-tests.json. They run in the phone check's rest part, on the iPhone and the iPad.

## Checked against upstream

Upstream main c6b49504a opens this viewer in several tests. `CardDiagramZoomTests` checks that a zoomed-out diagram is drawn sharp and that a touch during the zoom back reaches it. The card media journey (`PhoneJourney+CardsMedia.swift`) opens and pinches a picture, and checks that a double-tap enlarges a diagram and fits it again. The sent pictures journey (`PhoneJourney+SentRows.swift`) checks that the right picture is drawn, by its shape, and that a double-tap enlarges it. The task files, message box and swipe journeys check that a picture or a diagram opens. None checks where a part of the picture lands. The viewer's file, `CardMediaView.swift`, matches the fork's.

## For the merge

Keep. If upstream changes how far a double-tap enlarges or where it scrolls (`CardMediaView.swift`), work the expected places out again from the picture's size. If upstream replaces the viewer, point the test's viewer lookup at the new one, or drop the tests when upstream has its own for a part's place.
