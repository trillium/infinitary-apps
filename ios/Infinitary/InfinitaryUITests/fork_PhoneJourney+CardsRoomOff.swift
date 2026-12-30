import XCTest

/// FORK-734 under the fork's rule, the captain: "When I ask for new features I would like them to be gated behind
/// settings, but my stance is that on my fork, those settings are on in every instance of a feature that I asked for."
/// More room for cards (`.capabilities/phone-bars-recede.md`) is the switch for upstream's reading a card nearly full
/// screen, which the cards-top-bar part reads with it on. Turned off, the long card keeps the pager under the card above
/// a whole-width message box, and reading the card down steps nothing aside: the top bar and the message box stay, and
/// the card's head takes no count. It leaves the switch off.
extension PhoneJourney {
    func cardsRoomOffProblems(longTitle: String) async throws -> [String] {
        var problems: [String] = []
        let say = { (words: String) in problems.append("More room for cards off: \(words)") }
        tapOnPhone(app.buttons["phone-settings"])
        showThisPhoneSide()
        let appearanceRow = app.buttons["phone-settings-appearance"]
        XCTAssertTrue(appearanceRow.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(appearanceRow)
        let room = app.switches["phone-cards-room"].firstMatch
        XCTAssertTrue(room.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(room)
        guard waitForPhonePredicate(NSPredicate(format: "value == '0'"), object: room, timeout: 10) == .completed else {
            say("the switch did not turn off")
            return problems
        }
        closeComputerDetails()
        XCTAssertTrue(cardHeading(longTitle).waitForPresence(timeout: 10), app.debugDescription)
        waitForShownBodyRevealed()

        let tabs = app.descendants(matching: .any).matching(identifier: "phone-tabs").firstMatch
        let pager = app.buttons["card-pager"]
        let box = app.textFields["message-box"]
        let scroll = app.scrollViews["card-scroll"].firstMatch
        guard tabs.waitForPresence(timeout: 10), pager.waitForPresence(timeout: 10), box.exists, scroll.exists else {
            return problems + ["More room for cards off: no tabs, pager, message box or scroller\n\(app.debugDescription)"]
        }
        if pager.frame.maxY > box.frame.minY { say("the pager does not stand above the message box") }
        if abs(box.frame.midY - pager.frame.midY) <= 8 { say("the pager shares the message box's row") }
        picture("full-screen 7 more room off")

        scroll.swipeUp(velocity: .slow)
        waitForSteadyTarget(scroll)
        let headCount = app.staticTexts["card-head-count"]
        try await staysTrue(2, "More room for cards off: reading down stepped the top bar or the message box aside") {
            tabs.exists && tabs.isHittable && box.isHittable && !headCount.exists
        }
        picture("full-screen 8 more room off reading")
        return problems
    }
}
