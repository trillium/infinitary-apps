import XCTest

/// The call part's steps for Keep a call going in the background (`PhoneBackgroundCall`, docs/ios.md), the captain's
/// ask for the iPhone that a call go on after the app is minimized. The simulator never suspends an app and the app's
/// stand-in sound speaks a steady tone, so these show what the app ends and what it keeps when it leaves the screen,
/// never that iOS lets a real iPhone's microphone go on.
extension PhoneJourney {
    /// The background time these steps give the app (`INFINITARY_TEST_BACKGROUND_TIME`), at whose end a phone that took
    /// its leave closes its connection, and how long a trip away lasts to be past it.
    private static let awayBackgroundTime = 4, pastBackgroundTime: TimeInterval = 7

    private var awayCallStart: XCUIElement { app.buttons["call-start"] }
    private var awayCallProblem: XCUIElement { app.staticTexts["call-problem"] }

    /// Settings → Appearance, Keep a call going in the background: turned by a tap, or on an iPad by keys, where the
    /// page opens on Theme and the down arrow passes Language, Swipe to decide, More room for cards, Read cards aloud,
    /// Highlight each sentence (shown while Read cards aloud is on, as it ships) and Show a pin on each task on its
    /// way. It ships on, and the call part turns it off before its step that leaves the app, where a call ends as
    /// the app leaves.
    func turnBackgroundCall(on: Bool, byKeys: Bool = false) {
        chromeBackOnPhone(in: app)
        tapOnPhone(app.buttons["phone-settings"])
        showThisPhoneSide()
        let appearance = app.buttons["phone-settings-appearance"]
        XCTAssertTrue(appearance.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(appearance)
        let toggle = app.switches["phone-background-call"].firstMatch
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(toggle.value as? String, on ? "0" : "1", "The switch reads the choice kept on this device")
        if byKeys {
            waitForSteadyTarget(phoneThemeTiles)
            let arrows = app.switches["phone-read-highlight"].exists ? 7 : 6
            for _ in 0..<arrows { app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: []) }
            app.typeKey(" ", modifierFlags: [])
            XCTAssertTrue(toggle.isHittable, "The arrows bring the switch into view")
        } else { tapOnPhone(toggle) }
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == %@", on ? "1" : "0"), object: toggle, timeout: 10), .completed,
                       "Keep a call going in the background never read \(on ? "on" : "off")")
        waitForSteadyTarget(toggle)
        picture(on ? "call-background-settings-on" : "call-background-settings-off")
        closeComputerDetails()
    }

    /// With the switch on, as it ships: a call goes on while the app is away past its background time and is still on
    /// when the app comes back, and one the voice ends while the app is away is over on the phone too, which then lets
    /// its connection go and is in reach again when opened.
    func callGoesOnAway() async throws {
        app.terminate()
        app.launchEnvironment.removeValue(forKey: "INFINITARY_TEST_CALL_REFUSED")
        app.launchEnvironment["INFINITARY_TEST_BACKGROUND_TIME"] = String(Self.awayBackgroundTime)
        try await launchPhoneApp(app)
        reach("Live", timeout: 20)
        turnBackgroundCall(on: true, byKeys: UIDevice.current.userInterfaceIdiom == .pad)

        let before = try await callState()
        let opened = before.opened + 1
        XCTAssertTrue(awayCallStart.waitForPresence(timeout: 30), app.debugDescription)
        tapOnPhone(awayCallStart)
        awayCallIsOn()
        try await callReads("The voice hears the phone") { $0.opened == opened && $0.closed == before.closed && $0.loud > before.loud }

        // Home, past the background time, and back: the call is as it was left, with what the voice said meanwhile.
        _ = try await home("call-heard", body: #"{"words":"Stay with me.","item":"away-1"}"#)
        try await stayAway(opened: opened, closed: before.closed)
        let said = "I am still here."
        _ = try await home("call-say", body: #"{"words":"\#(said)","seconds":1}"#)
        app.activate()
        awayCallIsOn()
        XCTAssertFalse(awayCallProblem.exists, "A call that went on says nothing about leaving the app")
        let line = app.descendants(matching: .any).matching(identifier: "last-turn-reply").firstMatch
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label BEGINSWITH %@", said), object: line, timeout: 10), .completed,
                       "What the voice said while the app was away never stood on its line: \(app.debugDescription)")
        picture("call-back-from-away")

        // Away again, and the voice hangs up: the phone ends the call there and lets its connection go.
        try await stayAway(opened: opened, closed: before.closed)
        _ = try await home("call-hang-up")
        _ = try await home("disconnected", budget: 90)
        app.activate()
        reach("Live", timeout: 30)
        XCTAssertTrue(awayCallProblem.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(awayCallProblem.label, "The call dropped.")
        XCTAssertFalse(app.staticTexts["call-time"].exists, "A call the voice ended while the app was away still counts its time")
        XCTAssertTrue(awayCallStart.waitForPresence(timeout: 30), "The Call button is back")
        try await callReads("The call the voice ended is closed, and no other was opened") { $0.opened == opened && $0.closed == before.closed + 1 }
    }

    /// The call's row counts its time, so the call is on.
    private func awayCallIsOn() {
        XCTAssertTrue(app.staticTexts["call-time"].waitForPresence(timeout: 20), app.debugDescription)
    }

    /// Presses Home and stays away past the app's background time. The call stays open at the voice all the while, and
    /// the voice goes on hearing the phone after that time is over.
    private func stayAway(opened: Int, closed: Int) async throws {
        XCUIDevice.shared.press(.home)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in self.app.state != .runningForeground }, object: nil, timeout: 10), .completed, "Home leaves the app")
        try await staysTrue(Self.pastBackgroundTime, "The call ended while the app was away") {
            let now = try await self.callState()
            return now.opened == opened && now.closed == closed
        }
        let late = try await callState()
        try await callReads("The voice hears the phone past the app's background time") {
            $0.opened == opened && $0.closed == closed && $0.loud > late.loud
        }
    }
}
