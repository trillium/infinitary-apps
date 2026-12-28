import XCTest

/// "The pin on a task's record" (docs/ios.md): the talk-tasks part's steps for the record's pin and its switch. The row's
/// long press runs between the two, so it is checked with the switch off.
extension PhoneJourney {
    private var recordPin: XCUIElement { app.buttons["record-pin"] }
    private var pinnedGroup: XCUIElement { app.descendants(matching: .any).matching(identifier: "group-pinned").firstMatch }

    /// A fresh install shows the pin; its switch takes it off the record, and off is kept across a launch.
    func turnRecordPinOff(on id: String) async throws {
        openRecord(id)
        XCTAssertTrue(recordPin.waitForPresence(timeout: 10), "The record shows its pin until a person turns it off")
        tapOnPhone(app.buttons["close-record"])
        XCTAssertTrue(recordPin.waitForAbsence(timeout: 10), app.debugDescription)
        turnRecordPin(on: false)
        app.terminate(); try await launchPhoneApp(app)
        reach("Live", timeout: 20)
        tab("Tasks", repeatDiscarded: false)
        // A launch brings the groups back folded.
        let backlog = app.buttons["group-backlog"]
        XCTAssertTrue(backlog.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(backlog)
        openRecord(id)
        waitForSteadyTarget(app.staticTexts["task-record-title"])
        XCTAssertFalse(recordPin.exists, "With its switch off the record shows no pin, a launch later too")
        picture("task-record-pin-off")
        closeRecord()
    }

    /// Turned on again, the pin pins and unpins open work and a Done task as the Mac record's does, the computer's own
    /// task says so, and a refusal gives the pin back and says why.
    func pinFromRecord(work: String, done: String) async throws {
        let byKeys = UIDevice.current.userInterfaceIdiom == .pad
        turnRecordPin(on: true, byKeys: byKeys)
        openRecord(work)
        try await pressRecordPin(work, pictured: true)
        let task = try await home("talk-state", method: "GET")["task"] as? [String: Any]
        XCTAssertNotNil(task?["pinnedAt"] as? Double, "The computer holds the task pinned: \(String(describing: task?["pinnedAt"]))")
        closeRecord()
        listedOncePinned(work)
        picture("tasks-pinned-from-record")
        openRecord(work)
        try await pressRecordPin(work, byKeys: byKeys)
        let after = try await home("talk-state", method: "GET")["task"] as? [String: Any]
        XCTAssertNil(after?["pinnedAt"] as? Double, "The computer holds the task unpinned")

        let refusal = "This task changed on your computer. Look at it again."
        _ = try await home("refuse-next-change", body: #"{"channel":"inf:task:pin","words":"\#(refusal)"}"#)
        let label = recordPin.label
        tapOnPhone(recordPin)
        let problem = app.staticTexts["task-problem"]
        XCTAssertTrue(problem.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(problem.label, refusal)
        XCTAssertEqual(recordPin.label, label, "A refused pin reads as the computer holds the task")
        picture("task-record-pin-refused")
        closeRecord()
        XCTAssertFalse(pinnedGroup.exists, "Nothing is pinned after Unpin and a refusal")

        openRecord(done)
        try await pressRecordPin(done)
        closeRecord()
        listedOncePinned(done)
        openRecord(done)
        try await pressRecordPin(done)
        closeRecord()
        XCTAssertTrue(pinnedGroup.waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.buttons["task-\(done)"].waitForPresence(timeout: 10), "Unpinned, it lists under Done again")
    }

    /// The Crewmate tab opens at its end, where the pin's row can be out of sight: Tab brings the record back to the pin
    /// it rings. Called while the computer holds a steer, so the answer to it then arrives with the ring on.
    func ringRecordPinFromCrewmateEnd() {
        // Leaving the tab lets go of the message box, which otherwise keeps Tab.
        tapOnPhone(app.buttons["record-tab-info"])
        tapOnPhone(app.buttons["record-tab-crewmate"])
        XCTAssertTrue(app.staticTexts["crew-sending"].waitForPresence(timeout: 10), app.debugDescription)
        app.typeKey("\t", modifierFlags: [])
        recordPinInView("Tab brings the pin it rings into view")
        picture("crewmate-pin-focused")
    }

    /// The answer's new lines leave the ringed pin where it is, though the tab follows its end otherwise. Then the brief
    /// unfolds, so the pin's row is far enough away for the list to drop it: scrolling there takes the ring off, and one
    /// Tab brings both back.
    func recordPinStaysReachable() {
        // The sending line is below the fold here. Stop stays dim until the answered steer's lines are read.
        let stop = app.buttons["crew-stop"]
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in !stop.exists || stop.isEnabled }, object: nil, timeout: 20), .completed)
        recordPinInView("A new line leaves the ringed pin in view")
        tapOnPhone(app.buttons["The brief"].firstMatch)
        let foot = app.staticTexts["crew-status"].coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 60, dy: -60))
        for _ in 0..<3 {
            foot.press(forDuration: 0.05, thenDragTo: foot.withOffset(CGVector(dx: 0, dy: -380)), withVelocity: .fast, thenHoldForDuration: 0)
        }
        XCTAssertTrue(waitForPhonePredicate(NSPredicate { _, _ in !self.recordPinShows }, object: nil, timeout: 10) == .completed,
                      "The record scrolls its pin out of sight")
        app.typeKey("\t", modifierFlags: [])
        recordPinInView("Tab reaches the pin however far away it is")
    }

    /// Below the sheet's bar: a row scrolled up under the bar, or past the sheet's edge, still reads a frame.
    private var recordPinShows: Bool { recordPin.exists && recordPin.frame.midY > app.buttons["close-record"].frame.maxY }

    private func recordPinInView(_ why: String) {
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in self.recordPinShows }, object: nil, timeout: 10), .completed, why)
    }

    /// One press, read from the pin's name and its selected state, which turn at the tap while the computer still holds
    /// the change and stay so once it answered. By keys, the record has just opened with nothing focused, so one Tab
    /// reaches the pin and Return presses it.
    private func pressRecordPin(_ id: String, pictured: Bool = false, byKeys: Bool = false) async throws {
        XCTAssertTrue(recordPin.waitForPresence(timeout: 10), app.debugDescription)
        let key = app.staticTexts["task-record-key"].label
        let pinning = recordPin.label == "Pin \(key)"
        XCTAssertEqual(recordPin.label, pinning ? "Pin \(key)" : "Unpin \(key)")
        XCTAssertEqual(recordPin.isSelected, !pinning)
        if pictured { try await appearances("task-record-pin", showing: recordPin) }
        _ = try await home("hold-card-action", body: #"{"channel":"inf:task:pin"}"#)
        if byKeys {
            app.typeKey("\t", modifierFlags: [])
            picture("task-record-pin-focused")
            app.typeKey("\n", modifierFlags: [])
        } else { tapOnPhone(recordPin) }
        _ = try await home("card-action-held")
        let turned = NSPredicate(format: "label == %@ AND selected == %@", "\(pinning ? "Unpin" : "Pin") \(key)", NSNumber(value: pinning))
        XCTAssertEqual(waitForPhonePredicate(turned, object: recordPin, timeout: 10), .completed, "The pin turns at the tap: \(recordPin.label)")
        _ = try await home("release-card-action")
        let sent = try await home("talk-state", method: "GET")["writes"] as? [[String: Any]]
        let last = try XCTUnwrap(sent?.last { $0["channel"] as? String == "inf:task:pin" }?["args"] as? [Any])
        XCTAssertEqual(last.first as? String, id)
        XCTAssertEqual(last.last as? Bool, pinning)
        XCTAssertEqual(waitForPhonePredicate(turned, object: recordPin, timeout: 10), .completed, "The pin keeps what the computer took: \(recordPin.label)")
        if pictured { try await appearances("task-record-pinned", showing: recordPin) }
    }

    private func listedOncePinned(_ id: String) {
        XCTAssertTrue(pinnedGroup.waitForPresence(timeout: 10), app.debugDescription)
        let rows = app.buttons.matching(identifier: "task-\(id)")
        XCTAssertTrue(rows.firstMatch.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(rows.count, 1, "The pinned task lists once")
        XCTAssertLessThan(pinnedGroup.frame.minY, rows.firstMatch.frame.minY, "The row lists under Pinned")
        XCTAssertLessThan(rows.firstMatch.frame.minY, app.buttons["group-backlog"].frame.minY, "Pinned sits above every group")
    }

    private func openRecord(_ id: String) {
        let row = app.buttons["task-\(id)"]
        XCTAssertTrue(row.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(row)
        XCTAssertTrue(app.staticTexts["task-record-key"].waitForPresence(timeout: 10), app.debugDescription)
    }

    private func closeRecord() {
        tapOnPhone(app.buttons["close-record"])
        XCTAssertTrue(app.staticTexts["task-record-key"].waitForAbsence(timeout: 10), app.debugDescription)
    }

    /// By keys, the page opens on Theme: the down arrow passes Language, Swipe to decide, More room for cards, Read cards
    /// aloud and, while that is on, Highlight each sentence on its way.
    private func turnRecordPin(on: Bool, byKeys: Bool = false) {
        tapOnPhone(app.buttons["phone-settings"])
        showThisPhoneSide()
        let appearance = app.buttons["phone-settings-appearance"]
        XCTAssertTrue(appearance.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(appearance)
        let toggle = app.switches["phone-record-pin"].firstMatch
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(toggle.value as? String, on ? "0" : "1", "The switch reads the choice kept on this device")
        if byKeys {
            waitForSteadyTarget(phoneThemeTiles)
            let arrows = app.switches["phone-read-highlight"].exists ? 6 : 5
            for _ in 0..<arrows { app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: []) }
            app.typeKey(" ", modifierFlags: [])
            XCTAssertTrue(toggle.isHittable, "The arrows bring the switch into view")
        } else { tapOnPhone(toggle) }
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == %@", on ? "1" : "0"), object: toggle, timeout: 10), .completed)
        waitForSteadyTarget(toggle)
        picture(on ? "record-pin-settings-on" : "record-pin-settings-off")
        closeComputerDetails()
    }
}
