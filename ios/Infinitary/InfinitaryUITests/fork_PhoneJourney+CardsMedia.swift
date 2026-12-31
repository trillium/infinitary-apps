import XCTest

/// The cards-media part's step for the message box's reply read aloud, the captain's ask for audio feedback on what a
/// card shows (.capabilities/phone-read-a-card-aloud.md).
extension PhoneJourney {
    /// The first mate's reply in the message box has a speaker of its own, with the card's reading strip and Stop; the
    /// message box stays beside the thread, so the card stays turned over. Beside a card's pager the box shows its last
    /// message only while it is focused. Call it while the reply is the box's newest round: the test home's
    /// `thread-answer` names an old card the captain answers then, and that press, which has no reply line, becomes the
    /// newest round.
    func readReplyAloud(beside back: XCUIElement) async throws {
        let reading = app.descendants(matching: .any).matching(identifier: "card-reading").firstMatch
        let focused = focusBoxForLastTurn()
        let speaker = app.buttons["read-aloud-reply"]
        XCTAssertTrue(speaker.waitForPresence(timeout: 10), "The message box's reply has a speaker: \(app.debugDescription)")
        tapOnPhone(speaker)
        XCTAssertTrue(reading.waitForPresence(timeout: 20), "A message box reply reads in a strip: \(app.debugDescription)")
        tapOnPhone(app.buttons["card-reading-stop"])
        XCTAssertTrue(reading.waitForAbsence(timeout: 10), "Stop ends the reply's reading")
        if focused { try await dismissKeyboardForProbe() }
        XCTAssertTrue(back.waitForPresence(timeout: 10), app.debugDescription)
    }
}
