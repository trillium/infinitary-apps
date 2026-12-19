import XCTest

/// The screens part (scripts/phone-test-plan.ts): its test and the steps only it takes.
extension PhoneJourney {
    /// docs/screens.md, and the captain: "the ability for an API to have the knowledge of what card is present as the
    /// first card on any given machine including the iPhone" and "the ability to the choices on the card displaying
    /// animations". Data: two decisions on the test home's real core, and a program the captain allowed to see the screens,
    /// read cards and answer them, connected through the core's real connector (tests/helpers/phoneScreens.ts).
    /// Completion: the program reads the phone's front card with its title and buttons, and no card while Tasks shows;
    /// it brings the second card to the phone's front; the press it sends is drawn on that card's button, the others
    /// waiting, until the press ends; and its press through the connector takes the card off the phone. Then, on a survey
    /// several screens long with three pictures, it reads and sets how the phone views the card (`verifyScreensView`). It
    /// fails when the phone says nothing of its front card, says a card while Tasks shows, ignores a program's show, draws
    /// no press or keeps it after it ends, or keeps a card the program answered.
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

        let chose = try await home("screens-choose", body: try Self.json(["button": "book"]))
        XCTAssertEqual(chose["pressed"] as? String, "Book the crane", "\(chose)")
        XCTAssertTrue(cardHeading(secondTitle).waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertTrue(cardHeading(firstTitle).waitForPresence(timeout: 10), app.debugDescription)
        try await screensWait(firstID)

        // This short card fits whole, so it has no place to say.
        let whole = try await screensView(["maximized": false, "open": NSNull()])
        XCTAssertTrue(whole["scroll"] is NSNull, "\(whole)")
        try await verifyScreensView()
    }

    /// docs/screens.md, "How a screen views its card", and the ask: "is it maximized? Is it not maximized? ... are you 50%
    /// down the card? Are you looking at the card and have a image maximized?", "the ability to like control the position of
    /// the card on the screen", so "the mobile application can be like a little side viewer where we can guide it".
    private func verifyScreensView() async throws {
        let survey = try await home("screens-chart")
        let id = try XCTUnwrap(survey["cardId"] as? String)
        let title = try XCTUnwrap(survey["title"] as? String)
        XCTAssertEqual(survey["pictures"] as? Int, 3)
        func show(_ ask: [String: Any]) async throws -> (shown: String, view: [String: Any]) {
            let answer = try await home("screens-show", body: Self.json(ask.merging(["card": id]) { $1 }))
            return (try XCTUnwrap(answer["shown"] as? String), answer["view"] as? [String: Any] ?? [:])
        }
        func open(_ view: [String: Any]) -> [String: Any] { view["open"] as? [String: Any] ?? [:] }

        // The person's own moves reach the program: a finger scrolls the card, and a tap opens its first picture.
        _ = try await show([:])
        XCTAssertTrue(cardHeading(title).waitForPresence(timeout: 10), app.debugDescription)
        _ = try await screensView(["maximized": false, "scroll": 0, "open": NSNull()])
        let scroller = app.scrollViews["card-scroll"].firstMatch
        let first = app.webViews.images["Survey of the north entrance"].firstMatch
        XCTAssertTrue(first.waitForPresence(timeout: 10), app.debugDescription)
        reveal(first); tapOnPhone(first)
        let viewer = app.webViews["card-picture"]
        XCTAssertTrue(viewer.waitForPresence(timeout: 10), app.debugDescription)
        let tapped = open(try await screensView(["open": 1]))
        XCTAssertEqual(tapped["kind"] as? String, "picture")
        XCTAssertEqual(tapped["of"] as? Int, 3)
        tapOnPhone(app.buttons["Next picture"])
        _ = try await screensView(["open": 2])
        tapOnPhone(app.buttons["Done"])
        XCTAssertTrue(viewer.waitForAbsence(timeout: 10), app.debugDescription)
        let read = try await screensView(["open": NSNull()])
        let before = try XCTUnwrap(read["scroll"] as? Double)
        scroller.swipeUp()
        let after = try await scrolledPast(before)
        XCTAssertGreaterThan(after, before, "The finger took the card down")

        // The program guides the phone: maximized, halfway down, the second picture over it.
        let composer = app.otherElements["phone-composer"].firstMatch
        let composerAway = NSPredicate { _, _ in !composer.exists || !composer.isHittable }
        let guided = try await show(["maximized": true, "scroll": 0.5, "picture": 2])
        XCTAssertEqual(guided.shown, "yes", "\(guided.view)")
        XCTAssertEqual(open(guided.view)["number"] as? Int, 2, "\(guided.view)")
        XCTAssertTrue(viewer.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.staticTexts["Survey of the outer buoy"].waitForPresence(timeout: 10), app.debugDescription)
        waitForDrawnChart()
        waitForSteadyTarget(app.buttons["Done"])
        picture("screens-guided-picture")
        // A number the card does not have opens nothing, and the one open stays.
        let missing = try await show(["picture": 9])
        XCTAssertEqual(missing.shown, "not yet")
        XCTAssertEqual(open(missing.view)["number"] as? Int, 2, "\(missing.view)")
        let third = try await show(["picture": 3])
        XCTAssertEqual(third.shown, "yes", "\(third.view)")
        XCTAssertTrue(app.staticTexts["Survey of the inner quay"].waitForPresence(timeout: 10), app.debugDescription)
        let closed = try await show(["picture": NSNull()])
        XCTAssertEqual(closed.shown, "yes", "\(closed.view)")
        XCTAssertTrue(viewer.waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertEqual(closed.view["maximized"] as? Bool, true)
        XCTAssertEqual(try XCTUnwrap(closed.view["scroll"] as? Double), 0.5, accuracy: 0.02, "\(closed.view)")
        XCTAssertEqual(waitForPhonePredicate(composerAway, object: nil, timeout: 10), .completed,
                       "Maximized, the card takes the message box's room\n\(app.debugDescription)")
        // The second of three equal legs stands in the middle of the card.
        XCTAssertTrue(app.webViews.images["Survey of the outer buoy"].firstMatch.isHittable
            || app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "off the outer buoy")).allElementsBoundByIndex
                .contains { $0.isHittable }, app.debugDescription)
        picture("screens-guided-maximized")

