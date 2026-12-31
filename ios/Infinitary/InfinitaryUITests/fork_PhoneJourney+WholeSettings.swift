import XCTest

/// Settings → All settings (docs/helper/fork_whole-settings.md): every setting of the first mate's computer as rows
/// the computer serves, under its own Settings sections. A part of its own, on a home as every other part's: the row
/// in the Settings list, a switch turned in its list, a choice and a typed number saved from a row's own page, a
/// value the computer refuses, the keys, a switch whose turning on is an agreement, this device's own switch, which
/// leaves the page asking the computer nothing while it is off, and the settings the page leaves out with Secrets
/// among them.
/// Resources: this part's own simulator and test home; no account, sign-in or signing material.
extension PhoneJourney {
    func testWholeSettings() async throws {
        try await launchFresh()
        try await join()
        tapOnPhone(app.buttons["phone-settings"], repeatDiscarded: false)
        let row = app.buttons["phone-settings-whole"]
        wholeBringIntoView(row)
        // The last row of the First mate side, under Community.
        XCTAssertLessThan(app.buttons["phone-settings-community"].frame.maxY, row.frame.minY + 1)
        wholeShows(row, "All settings")
        wholeShows(row, "On")
        picture("whole-settings-row")
        tapOnPhone(row, repeatDiscarded: false)

        // The first page: this device's switch, the computer's sections that hold a row, and what is left out.
        let toggle = app.switches["whole-switch"]
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(toggle.value as? String, "1", "All settings starts on")
        let sections = ["general", "appearance", "keyboard", "projects", "subscriptions", "usage", "automation", "integrations", "devices"]
            .map { app.buttons["whole-section-\($0)"] }
        for section in sections { XCTAssertTrue(section.waitForPresence(timeout: 20), "\(section)\n\(app.debugDescription)") }
        for (above, below) in zip(sections, sections.dropFirst()) { XCTAssertLessThan(above.frame.maxY, below.frame.minY + 1, "\(above) sits above \(below)") }
        XCTAssertFalse(app.buttons["whole-section-secrets"].exists, "Secrets offers no row")
        wholeShows(sections[1], "Appearance")
        wholeShows(wholePart("whole-switch-hint"), "Test Mac mini")
        waitForSteadyTarget(sections[0])
        try await appearances("whole-settings", showing: sections[0])

        // A switch turns in its list, and the computer's own owner of the setting keeps it.
        tapOnPhone(sections[4], repeatDiscarded: false)
        let early = app.switches["whole-row-early-reset"]
        XCTAssertTrue(early.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(app.staticTexts["phone-settings-page-name"].label, "Intelligence")
        wholeBringIntoView(early)
        XCTAssertEqual(early.value as? String, "1")
        try await wholeKeeps("earlyReset", "true")
        waitForSteadyTarget(early)
        picture("whole-settings-section")
        toggleOnPhone(early, repeatDiscarded: false)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in early.value as? String == "0" }, object: nil, timeout: 20), .completed, app.debugDescription)
        try await wholeKeeps("earlyReset", "false")
        try await wholeBack()
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)

        // A choice: the row's own page says what the computer keeps, its choices open under it, and Save sends it.
        tapOnPhone(sections[1], repeatDiscarded: false)
        let size = app.buttons["whole-row-window-size"]
        XCTAssertTrue(size.waitForPresence(timeout: 10), app.debugDescription)
        wholeShows(size, "100")
        tapOnPhone(size, repeatDiscarded: false)
        let save = app.buttons["whole-save"]
        XCTAssertTrue(save.waitForPresence(timeout: 10), app.debugDescription)
        wholeShows(wholePart("whole-now"), "size: 100")
        let pick = app.buttons["whole-field-size"]
        tapOnPhone(pick, repeatDiscarded: false)
        let bigger = app.buttons["whole-option-110"]
        XCTAssertTrue(bigger.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.buttons["whole-option-100"].isSelected, "The computer's own choice is marked")
        waitForSteadyTarget(bigger)
        picture("whole-settings-choices")
        tapOnPhone(bigger, repeatDiscarded: false)
        XCTAssertTrue(save.waitForPresence(timeout: 10), app.debugDescription)
        wholeShows(pick, "110")
        try await wholeKeeps("size", "100")
        waitForSteadyTarget(save)
        picture("whole-settings-row-page")
        tapOnPhone(save, repeatDiscarded: false)
        // Saved, the row's page closes onto its list, whose row reads the new value.
        XCTAssertTrue(size.waitForPresence(timeout: 20), app.debugDescription)
        wholeShows(size, "110")
        try await wholeKeeps("size", "110")

        // A typed number: a value the computer refuses stays on the page under the computer's own words, and one it
        // takes is kept there.
        let wash = app.buttons["whole-row-window-wash"]
        wholeBringIntoView(wash)
        tapOnPhone(wash, repeatDiscarded: false)
        let strength = app.textFields["whole-field-strength"]
        XCTAssertTrue(strength.waitForPresence(timeout: 10), app.debugDescription)
        let before = (strength.value as? String) ?? ""
        focusForPhoneTyping(strength, in: app)
        strength.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: before.count) + "400")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in save.isEnabled }, object: nil, timeout: 10), .completed, app.debugDescription)
        tapOnPhone(save, repeatDiscarded: false)
        let problem = app.staticTexts["phone-settings-problem"]
        XCTAssertTrue(problem.waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertTrue(problem.label.contains("100"), problem.label)
        wholeBringIntoView(problem)
        picture("whole-settings-refused")
        // The refused field takes the keyboard again, and Return in it saves as Save does.
        focusForPhoneTyping(strength, in: app)
        strength.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 3) + "60\n")
        XCTAssertTrue(wash.waitForPresence(timeout: 20), app.debugDescription)
        wholeShows(wash, "60")
        try await wholeKeeps("washStrength", "60")
        try await wholeBack()

        // Down from the switch rests on General and Return opens it.
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        wholeBringIntoView(toggle)
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        XCTAssertTrue(wholePart("phone-settings-ring-whole-section-general").waitForPresence(timeout: 10), app.debugDescription)
        app.typeKey("\n", modifierFlags: [])
        XCTAssertTrue(app.switches["whole-row-words-act-like-clicks"].waitForPresence(timeout: 10), app.debugDescription)
        // Diagnostics is an agreement the computer shows: the phone turns it off, and cannot turn it on again.
        let diagnostics = app.switches["whole-row-diagnostics"]
        wholeBringIntoView(diagnostics)
        if diagnostics.value as? String == "1" { toggleOnPhone(diagnostics, repeatDiscarded: false) }
        let offForGood = NSPredicate { _, _ in diagnostics.value as? String == "0" && !diagnostics.isEnabled }
        XCTAssertEqual(waitForPhonePredicate(offForGood, object: nil, timeout: 20), .completed, app.debugDescription)
        XCTAssertTrue(wholePart("whole-agrees").waitForPresence(timeout: 10), app.debugDescription)
        picture("whole-settings-agreement")
        try await wholeBack()

        // This device's own switch: off, the rows go and the list's row says Off; on, they come back.
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        wholeBringIntoView(toggle)
        toggleOnPhone(toggle, repeatDiscarded: false)
        XCTAssertTrue(wholePart("whole-off").waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(sections[0].waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertFalse(app.buttons["whole-left-out"].exists)
        picture("whole-settings-off")
        try await wholeBack()
        wholeShows(row, "Off")
        tapOnPhone(row, repeatDiscarded: false)
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(toggle.value as? String, "0", "The switch is kept across the page")
        toggleOnPhone(toggle, repeatDiscarded: false)
        XCTAssertTrue(sections[0].waitForPresence(timeout: 20), app.debugDescription)

        // What the page leaves out, each with its reason; Secrets is among them and offers no row anywhere. Its rows
        // lie far down the list, so they are read where they are.
        let leftOut = app.buttons["whole-left-out"]
        wholeBringIntoView(leftOut)
        tapOnPhone(leftOut, repeatDiscarded: false)
        XCTAssertTrue(wholePart("whole-left-out-hint").waitForPresence(timeout: 10), app.debugDescription)
        let hooks = wholePart("whole-left-hooks")
        XCTAssertTrue(hooks.waitForPresence(timeout: 10), app.debugDescription)
        wholeShows(hooks, "It needs the computer itself")
        wholeShows(wholePart("whole-left-secret-forget"), "never to a phone")
        picture("whole-settings-left-out")
    }

    private func wholePart(_ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    private func wholeWords(_ element: XCUIElement) -> String {
        guard element.exists else { return "" }
        return ([element.label] + element.descendants(matching: .staticText).allElementsBoundByIndex.map(\.label)).joined(separator: "\n")
    }

    private func wholeShows(_ element: XCUIElement, _ words: String, file: StaticString = #filePath, line: UInt = #line) {
        let says = NSPredicate { _, _ in self.wholeWords(element).contains(words) }
        XCTAssertEqual(waitForPhonePredicate(says, object: nil, timeout: 20), .completed,
                       "\(words) is not in \(wholeWords(element))\n\(app.debugDescription)", file: file, line: line)
    }

    /// Scrolls the page, towards where the element lies, until it can be pressed; a slow drag, so the page settles
    /// where it stops.
    private func wholeBringIntoView(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForPresence(timeout: 10), app.debugDescription, file: file, line: line)
        let middle = app.windows.firstMatch.frame.midY
        for _ in 0..<12 where !element.isHittable {
            if element.frame.midY < middle { app.swipeDown(velocity: .slow) } else { app.swipeUp(velocity: .slow) }
        }
        XCTAssertTrue(element.isHittable, "\(element) never came into view\n\(app.debugDescription)", file: file, line: line)
        waitForSteadyTarget(element)
    }

    /// Command-[ goes back one page, as the top bar's Back does.
    private func wholeBack() async throws {
        let back = app.buttons["phone-settings-back"]
        XCTAssertTrue(back.waitForPresence(timeout: 10), app.debugDescription)
        waitForSteadyTarget(back)
        try await pressPhoneKey("[", modifiers: .command, in: app)
    }

    /// What the computer holds of a setting this journey changes, read from the setting's own owner there.
    private func wholeKeeps(_ name: String, _ expected: String, file: StaticString = #filePath, line: UInt = #line) async throws {
        let kept = try await readPhoneUntil(30, read: { try await self.wholeHeld(name) }, until: { $0 == expected })
        XCTAssertEqual(kept, expected, name, file: file, line: line)
    }

    private func wholeHeld(_ name: String) async throws -> String {
        let state = try await home("settings-state", method: "GET")
        let value = (state["whole"] as? [String: Any])?[name]
        if let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() { return number.boolValue ? "true" : "false" }
        if let number = value as? NSNumber { return number.stringValue }
        return String(describing: value)
    }
}
