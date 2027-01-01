import XCTest

/// The push-own part (scripts/phone-test-plan.ts), the captain's "Fix this for our release": the fork's own iPhone
/// builds get card pushes from the computer itself (docs/ios.md, "Card pushes in the fork's builds").
extension PhoneJourney {
    /// Intent: the phone asks once, its Notifications page says what is missing while the computer has no Apple push key
    /// and On once it has one, its switch stops and starts the computer's sending, and a new card reaches the closed app
    /// as a notification whose tap opens it. Data: the test home's real push records, sender and cards; a stand-in for
    /// Apple's push service (tests/helpers/fork_phoneOwnPush.ts), whose alerts the simulator delivers. A simulated push
    /// runs no notification part, so the notification keeps its fallback words; `PhonePushTests` owns opening the card.
    func testOwnCardPushes() async throws {
        app.launchEnvironment["INFINITARY_TEST_PUSH"] = "1"
        app.launchEnvironment["INFINITARY_TEST_PUSH_OWN"] = "1"
        app.launchEnvironment["INFINITARY_TEST_PUSH_ADDRESS"] = (0..<32).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined()
        try await launchFresh()
        try await join()

        let ask = app.alerts["Get a notification for each card?"]
        XCTAssertTrue(ask.waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertFalse(ask.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "Infinitary Labs")).firstMatch.exists,
                       "These pushes never pass Infinitary's relay: \(ask.debugDescription)")
        tapOnPhone(ask.buttons["Turn on"].firstMatch, repeatDiscarded: false)
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let allow = springboard.alerts.buttons["Allow"].firstMatch
        XCTAssertTrue(allow.waitForPresence(timeout: 20), springboard.debugDescription)
        tapOnPhone(allow, repeatDiscarded: false)

        // The computer has no key yet: the page names it, and the row above it says Off though iOS allows notifications.
        tapOnPhone(app.buttons["phone-settings"], repeatDiscarded: false)
        showThisPhoneSide()
        let row = app.buttons["phone-settings-notifications"]
        XCTAssertTrue(row.waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertTrue(row.staticTexts["Off"].waitForPresence(timeout: 20), app.debugDescription)
        tapOnPhone(row, repeatDiscarded: false)
        let state = app.staticTexts["phone-own-push-line"]
        ownPushReads(state, "has no Apple push key yet")
        picture("push-own-no-key")

        // The key arrives on the computer; the phone hears of it the next time Infinitary opens.
        _ = try await home("own-push-key")
        leaveForHomeScreen()
        app.activate()
        ownPushReads(state, "On.")
        try await appearances("push-own-on", showing: state)
        let on = try await home("own-push-state", method: "GET")
        XCTAssertEqual(on["registered"] as? Bool, true, "\(on)")

        // The switch ships on. Off, the computer keeps no address for this phone; on again, it has one.
        let toggle = app.switches["phone-own-push"].firstMatch
        XCTAssertEqual(toggle.value as? String, "1", "The switch ships on")
        tapOnPhone(toggle)
        ownPushReads(state, "Off. New cards show here only while Infinitary is open.")
        // The line changes before the switch has slid across.
        waitForSteadyTarget(toggle)
        picture("push-own-off")
        try await ownPushRegistered(false)
        tapOnPhone(toggle)
        ownPushReads(state, "On.")
        try await ownPushRegistered(true)
        tapOnPhone(app.buttons["close-phone-settings"], repeatDiscarded: false)
        XCTAssertTrue(app.buttons["close-phone-settings"].waitForAbsence(timeout: 10))

        leaveForHomeScreen()
        _ = try await home("review-finding")
        let notification = springboard.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@", "A card is ready")).firstMatch
        XCTAssertTrue(notification.waitForPresence(timeout: 30), springboard.debugDescription)
        // It is there before its banner has slid into view.
        XCTAssertTrue(waitForPhonePress(notification), springboard.debugDescription)
        waitForSteadyTarget(notification)
        picture("push-own-notification")
        let sent = try await home("own-push-state", method: "GET")
        XCTAssertEqual(sent["topics"] as? [String], ["com.trillium.infinitary"], "\(sent)")
        // The relay stand-in beside the home heard nothing: no grant asked, no card posted, no letter left.
        let relay = try await home("push-state", method: "GET")
        XCTAssertEqual([relay["asks"] as? Int, relay["pushes"] as? Int, relay["letters"] as? Int], [0, 0, 0], "\(relay)")

        tapOnPhone(notification, repeatDiscarded: false)
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 20), "\(app.state.rawValue)")
        XCTAssertTrue(app.buttons["phone-settings"].waitForPresence(timeout: 20), app.debugDescription)
    }

    private func ownPushReads(_ state: XCUIElement, _ words: String) {
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "exists == true AND label CONTAINS %@", words), object: state, timeout: 20),
                       .completed, "The page never read \"\(words)\": \(app.debugDescription)")
    }

    private func ownPushRegistered(_ expected: Bool) async throws {
        let last = try await readPhoneUntil(20) { try await self.home("own-push-state", method: "GET") }
            until: { $0["registered"] as? Bool == expected }
        XCTAssertEqual(last["registered"] as? Bool, expected,
                       "The computer never \(expected ? "kept" : "let go of") this phone's address: \(last)")
    }

    /// iOS asks an app still leaving the front whether to show a push, so the caller's next step waits for the background.
    private func leaveForHomeScreen() {
        XCUIDevice.shared.press(.home)
        let away = waitForPhonePredicate(NSPredicate { _, _ in
            [.runningBackground, .runningBackgroundSuspended].contains(self.app.state)
        }, object: nil, timeout: 20)
        XCTAssertEqual(away, .completed, "Infinitary left the front: \(app.state.rawValue)")
    }
}
