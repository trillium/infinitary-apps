import XCTest

/// The screens part (scripts/phone-test-plan.ts): its test and the steps only it takes.
extension PhoneJourney {
    /// docs/screens.md, and the captain: "the ability for an API to have the knowledge of what card is present as the
    /// first card on any given machine including the iPhone" and "the ability to the choices on the card displaying
    /// animations". Data: two decisions, a note and a task with a card of its own on the test home's real core, and a program the captain allowed to see the screens,
    /// read cards and answer them, connected through the core's real connector (tests/helpers/phoneScreens.ts).
    /// Completion: the program reads the phone's front card with its title and buttons, and no card while Tasks shows;
    /// it brings the second card to the phone's front; the press it sends is drawn on that card's button, the others
    /// waiting, until the press ends; and its press through the connector takes the card off the phone. It fails when
    /// the phone says nothing of its front card, says a card while Tasks shows, ignores a program's show, draws no press
    /// or keeps it after it ends, ignores a window command that moves the cards, keeps a card the program answered, ignores the first mate's real Decline, which takes the front card off Home, or its real Done on a note, next card, task go-to, tab commands or message box.
    func testScreens() async throws {
        try await launchJoined()
        let first = try await home("screens-connect")
        let firstID = try XCTUnwrap(first["cardId"] as? String)
        let firstTitle = try XCTUnwrap(first["title"] as? String)
        XCTAssertTrue(cardHeading(firstTitle).waitForPresence(timeout: 15), app.debugDescription)

        let reading = try await screensWait(firstID)
        let read = try XCTUnwrap(reading["row"] as? [String: Any])
        XCTAssertEqual(read["kind"] as? String, "phone")
        XCTAssertEqual(read["visible"] as? Bool, true)
        let card = try XCTUnwrap(read["card"] as? [String: Any])
        XCTAssertEqual(card["title"] as? String, firstTitle)
        // A decision with no way to say no gets the app's own Decline.
        XCTAssertEqual((card["actions"] as? [[String: Any]])?.compactMap { $0["label"] as? String },
                       ["Tomorrow morning", "Publish now", "Decline"])

        tab("Tasks")
        try await screensWait(nil)
        tab("Home")
        try await screensWait(firstID)

        let second = try await home("screens-second")
        let secondID = try XCTUnwrap(second["cardId"] as? String)
        let secondTitle = try XCTUnwrap(second["title"] as? String)
        let shown = try await home("screens-show", body: try Self.json(["card": secondID]))
        XCTAssertEqual(shown["shown"] as? String, "yes", "\(shown)")
        XCTAssertTrue(cardHeading(secondTitle).waitForPresence(timeout: 10), app.debugDescription)

        let book = app.buttons["card-action-book"]
        let later = app.buttons["card-action-later"]
        waitUntilEnabled(later)
        let pressed = try await home("screens-press", body: try Self.json(["card": secondID, "button": "book"]))
        XCTAssertEqual(pressed["drawn"] as? String, "seen", "\(pressed)")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "selected == true"), object: book, timeout: 10), .completed,
                       "The phone never drew the program's press\n\(app.debugDescription)")
        XCTAssertFalse(later.isEnabled, "The card's other buttons wait while a program's press is drawn")
        picture("screens-program-press")

        _ = try await home("screens-release", body: try Self.json(["card": secondID, "button": "book"]))
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "selected == false"), object: book, timeout: 10), .completed,
                       "The phone kept drawing a press that ended")
        waitUntilEnabled(later)
        XCTAssertTrue(cardHeading(secondTitle).exists, "A press that ended leaves its card on the phone")

        // FORK-446: the first mate hands the phone its own screen commands, which move Home as the chevrons and a link do.
        let previous = try await home("screens-run", body: try Self.json(["command": "cards.previous"]))
        XCTAssertEqual(previous["ran"] as? String, "yes", "\(previous)")
        XCTAssertTrue(cardHeading(firstTitle).waitForPresence(timeout: 10), app.debugDescription)
        try await screensWait(firstID)
        let next = try await home("screens-run", body: try Self.json(["command": "cards.next"]))
        XCTAssertEqual(next["ran"] as? String, "yes", "\(next)")
        XCTAssertTrue(cardHeading(secondTitle).waitForPresence(timeout: 10), app.debugDescription)
        try await screensWait(secondID)
        let back = try await home("screens-run", body: try Self.json(["command": "cards.previous"]))
        XCTAssertEqual(back["ran"] as? String, "yes", "\(back)")
        XCTAssertTrue(cardHeading(firstTitle).waitForPresence(timeout: 10), app.debugDescription)
        try await screensWait(firstID)
        let goTo = try await home("screens-run", body: try Self.json(["command": "cards.go-to", "target": secondID]))
        XCTAssertEqual(goTo["ran"] as? String, "yes", "\(goTo)")
        XCTAssertTrue(cardHeading(secondTitle).waitForPresence(timeout: 10), app.debugDescription)
        try await screensWait(secondID)

        let chose = try await home("screens-choose", body: try Self.json(["button": "book"]))
        XCTAssertEqual(chose["pressed"] as? String, "Book the crane", "\(chose)")
        XCTAssertTrue(cardHeading(secondTitle).waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertTrue(cardHeading(firstTitle).waitForPresence(timeout: 10), app.debugDescription)
        try await screensWait(firstID)

        // A real Decline, sent as the first mate's own run to the phone: the card's no button is pressed and the card leaves Home.
        waitUntilEnabled(app.buttons["card-action-tomorrow"])
        let declined = try await home("screens-run-real", body: try Self.json(["command": "cards.decline"]))
        XCTAssertEqual(declined["ran"] as? String, "yes", "\(declined)")
        XCTAssertTrue(cardHeading(firstTitle).waitForAbsence(timeout: 10), app.debugDescription)

        // FORK-446: a note leaves Home by the first mate's real Done, which a note has instead of a Decline.
        let note = try await home("screens-note")
        let noteTitle = try XCTUnwrap(note["title"] as? String)
        XCTAssertTrue(cardHeading(noteTitle).waitForPresence(timeout: 15), app.debugDescription)
        let done = try await runRealWhenReady("cards.done")
        XCTAssertEqual(done["ran"] as? String, "yes", "\(done)")
        XCTAssertTrue(cardHeading(noteTitle).waitForAbsence(timeout: 10), app.debugDescription)

        // The task's record opens on a key, its tabs move by the commands, and the message box takes the keyboard.
        let task = try await home("screens-task")
        let key = try XCTUnwrap(task["key"] as? String)
        let goTask = try await runRealWhenReady("tasks.go-to", target: key)
        XCTAssertEqual(goTask["ran"] as? String, "yes", "\(goTask)")
        XCTAssertTrue(app.staticTexts["task-record-title"].waitForPresence(timeout: 10), app.debugDescription)
        let showCards = try await home("screens-run-real", body: try Self.json(["command": "cards.show-cards"]))
        XCTAssertEqual(showCards["ran"] as? String, "yes", "\(showCards)")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "isSelected == true"), object: app.buttons["record-tab-cards"], timeout: 10), .completed, app.debugDescription)
        let previousTab = try await home("screens-run-real", body: try Self.json(["command": "cards.previous-tab"]))
        XCTAssertEqual(previousTab["ran"] as? String, "yes", "\(previousTab)")
        // Only Info and Timeline can come before Cards, and Timeline shows once the task's time arrives.
        let before = app.buttons.matching(NSPredicate(format: "identifier IN %@ AND isSelected == true", ["record-tab-info", "record-tab-timeline"])).firstMatch
        XCTAssertTrue(before.waitForExistence(timeout: 10), app.debugDescription)
        let box = try await home("screens-run-real", body: try Self.json(["command": "focus.main-message"]))
        XCTAssertEqual(box["ran"] as? String, "yes", "\(box)")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "hasKeyboardFocus == true"), object: app.textFields["message-box"], timeout: 10), .completed, app.debugDescription)
    }

    /// The run is sent again until it answers ran: a pane registers a moment after its card shows, and a seeded task reaches the phone a moment after the core writes it.
    private func runRealWhenReady(_ command: String, target: String? = nil) async throws -> [String: Any] {
        var answer: [String: Any] = [:]
        for _ in 0..<10 {
            var body: [String: Any] = ["command": command]
            if let target { body["target"] = target }
            answer = try await home("screens-run-real", body: try Self.json(body))
            if answer["ran"] as? String == "yes" { return answer }
            try await Task.sleep(for: .seconds(1))
        }
        return answer
    }

    /// Waits until the program's screens tool lists the phone showing `card` in front, nil for none, and answers its row.
    @discardableResult private func screensWait(_ card: String?) async throws -> [String: Any] {
        try await home("screens-wait", body: try Self.json(["card": card.map { $0 as Any } ?? NSNull()]))
    }

    private static func json(_ value: [String: Any]) throws -> String {
        String(decoding: try JSONSerialization.data(withJSONObject: value), as: UTF8.self)
    }
}
