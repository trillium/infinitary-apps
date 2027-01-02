import XCTest

extension PhoneJourney {
    /// The shown card's frame, which holds the part that stays and the scroller: named card-frame while its choices stay
    /// at its foot, and card-scroll, beside its scroller of that name, while they scroll; a frame holding only its
    /// scroller is it. The resting deck builds the next card's pane under the shown one, and XCTest reads that pane's
    /// frame first though the app hides it from accessibility; only the shown card's title is read.
    var shownCardFrame: XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(
            format: "identifier == 'card-frame' OR (identifier == 'card-scroll' AND elementType != %d)",
            XCUIElement.ElementType.scrollView.rawValue))
            .containing(.staticText, identifier: "card-title").firstMatch
    }
}