        // The person takes the size back by hand, wherever the device shows no size control of its own.
        reveal(cardHeading(title))
        let size = app.buttons["card-size"].firstMatch
        XCTAssertTrue(size.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(size)
        _ = try await screensView(["maximized": false])
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in composer.isHittable }, object: nil, timeout: 10), .completed,
                       app.debugDescription)
        let end = try await show(["maximized": true, "scroll": 1])
        XCTAssertEqual(end.shown, "yes", "\(end.view)")
        XCTAssertTrue(app.buttons["card-action-keep"].isHittable, "At its end the card shows its buttons\n\(app.debugDescription)")
        let restored = try await show(["maximized": false, "scroll": 0])
        XCTAssertEqual(restored.shown, "yes", "\(restored.view)")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in composer.isHittable }, object: nil, timeout: 10), .completed,
                       app.debugDescription)

        // Review of this change: the card's file open in the system viewer counts as open over the card, and a picture
        // asked for then takes its place once the viewer has left, never under it.
        let file = app.buttons["card-file-open"].firstMatch
        reveal(file); tapOnPhone(file)
        // Quick Look's own close button, named as `testCardFiles` found it.
        let fileClose = app.buttons.matching(NSPredicate(format: "identifier == 'close' OR label == 'close'")).firstMatch
        XCTAssertTrue(fileClose.waitForPresence(timeout: 30), app.debugDescription)
        _ = try await screensView(["open": "file"])
        let over = try await show(["picture": 2])
        XCTAssertEqual(over.shown, "yes", "\(over.view)")
        XCTAssertTrue(fileClose.waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertTrue(viewer.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.staticTexts["Survey of the outer buoy"].waitForPresence(timeout: 10), app.debugDescription)
        waitForDrawnChart()
        picture("screens-picture-after-file")
        let left = try await show(["picture": NSNull()])
        XCTAssertEqual(left.shown, "yes", "\(left.view)")
        XCTAssertTrue(viewer.waitForAbsence(timeout: 10), app.debugDescription)
        if UIDevice.current.userInterfaceIdiom == .pad {
            try await verifyScreensKeptSize(id, title: title, draft: try XCTUnwrap(survey["draft"] as? [String: String]))
        }
    }

    /// An iPad on its side keeps the person's own Maximize from card to card (`PhoneCardMaximized`): a program's is that
    /// visit's alone, so the next card shows at the size the person chose.
    private func verifyScreensKeptSize(_ id: String, title: String, draft: [String: String]) async throws {
        XCUIDevice.shared.orientation = .landscapeLeft
        addTeardownBlock { @MainActor in XCUIDevice.shared.orientation = .portrait }
        let window = app.windows.firstMatch
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in window.frame.width > window.frame.height }, object: nil, timeout: 15),
                       .completed, "The iPad turned onto its side")
        _ = try await screensView(["maximized": false])
        // Review of this change: with the person's own Maximize kept, a card a program restored stays restored as a draft
        // asks for the message box, which the kept size would cover.
        let size = app.buttons["card-size"].firstMatch
        reveal(cardHeading(title)); tapOnPhone(size)
        _ = try await screensView(["maximized": true])
        let restored = try await home("screens-show", body: Self.json(["card": id, "maximized": false, "scroll": 1]))
        XCTAssertEqual(restored["shown"] as? String, "yes", "\(restored)")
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
        let asked = try await home("screens-show", body: Self.json(["card": id, "maximized": true]))
        XCTAssertEqual(asked["shown"] as? String, "yes", "\(asked)")
        XCTAssertEqual(app.buttons["card-size"].firstMatch.label, "Restore card")
        picture("screens-ipad-guided-maximized")
        let next = try await home("screens-second")
        let nextID = try XCTUnwrap(next["cardId"] as? String)
        let shown = try await home("screens-show", body: Self.json(["card": nextID]))
        XCTAssertEqual(shown["shown"] as? String, "yes", "\(shown)")
        try await screensWait(nextID)
        _ = try await screensView(["maximized": false])
        XCTAssertEqual(app.buttons["card-size"].firstMatch.label, "Maximize card")
    }

    /// Waits until the viewer draws the chart's picture: its caption and count stand from the moment it opens, before its
    /// page has loaded. The page names every picture alike, so a drawn one shows in its own shape, 480 by 300
    /// (tests/helpers/harbourChart.ts).
    private func waitForDrawnChart() {
        let drawn = app.webViews["card-picture"].images["Card picture"]
        let shape = 480.0 / 300
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in
            guard drawn.exists, drawn.frame.width > 0, drawn.frame.height > 0 else { return false }
            return abs(drawn.frame.width / drawn.frame.height - shape) < 0.03 * shape
        }, object: nil, timeout: 20), .completed, "The viewer draws no picture\n\(app.debugDescription)")
    }

    /// Waits until the program reads the phone viewing its front card as `want` says - `open` a picture's number, a kind
    /// such as `file`, or null for nothing open - and answers the view it read.
    private func screensView(_ want: [String: Any]) async throws -> [String: Any] {
        let answer = try await home("screens-view", body: Self.json(want))
        return try XCTUnwrap(answer["view"] as? [String: Any])
    }

    /// The place the program reads once the card has rested somewhere past `place`.
    private func scrolledPast(_ place: Double) async throws -> Double {
        let deadline = Date(timeIntervalSinceNow: 15)
        var now = place
        while Date() < deadline {
            let read = try await screensView(["open": NSNull()])
            now = try XCTUnwrap(read["scroll"] as? Double)
            if now > place { return now }
        }
        return now
    }

    /// Waits until the program's screens tool lists the phone showing `card` in front, nil for none, and answers its row.
    @discardableResult private func screensWait(_ card: String?) async throws -> [String: Any] {
        try await home("screens-wait", body: try Self.json(["card": card.map { $0 as Any } ?? NSNull()]))
    }

    private static func json(_ value: [String: Any]) throws -> String {
        String(decoding: try JSONSerialization.data(withJSONObject: value), as: UTF8.self)
    }
}
