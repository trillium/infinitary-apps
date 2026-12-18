import XCTest

/// FORK-734: on a phone-sized window the shown card's scroll down takes the top bar, the arrows and the message box
/// away, the message box then answering to `phone-composer-receded`, and a short drag down on the card brings them
/// back. A step that presses one of them after scrolling the card brings them back first; while they show it does
/// nothing.
@MainActor func bringPhoneBarsBack(in app: XCUIApplication) {
    let receded = app.descendants(matching: .any).matching(identifier: "phone-composer-receded").firstMatch
    guard receded.exists else { return }
    let thread = app.scrollViews["card-thread"].firstMatch
    let scroll = thread.exists ? thread : app.scrollViews["card-scroll"].firstMatch
    XCTAssertTrue(scroll.exists, "The bars are away with no card scroller to bring them back: \(app.debugDescription)")
    dragPhoneCard(scroll, by: 80, in: app)
    XCTAssertTrue(receded.waitForAbsence(timeout: 10), "A drag down on the card left the bars away: \(app.debugDescription)")
}

/// A slow drag of `dy` points on the card's scroller, down when above 0, in the middle of the part that shows. The finger
/// rests before it lifts, so no fling carries the content on past the drag.
@MainActor func dragPhoneCard(_ scroll: XCUIElement, by dy: CGFloat, in app: XCUIApplication) {
    let view = phoneCardReadingBounds(scroll, app: app)
    let start = scroll.coordinate(withNormalizedOffset: .zero)
        .withOffset(CGVector(dx: view.midX - scroll.frame.minX, dy: view.midY - dy / 2 - scroll.frame.minY))
    start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: dy)), withVelocity: .slow,
                thenHoldForDuration: 0.3)
    waitForSteadyTarget(scroll)
}
