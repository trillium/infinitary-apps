import XCTest

/// The talk-compose part's step for a link that starts a reply, from the defect it fixed: on an iPad "a tap on the first
/// few points of a task link that starts a reply opens nothing", at the Conversation's full height and at its half.
extension PhoneJourney {
    /// A tap 3 points in from the leading edge of the key that starts a reply, near the key's top, closes the Conversation
    /// and opens that task's record, with the sheet at the half height it opens at and pulled to full height. Without the
    /// fix none of these taps opened it on an iPad at either height, where one level with the key's middle sometimes did.
    /// Data: this part's test home and the reply `verifyConversationCardLink` saved, which starts with a board task's key.
    /// Resources: this part's own simulator.
    func leadingLinkOpensFromItsEdge(_ key: String, titled title: String) {
        let close = app.buttons["close-conversation"]
        let link = app.staticTexts.matching(identifier: "conversation-words")
            .matching(NSPredicate(format: "label BEGINSWITH %@", key)).firstMatch.links[key]
        for height in ["half", "full"] {
            tapOnPhone(app.buttons["last-turn-reply"])
            XCTAssertTrue(link.waitForPresence(timeout: 10), "A board task's key is a link in the Conversation: \(app.debugDescription)")
            if height == "full" {
                let half = close.frame.minY
                app.navigationBars.staticTexts["Conversation"].firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
                    .press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.05)))
                XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in close.frame.minY < half - 100 }, object: nil, timeout: 10), .completed,
                               "The Conversation never reached full height: \(app.debugDescription)")
            }
            tapOnPhone(link.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.2)).withOffset(CGVector(dx: 3, dy: 0)), steady: link)
            XCTAssertTrue(close.waitForAbsence(timeout: 10), "At \(height) height, a tap on the link's first points opens its task: \(app.debugDescription)")
            let record = app.staticTexts["task-record-title"]
            XCTAssertTrue(record.waitForPresence(timeout: 10), "The task's record opens: \(app.debugDescription)")
            XCTAssertEqual(record.label, title)
            // Back to Home, where the message box is for the next height and the parts that follow.
            let hide = app.buttons["close-record"]
            tapOnPhone(hide)
            XCTAssertTrue(hide.waitForAbsence(timeout: 10), app.debugDescription)
            tab("Home")
        }
    }
}
