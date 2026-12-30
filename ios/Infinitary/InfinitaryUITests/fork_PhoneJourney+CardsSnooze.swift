import XCTest

/// The cards-snooze part (scripts/phone-test-plan.ts): its test and the steps only it takes.
extension PhoneJourney {
    /// FORK-440's answer 3, the captain's pick: "hold or right-click the minus" opens the time menu on the pointer and
    /// touch screens, built for the phone with Shift-Command-S from a hardware keyboard.
    /// Data: the test home's hero card, a decision on Home, with its real core taking `inf:cards:snooze`.
    /// Completion: a hold on the card's minus opens a menu of times with 1 hour and Tomorrow; 1 hour makes the card leave
    /// Home at the tap, and the computer holds it put aside with a return time about an hour out; Tasks lists it under
    /// Waiting on you saying Snoozed until that time, and a tap on its row brings it back on Home and clears the time on
    /// the computer; on an iPad, Shift-Command-S opens the same menu.
    func testCardSnooze() async throws {
        try await launchJoined()
        let hero = try await home("hero-card")
        let title = try XCTUnwrap(hero["title"] as? String)
        showCard(title)
        waitForShownBodyRevealed()
        let minus = app.buttons["put-aside-card"]
        XCTAssertTrue(minus.waitForPresence(timeout: 10), app.debugDescription)
        reveal(minus)
        minus.press(forDuration: 1.2)
        let hour = app.buttons["snooze-hour"].firstMatch
        XCTAssertTrue(hour.waitForPresence(timeout: 10), "A hold on the minus opens the time menu\n\(app.debugDescription)")
        XCTAssertTrue(app.buttons["snooze-tomorrow"].firstMatch.exists, app.debugDescription)
        picture("0-snooze-menu")
        let before = Date().timeIntervalSince1970 * 1000
        tapOnPhone(hour)
        XCTAssertTrue(cardHeading(title).waitForAbsence(timeout: 10), "The card leaves Home at the tap\n\(app.debugDescription)")
        let kept = try await home("hero-state", method: "GET")
        let card = try XCTUnwrap(kept["card"] as? [String: Any])
        XCTAssertEqual(card["minimized"] as? Bool, true, "The computer holds the card put aside")
        let until = try XCTUnwrap(card["snoozedUntil"] as? Double, "The computer holds a return time: \(card)")
        XCTAssertEqual(until, before + 3_600_000, accuracy: 120_000, "1 hour returns the card an hour from the tap")

        tab("Tasks")
        let row = app.buttons.matching(identifier: "minimized-card").matching(NSPredicate(format: "label == %@", title)).firstMatch
        XCTAssertTrue(row.waitForPresence(timeout: 10), app.debugDescription)
        let said = NSPredicate { _, _ in (row.value as? String)?.hasPrefix("Snoozed until") == true }
        XCTAssertEqual(waitForPhonePredicate(said, object: nil, timeout: 10), .completed,
                       "The row says when the card returns: \(String(describing: row.value))\n\(app.debugDescription)")
        picture("1-tasks-snoozed-until")
        tapOnPhone(row)
        XCTAssertTrue(cardHeading(title).waitForPresence(timeout: 10), "A tap brings the card back early")
        let back = try await home("hero-state", method: "GET")
        let returned = try XCTUnwrap(back["card"] as? [String: Any])
        XCTAssertNil(returned["minimized"], "The computer holds it on the stack again")
        XCTAssertNil(returned["snoozedUntil"], "Bringing it back ends the snooze")

        // A hardware keyboard opens the same menu; XCTest's typist reaches the iPad's keyboard and not the iPhone's.
        if UIDevice.current.userInterfaceIdiom == .pad {
            waitForShownBodyRevealed()
            app.typeKey("s", modifierFlags: [.command, .shift])
            XCTAssertTrue(app.buttons["snooze-hour"].firstMatch.waitForPresence(timeout: 10), "Shift-Command-S opens the time menu\n\(app.debugDescription)")
        }
    }
}
