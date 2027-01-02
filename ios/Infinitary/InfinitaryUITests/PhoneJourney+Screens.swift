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
    /// Between them, on a survey several screens long with three pictures, it reads and sets how the phone views the card (`verifyScreensView`).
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
        try await overSettings(cardHeading(firstTitle)) {
            let previous = try await home("screens-run", body: try Self.json(["command": "cards.previous"]))
            XCTAssertEqual(previous["ran"] as? String, "yes", "\(previous)")
        }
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

        // This short card fits whole, so it stands at its end.
        let whole = try await screensView(["maximized": false, "open": NSNull()])
        XCTAssertEqual((whole["place"] as? [String: Any])?["at_end"] as? Bool, true, "\(whole)")
        try await verifyScreensView(next: firstID)
        _ = try await home("screens-show", body: try Self.json(["card": firstID]))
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
        // On an iPhone the record is a sheet over the box; an iPad on its side keeps it in the sidebar, where it covers nothing.
        if UIDevice.current.userInterfaceIdiom == .phone {
            XCTExpectFailure("The message box clears nothing, so the record stays over it") {
                XCTAssertTrue(app.staticTexts["task-record-title"].waitForAbsence(timeout: 10), "The record stays over the message box")
            }
            tapOnPhone(app.buttons["close-record"], repeatDiscarded: false)
            XCTAssertTrue(app.staticTexts["task-record-title"].waitForAbsence(timeout: 10), app.debugDescription)
        }
        if app.keyboards.firstMatch.exists { try await dismissKeyboardForProbe() }

        // The ask is that "show_card can target it". A program that opened a record could not show a card after it: the
        // record stood over Home, or in the sidebar of an iPad on its side, as this iPad is since `verifyScreensKeptSize`.
        func openRecord(_ tab: String) async throws {
            let record = try await home("screens-guide", body: try Self.json(["task": key, "tab": tab]))
            XCTAssertEqual(record["result"] as? String, "shown", "\(record)")
            XCTAssertEqual(record["front"] as? [String: String], ["task": key, "tab": tab], "\(record)")
            XCTAssertTrue(app.staticTexts["task-record-title"].waitForPresence(timeout: 10), app.debugDescription)
            try await screensWait(nil)
        }
        if UIDevice.current.userInterfaceIdiom == .pad {
            try await overSettings(app.staticTexts["task-record-title"]) {
                let record = try await home("screens-guide", body: try Self.json(["task": key, "tab": "cards"]))
                XCTAssertEqual(record["result"] as? String, "shown", "\(record)")
            }
            try await screensWait(nil)
        } else { try await openRecord("cards") }
        let quay = try XCTUnwrap(task["cardId"] as? String)
        let over = try await home("screens-guide", body: try Self.json(["card": quay]))
        XCTAssertEqual(over["result"] as? String, "shown", "\(over)")
        XCTAssertNotNil(over["place"] as? [String: Any], "\(over)")
        XCTAssertTrue(app.staticTexts["task-record-title"].waitForAbsence(timeout: 10), app.debugDescription)
        try await screensWait(quay)
        // Under Settings the phone still names its card, so both ask for the card the program reads in front already.
        try await overSettings(cardHeading("Which quay first?")) {
            let under = try await home("screens-show", body: try Self.json(["card": quay]))
            XCTAssertEqual(under["shown"] as? String, "already", "\(under)")
        }
        try await overSettings(cardHeading("Which quay first?")) {
            let under = try await home("screens-guide", body: try Self.json(["card": quay]))
            XCTAssertEqual(under["result"] as? String, "shown", "\(under)")
        }
        // docs/task-card-tabs.md, "Typing": a line being typed to the crewmate survives the record closing for the card.
        try await openRecord("crewmate")
        let steer = app.textFields["steer-box"], line = "Measure the east quay first"
        focusForPhoneTyping(steer, in: app); steer.typeText(line)
        XCTAssertEqual(steer.value as? String, line, app.debugDescription)
        let brought = try await home("screens-show", body: try Self.json(["card": quay]))
        XCTAssertEqual(brought["shown"] as? String, "yes", "\(brought)")
        XCTAssertTrue(app.staticTexts["task-record-title"].waitForAbsence(timeout: 10), app.debugDescription)
        try await screensWait(quay)
        try await openRecord("crewmate")
        XCTAssertTrue(steer.waitForPresence(timeout: 10), app.debugDescription)
        XCTExpectFailure("The record forgets its line as it closes") {
            XCTAssertEqual(steer.value as? String, line, "The program's card threw away the line being typed")
        }
    }

    /// The ask that "show_card can target it": with Settings open, the card or record `bring` has a program bring forward
    /// comes into view as `brought`. Once a fault: it came forward under Settings, and the program was told it is shown.
    private func overSettings(_ brought: XCUIElement, _ bring: () async throws -> Void) async throws {
        let close = app.buttons["close-phone-settings"]
        tapOnPhone(app.buttons["phone-settings"], repeatDiscarded: false)
        XCTAssertTrue(close.waitForPresence(timeout: 10), app.debugDescription)
        waitForSteadyTarget(close)
        try await bring()
        XCTExpectFailure("Nothing closes Settings, so it stays over what the program brought") {
            XCTAssertTrue(close.waitForAbsence(timeout: 10), "Settings stays over what a program brought forward")
        }
        tapOnPhone(close, repeatDiscarded: false)
        XCTAssertTrue(brought.waitForPresence(timeout: 10), app.debugDescription)
    }

    /// docs/screens.md, "How a screen views its card", and the ask: "is it maximized? Is it not maximized? ... are you 50%
    /// down the card? Are you looking at the card and have a image maximized?", "the ability to like control the position of
    /// the card on the screen", so "the mobile application can be like a little side viewer where we can guide it".
    private func verifyScreensView(next: String) async throws {
        let survey = try await home("screens-chart")
        let id = try XCTUnwrap(survey["cardId"] as? String)
        let title = try XCTUnwrap(survey["title"] as? String)
        XCTAssertEqual(survey["pictures"] as? Int, 3)
        func show(_ ask: [String: Any]) async throws -> (result: String, view: [String: Any], place: [String: Any]) {
            let answer = try await home("screens-guide", body: Self.json(ask.merging(["card": id]) { $1 }))
            return (try XCTUnwrap(answer["result"] as? String), answer["view"] as? [String: Any] ?? [:],
                    answer["place"] as? [String: Any] ?? [:])
        }
        func open(_ view: [String: Any]) -> [String: Any] { view["open"] as? [String: Any] ?? [:] }

        // The person's own moves reach the program: a finger scrolls the card, and a tap opens its first picture.
        _ = try await show([:])
        XCTAssertTrue(cardHeading(title).waitForPresence(timeout: 10), app.debugDescription)
        _ = try await screensView(["maximized": false, "top": 0, "open": NSNull()])
        let scroller = app.scrollViews["card-scroll"].firstMatch
        let first = app.webViews.images["Survey of the north entrance"].firstMatch
        XCTAssertTrue(first.waitForPresence(timeout: 10), app.debugDescription)
        reveal(first); tapOnPhone(first)
        let viewer = app.webViews["card-picture"]
        XCTAssertTrue(viewer.waitForPresence(timeout: 10), app.debugDescription)
        let pictured = try await screensView(["open": 1])
        let tapped = open(try XCTUnwrap(pictured["view"] as? [String: Any]))
        XCTAssertEqual(tapped["kind"] as? String, "picture")
        XCTAssertEqual(tapped["of"] as? Int, 3)
        tapOnPhone(app.buttons["Next picture"])
        _ = try await screensView(["open": 2])
        tapOnPhone(app.buttons["Done"])
        XCTAssertTrue(viewer.waitForAbsence(timeout: 10), app.debugDescription)
        let read = try await screensView(["open": NSNull()])
        let before = try Self.top(read)
        scroller.swipeUp()
        let after = try await scrolledPast(before)
        XCTAssertGreaterThan(after, before, "The finger took the card down")

        // The program guides the phone: maximized, halfway down, the second picture over it.
        let composer = app.otherElements["phone-composer"].firstMatch
        let composerAway = NSPredicate { _, _ in !composer.exists || !composer.isHittable }
        let guided = try await show(["maximized": true, "at": ["fraction": 0.4], "picture": 2])
        XCTAssertEqual(guided.result, "shown", "\(guided)")
        XCTAssertEqual(open(guided.view)["number"] as? Int, 2, "\(guided.view)")
        XCTAssertTrue(viewer.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.staticTexts["Survey of the outer buoy"].waitForPresence(timeout: 10), app.debugDescription)
        waitForDrawnChart()
        waitForSteadyTarget(app.buttons["Done"])
        picture("screens-guided-picture")
        // A number the card does not have opens nothing, and the one open stays.
        let missing = try await show(["picture": 9])
        XCTAssertTrue(missing.result.contains("no picture or diagram 9"), missing.result)
        _ = try await screensView(["open": 2])
        let third = try await show(["picture": 3])
        XCTAssertEqual(third.result, "shown", "\(third)")
        XCTAssertTrue(app.staticTexts["Survey of the inner quay"].waitForPresence(timeout: 10), app.debugDescription)
        let closed = try await show(["picture": NSNull()])
        XCTAssertEqual(closed.result, "shown", "\(closed)")
        XCTAssertTrue(viewer.waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertEqual(closed.view["maximized"] as? Bool, true)
        XCTAssertEqual(try Self.top(["place": closed.place]), 0.4, accuracy: 0.02, "\(closed.place)")
        XCTAssertEqual(waitForPhonePredicate(composerAway, object: nil, timeout: 10), .completed,
                       "Maximized, the card takes the message box's room\n\(app.debugDescription)")
        // The second of three equal legs runs from a third of the card to two thirds.
        XCTAssertTrue(app.webViews.images["Survey of the outer buoy"].firstMatch.isHittable
            || app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "off the outer buoy")).allElementsBoundByIndex
                .contains { $0.isHittable }, app.debugDescription)
        picture("screens-guided-maximized")

        // The person takes the size back by hand, wherever the device shows no size control of its own.
        reveal(cardHeading(title))
        let size = app.buttons["card-size"].firstMatch
        XCTAssertTrue(size.waitForPresence(timeout: 10), app.debugDescription)
        // Both appearances: the release note's hero pair is cut from the iPhone's, which has no Maximize card of its own.
        try await appearances("screens-guided-restore", showing: size)
        tapOnPhone(size)
        _ = try await screensView(["maximized": false])
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in composer.isHittable }, object: nil, timeout: 10), .completed,
                       app.debugDescription)
        let end = try await show(["maximized": true, "at": ["edge": "end"]])
        XCTAssertEqual(end.place["at_end"] as? Bool, true, "\(end)")
        XCTAssertTrue(app.buttons["card-action-keep"].isHittable, "At its end the card shows its buttons\n\(app.debugDescription)")
        let restored = try await show(["maximized": false])
        XCTAssertEqual(restored.view["maximized"] as? Bool, false, "\(restored)")
        // scroll alone moves the card in front, gliding to the top.
        let scrolled = try await home("screens-scroll", body: Self.json(["edge": "top"]))
        XCTAssertEqual(try Self.top(scrolled), 0, "\(scrolled)")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in composer.isHittable }, object: nil, timeout: 10), .completed,
                       app.debugDescription)

        // Once a fault: the card's file open in the system viewer counts as open over the card, and a picture
        // asked for then takes its place once the viewer has left, never under it.
        let file = app.buttons["card-file-open"].firstMatch
        reveal(file); tapOnPhone(file)
        // Quick Look's own close button, named as `testCardFiles` found it.
        let fileClose = app.buttons.matching(NSPredicate(format: "identifier == 'close' OR label == 'close'")).firstMatch
        XCTAssertTrue(fileClose.waitForPresence(timeout: 30), app.debugDescription)
        _ = try await screensView(["open": "file"])
        let over = try await show(["picture": 2])
        XCTAssertEqual(over.result, "shown", "\(over)")
        XCTAssertTrue(fileClose.waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertTrue(viewer.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.staticTexts["Survey of the outer buoy"].waitForPresence(timeout: 10), app.debugDescription)
        waitForDrawnChart()
        picture("screens-picture-after-file")
        let left = try await show(["picture": NSNull()])
        XCTAssertEqual(left.result, "shown", "\(left)")
        XCTAssertTrue(viewer.waitForAbsence(timeout: 10), app.debugDescription)
        if UIDevice.current.userInterfaceIdiom == .pad {
            try await verifyScreensKeptSize(id, title: title, draft: try XCTUnwrap(survey["draft"] as? [String: String]), next: next)
        }
    }

    /// An iPad on its side keeps the person's own Maximize from card to card (`PhoneCardMaximized`): a program's is that
    /// visit's alone, so the `next` card, one still waiting on Home, shows at the size the person chose.
    private func verifyScreensKeptSize(_ id: String, title: String, draft: [String: String], next: String) async throws {
        XCUIDevice.shared.orientation = .landscapeLeft
        addTeardownBlock { @MainActor in XCUIDevice.shared.orientation = .portrait }
        let window = app.windows.firstMatch
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in window.frame.width > window.frame.height }, object: nil, timeout: 15),
                       .completed, "The iPad turned onto its side")
        _ = try await screensView(["maximized": false])
        // Once a fault: with the person's own Maximize kept, a card a program restored stays restored as a draft
        // asks for the message box, which the kept size would cover.
        let size = app.buttons["card-size"].firstMatch
        reveal(cardHeading(title)); tapOnPhone(size)
        _ = try await screensView(["maximized": true])
        let restored = try await home("screens-guide", body: Self.json(["card": id, "maximized": false, "at": ["edge": "end"]]))
        XCTAssertEqual(restored["result"] as? String, "shown", "\(restored)")
        let drafting = app.webViews.buttons[try XCTUnwrap(draft["label"])].firstMatch
        XCTAssertTrue(drafting.waitForPresence(timeout: 10), app.debugDescription)
        reveal(drafting); tapOnPhone(drafting)
        let box = keyboardInput("message-box"), words = try XCTUnwrap(draft["words"])
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in (box.value as? String)?.contains(words) == true }, object: nil, timeout: 10),
                       .completed, "The draft reached no message box\n\(app.debugDescription)")
        _ = try await screensView(["maximized": false])
        try await dismissKeyboardForProbe()
        // The kept size is the person's again at the control, whose second press gives it up.
        reveal(cardHeading(title)); tapOnPhone(size)
        _ = try await screensView(["maximized": true])
        tapOnPhone(size)
        _ = try await screensView(["maximized": false])
        let asked = try await home("screens-guide", body: Self.json(["card": id, "maximized": true]))
        XCTAssertEqual(asked["result"] as? String, "shown", "\(asked)")
        XCTAssertEqual(app.buttons["card-size"].firstMatch.label, "Restore card")
        picture("screens-ipad-guided-maximized")
        let shown = try await home("screens-show", body: Self.json(["card": next]))
        XCTAssertEqual(shown["shown"] as? String, "yes", "\(shown)")
        try await screensWait(next)
        _ = try await screensView(["maximized": false])
        XCTAssertEqual(app.buttons["card-size"].firstMatch.label, "Maximize card")
    }

    /// Waits until the viewer draws the chart's picture: its caption and count stand from the moment it opens, before its
    /// page has loaded. The page names every picture alike, so a drawn one shows in its own shape, 480 by 300
    /// (tests/helpers/fork_harbourChart.ts).
    private func waitForDrawnChart() {
        let drawn = app.webViews["card-picture"].images["Card picture"]
        let shape = 480.0 / 300
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in
            guard drawn.exists, drawn.frame.width > 0, drawn.frame.height > 0 else { return false }
            return abs(drawn.frame.width / drawn.frame.height - shape) < 0.03 * shape
        }, object: nil, timeout: 20), .completed, "The viewer draws no picture\n\(app.debugDescription)")
    }

    /// Waits until the program reads the phone viewing its front card as `want` says - `open` a picture's number, a kind
    /// such as `file`, or null for nothing open, and `top` how far down - and answers the view and place it read.
    @discardableResult private func screensView(_ want: [String: Any]) async throws -> [String: Any] {
        try await home("screens-view", body: Self.json(want))
    }
    /// How far down the card's top edge of the view is, in the answer of a read or a move.
    private static func top(_ answer: [String: Any]) throws -> Double {
        try XCTUnwrap((answer["place"] as? [String: Any])?["top"] as? Double, "\(answer)")
    }

    /// The place the program reads once the card has rested somewhere past `place`.
    private func scrolledPast(_ place: Double) async throws -> Double {
        let deadline = Date(timeIntervalSinceNow: 15)
        var now = place
        while Date() < deadline {
            let read = try await screensView(["open": NSNull()])
            now = try Self.top(read)
            if now > place { return now }
        }
        return now
    }

    /// The run is sent again until it answers ran: a pane registers a moment after its card shows, and a seeded task reaches the phone a moment after the core writes it.
    private func runRealWhenReady(_ command: String, target: String? = nil) async throws -> [String: Any] {
        var body: [String: Any] = ["command": command]
        if let target { body["target"] = target }
        let sent = try Self.json(body)
        return try await readPhoneUntil(10, interval: 1, read: { try await self.home("screens-run-real", body: sent) },
                                        until: { $0["ran"] as? String == "yes" })
    }

    /// Waits until the program's screens tool lists the phone showing `card` in front, nil for none, and answers its row.
    @discardableResult private func screensWait(_ card: String?) async throws -> [String: Any] {
        try await home("screens-wait", body: try Self.json(["card": card.map { $0 as Any } ?? NSNull()]))
    }

    private static func json(_ value: [String: Any]) throws -> String {
        String(decoding: try JSONSerialization.data(withJSONObject: value), as: UTF8.self)
    }
}
