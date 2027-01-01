import XCTest

/// The talk-compose part's steps for task keys in the first mate's messages, from the captain's "This needs to FIS-20 be
/// a direct link to the card/task automatically so I can just navigate to it".
extension PhoneJourney {
    /// The links in the Conversation's messages: a card's id, then the tasks' keys and names.
    func verifyConversationLinks() async throws {
        try await verifyConversationCardLink()
        try await messageKeysOpenTheirTasks()
    }

    private var messageLinksSwitch: XCUIElement { app.switches["phone-message-links"].firstMatch }
    private var conversationClose: XCUIElement { app.buttons["close-conversation"] }

    /// The first mate's reply that holds `words`; each link is read inside the reply that holds it.
    private func messageLine(_ words: String) -> XCUIElement {
        app.staticTexts.matching(identifier: "conversation-words").matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
    }

    private func openConversationAt(_ words: String) {
        tapOnPhone(app.buttons["last-turn-reply"])
        XCTAssertTrue(messageLine(words).waitForPresence(timeout: 10), app.debugDescription)
    }

    /// The reply that holds `words`, an earlier one the open Conversation is read back to: its list draws only the rounds
    /// near the screen.
    private func earlierLine(_ words: String) -> XCUIElement {
        let line = messageLine(words), rounds = app.scrollViews["conversation-scroll"]
        for _ in 0..<6 where !line.exists { rounds.swipeDown(velocity: .slow) }
        XCTAssertTrue(line.exists, "The Conversation never reached the reply that holds \(words): \(app.debugDescription)")
        return line
    }

    private func leaveMessages() {
        tapOnPhone(conversationClose)
        XCTAssertTrue(conversationClose.waitForAbsence(timeout: 10), app.debugDescription)
    }

    /// Settings → Appearance, Link tasks and cards in messages, turned by a tap from what it reads now.
    private func turnMessageLinks(on: Bool) {
        chromeBackOnPhone(in: app)
        tapOnPhone(app.buttons["phone-settings"])
        showThisPhoneSide()
        let appearance = app.buttons["phone-settings-appearance"]
        XCTAssertTrue(appearance.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(appearance)
        XCTAssertTrue(messageLinksSwitch.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(messageLinksSwitch.value as? String, on ? "0" : "1", "The switch reads the choice kept on this device")
        // The last row of a page taller than the screen.
        for _ in 0..<12 where messageLinksSwitch.frame.maxY > app.frame.maxY - 40 { app.swipeUp(velocity: .slow) }
        toggleOnPhone(messageLinksSwitch)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == %@", on ? "1" : "0"), object: messageLinksSwitch, timeout: 10), .completed,
                       "Link tasks and cards in messages never read \(on ? "on" : "off")")
        waitForSteadyTarget(messageLinksSwitch)
        picture(on ? "message-links-switch" : "message-links-switch-off")
        closeComputerDetails()
    }

    /// A tap on a task's link closes the Conversation and opens that task's record; Hide and Home lead back.
    private func opensRecord(_ link: XCUIElement, titled words: String, picturing name: String? = nil) {
        tapOnPhone(link)
        XCTAssertTrue(conversationClose.waitForAbsence(timeout: 10), "Opening the record closes the Conversation: \(app.debugDescription)")
        let title = app.staticTexts["task-record-title"]
        XCTAssertTrue(title.waitForPresence(timeout: 10), "The task's record opens: \(app.debugDescription)")
        XCTAssertEqual(title.label, words)
        if let name { picture(name) }
        let hide = app.buttons["close-record"]
        tapOnPhone(hide)
        XCTAssertTrue(hide.waitForAbsence(timeout: 10), app.debugDescription)
        tab("Home")
    }

    /// A finished task's key in a reply is a link though the phone's board leaves finished tasks out: a tap closes the
    /// Conversation and opens that task's record, while a key no task has stays words. With the switch off the key and a
    /// kept card's id are words too while a web address stays a link, and with it on again the key is a link. A task
    /// written by its project's name and number opens the same way. Data: this part's test home, one started and one
    /// finished task, three saved replies naming them, one with a web address, and the reply `verifyConversationCardLink`
    /// saved, which names a kept card. Resources: this part's own simulator.
    private func messageKeysOpenTheirTasks() async throws {
        let named = try await home("conversation-names-tasks")
        let key = try XCTUnwrap(named["key"] as? String), noTask = try XCTUnwrap(named["noTask"] as? String)
        let words = "\(key) is already done"
        // A fresh launch reads the board as a person's does, without its finished tasks; a phone in reach while the task
        // closed would still hold its row.
        app.terminate(); try await launchPhoneApp(app)
        reach("Live", timeout: 20)

        openConversationAt(words)
        let link = messageLine(words).links[key]
        XCTAssertTrue(link.waitForPresence(timeout: 10), "A finished task's key is a link in the Conversation: \(app.debugDescription)")
        XCTAssertFalse(app.links[noTask].exists, "A key no task has stays words")
        picture("conversation-message-keys")
        // Read with the switch on first, so the phone already knows the card when the switch is off.
        XCTAssertTrue(earlierLine("card-in-front").links.firstMatch.waitForPresence(timeout: 10),
                      "A kept card's id is a link while the switch is on: \(app.debugDescription)")
        leaveMessages()
        openConversationAt(words)
        XCTAssertTrue(link.waitForPresence(timeout: 10), app.debugDescription)
        opensRecord(link, titled: try XCTUnwrap(named["title"] as? String), picturing: "message-key-record")

        turnMessageLinks(on: false)
        openConversationAt(words)
        XCTAssertFalse(link.exists, "With the switch off a task's key is words: \(app.debugDescription)")
        picture("conversation-message-keys-off")
        let address = try XCTUnwrap(named["address"] as? String)
        XCTAssertTrue(earlierLine(address).links[address].waitForPresence(timeout: 10),
                      "With the switch off a web address is still a link: \(app.debugDescription)")
        XCTAssertFalse(earlierLine("card-in-front").links.firstMatch.exists,
                       "With the switch off a kept card's id is words: \(app.debugDescription)")
        leaveMessages()
        turnMessageLinks(on: true)
        openConversationAt(words)
        XCTAssertTrue(link.waitForPresence(timeout: 10), "With the switch on again the key is a link: \(app.debugDescription)")
        let byName = try XCTUnwrap(named["byName"] as? String), byNameLink = messageLine("\(byName) is still going").links[byName]
        XCTAssertTrue(byNameLink.waitForPresence(timeout: 10), "A task written by its project's name is a link: \(app.debugDescription)")
        // The newest reply can stand under the half-height sheet's foot; a pull up makes the sheet full height.
        if !byNameLink.isHittable { app.scrollViews["conversation-scroll"].swipeUp() }
        opensRecord(byNameLink, titled: try XCTUnwrap(named["byNameTitle"] as? String))
    }
}
