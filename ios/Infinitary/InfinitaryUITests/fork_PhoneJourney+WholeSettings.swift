import XCTest

/// Settings → All settings (docs/helper/fork_whole-settings.md): every setting of the first mate's computer as rows
/// the computer serves, under its own Settings sections. A part of its own, on a home as every other part's: the row
/// in the Settings list, a switch turned in its list, a switch the computer cannot tell, a choice and a typed number
/// saved from a row's own page, none saved as a choice, a value the computer refuses, the keys, a switch whose turning
/// on is an agreement, a list typed a line each, a style chosen by its name, a list with nothing to choose, a removal
/// that asks first and goes only on the yes, this device's own switch, which leaves the page asking the computer
/// nothing while it is off, a computer that serves no such page, the settings the page leaves out with Secrets among
/// them, and the page on a phone that may only read.
/// Resources: this part's own simulator and test home, which is given one draft automation for the journey to delete;
/// no account, sign-in or signing material.
extension PhoneJourney {
    func testWholeSettings() async throws {
        try await launchFresh()
        try await join()
        // The automation the journey deletes from the phone, which the computer is given as its state is first read,
        // before the page reads its rows.
        let given = try await home("settings-state", method: "GET")
        let rule = try XCTUnwrap((given["whole"] as? [String: Any])?["automation"] as? String, "\(given)")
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
        // A row that names a service first: the computer cannot tell how the switch stands for a service not yet
        // chosen, so it reads Choose, never Off, and Save waits for both. Chosen, the switch is one of On or Off.
        let save = app.buttons["whole-save"]
        let search = app.buttons["whole-row-web-search-set"]
        wholeBringIntoView(search)
        tapOnPhone(search, repeatDiscarded: false)
        let allowed = app.buttons["whole-field-args.1"]
        XCTAssertTrue(allowed.waitForPresence(timeout: 10), app.debugDescription)
        wholeShows(allowed, "Choose")
        wholeShows(app.buttons["whole-field-args.0"], "Choose")
        XCTAssertFalse(save.isEnabled, "Save waits for the service and the switch")
        waitForSteadyTarget(allowed)
        picture("whole-settings-unknown")
        tapOnPhone(allowed, repeatDiscarded: false)
        let off = app.buttons["whole-option-off"]
        XCTAssertTrue(off.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.buttons["whole-option-on"].exists)
        XCTAssertFalse(off.isSelected, "Neither is chosen yet")
        tapOnPhone(off, repeatDiscarded: false)
        XCTAssertTrue(allowed.waitForPresence(timeout: 10), app.debugDescription)
        wholeShows(allowed, "Off")
        try await wholeBack()
        XCTAssertTrue(early.waitForPresence(timeout: 10), app.debugDescription)
        try await wholeBack()
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)

        // A choice: the row's own page shows what the computer keeps, its choices open under it, and Save sends it.
        tapOnPhone(sections[1], repeatDiscarded: false)
        let size = app.buttons["whole-row-window-size"]
        XCTAssertTrue(size.waitForPresence(timeout: 10), app.debugDescription)
        wholeShows(size, "100%")
        tapOnPhone(size, repeatDiscarded: false)
        XCTAssertTrue(save.waitForPresence(timeout: 10), app.debugDescription)
        let pick = app.buttons["whole-field-size"]
        wholeShows(pick, "100%")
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

        // None is a choice Save sends, for a setting that must be sent a value too: the language goes to German and
        // back to following the computer.
        let language = app.buttons["whole-row-language"]
        wholeBringIntoView(language)
        wholeShows(language, "Follow the computer's language")
        tapOnPhone(language, repeatDiscarded: false)
        let tongue = app.buttons["whole-field-language"]
        XCTAssertTrue(tongue.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(tongue, repeatDiscarded: false)
        let german = app.buttons["whole-option-de"]
        wholeBringIntoView(german)
        XCTAssertTrue(app.buttons["whole-option-none"].isSelected, "None is the computer's own choice")
        tapOnPhone(german, repeatDiscarded: false)
        XCTAssertTrue(save.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(save, repeatDiscarded: false)
        XCTAssertTrue(language.waitForPresence(timeout: 20), app.debugDescription)
        wholeShows(language, "Deutsch")
        try await wholeKeeps("language", "de")
        tapOnPhone(language, repeatDiscarded: false)
        XCTAssertTrue(tongue.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(tongue, repeatDiscarded: false)
        let none = app.buttons["whole-option-none"]
        wholeBringIntoView(none)
        tapOnPhone(none, repeatDiscarded: false)
        XCTAssertTrue(save.waitForPresence(timeout: 10), app.debugDescription)
        wholeShows(tongue, "Follow the computer's language")
        XCTAssertTrue(save.isEnabled, "None can be saved")
        tapOnPhone(save, repeatDiscarded: false)
        XCTAssertTrue(language.waitForPresence(timeout: 20), app.debugDescription)
        wholeShows(language, "Follow the computer's language")
        try await wholeKeeps("language", "none")
        // A style is chosen by the name the computer's Settings shows it under, never by its id.
        let music = app.buttons["whole-row-ambient-music"]
        wholeBringIntoView(music)
        tapOnPhone(music, repeatDiscarded: false)
        let style = app.buttons["whole-field-style"]
        XCTAssertTrue(style.waitForPresence(timeout: 10), app.debugDescription)
        wholeShows(style, "Infinitary")
        waitForSteadyTarget(style)
        picture("whole-settings-style")
        try await wholeBack()
        XCTAssertTrue(music.waitForPresence(timeout: 10), app.debugDescription)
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

        // A list of words is typed a line each.
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(sections[2], repeatDiscarded: false)
        let enders = app.buttons["whole-row-line-enders"]
        wholeBringIntoView(enders)
        tapOnPhone(enders, repeatDiscarded: false)
        let words = wholePart("whole-field-words")
        XCTAssertTrue(words.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(((words.value as? String) ?? "").contains("\n"), "Each word has its own line: \(String(describing: words.value))")
        waitForSteadyTarget(words)
        picture("whole-settings-list")
        try await wholeBack()
        XCTAssertTrue(enders.waitForPresence(timeout: 10), app.debugDescription)
        try await wholeBack()

        // A removal asks first, naming what goes: nothing goes while the question waits, and it goes with the yes.
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        let held = try await wholeAutomations()
        XCTAssertTrue(held.contains(rule), "\(held)")
        wholeBringIntoView(sections[6])
        tapOnPhone(sections[6], repeatDiscarded: false)
        // This computer keeps no job running, so the row that removes one says there is none to choose.
        let keptJob = app.buttons["whole-row-kept-job-remove"]
        wholeBringIntoView(keptJob)
        tapOnPhone(keptJob, repeatDiscarded: false)
        let job = app.buttons["whole-field-id"]
        XCTAssertTrue(job.waitForPresence(timeout: 10), app.debugDescription)
        wholeShows(job, "Nothing to choose")
        XCTAssertFalse(job.isEnabled, "A list with nothing in it opens nothing")
        XCTAssertFalse(save.isEnabled, "Nothing is sent with no job chosen")
        picture("whole-settings-nothing-to-choose")
        try await wholeBack()
        XCTAssertTrue(keptJob.waitForPresence(timeout: 10), app.debugDescription)
        let delete = app.buttons["whole-row-automation-delete"]
        wholeBringIntoView(delete)
        tapOnPhone(delete, repeatDiscarded: false)
        let which = app.buttons["whole-field-id"]
        XCTAssertTrue(which.waitForPresence(timeout: 10), app.debugDescription)
        wholeShows(which, "Choose")
        tapOnPhone(which, repeatDiscarded: false)
        let wrapUp = app.buttons["whole-option-\(rule)"]
        wholeBringIntoView(wrapUp)
        wholeShows(wrapUp, "Friday wrap-up")
        tapOnPhone(wrapUp, repeatDiscarded: false)
        XCTAssertTrue(save.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(save, repeatDiscarded: false)
        let sure = app.buttons["whole-sure"].firstMatch
        XCTAssertTrue(sure.waitForPresence(timeout: 20), app.debugDescription)
        let asked = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Automation: Friday wrap-up")).firstMatch
        XCTAssertTrue(asked.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(asked.label.contains("Delete an automation"), asked.label)
        waitUntilHittable(sure)
        picture("whole-settings-question")
        // The question has no Cancel here, and the drag that closes a popover (dragOutsidePopoverOnPhone) reaches the
        // Settings sheet beneath it too, so what the computer holds is read while the question waits.
        let kept = try await wholeAutomations()
        XCTAssertTrue(kept.contains(rule), "Nothing is removed without the yes: \(kept)")
        tapOnPhone(sure, repeatDiscarded: false)
        XCTAssertTrue(delete.waitForPresence(timeout: 20), app.debugDescription)
        let after = try await readPhoneUntil(30, read: { try await self.wholeAutomations() }, until: { !$0.contains(rule) })
        XCTAssertFalse(after.contains(rule), "The yes removes it: \(after)")
        try await wholeBack()

        // A computer or a phone is chosen by its name, from the computer's own list.
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        wholeBringIntoView(sections[8])
        tapOnPhone(sections[8], repeatDiscarded: false)
        let rename = app.buttons["whole-row-device-rename"]
        wholeBringIntoView(rename)
        tapOnPhone(rename, repeatDiscarded: false)
        let device = app.buttons["whole-field-deviceId"]
        XCTAssertTrue(device.waitForPresence(timeout: 10), app.debugDescription)
        wholeShows(device, "Choose")
        tapOnPhone(device, repeatDiscarded: false)
        let named = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH %@", "whole-option-")).firstMatch
        XCTAssertTrue(named.waitForPresence(timeout: 10), app.debugDescription)
        waitForSteadyTarget(named)
        picture("whole-settings-computer")
        try await wholeBack()
        XCTAssertTrue(device.waitForPresence(timeout: 10), app.debugDescription)
        try await wholeBack()
        XCTAssertTrue(rename.waitForPresence(timeout: 10), app.debugDescription)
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

        // A computer whose Infinitary serves no such page refuses the read, and the page says to update it there.
        toggleOnPhone(toggle, repeatDiscarded: false)
        XCTAssertTrue(wholePart("whole-off").waitForPresence(timeout: 10), app.debugDescription)
        _ = try await home("refuse-next-change", body: #"{"channel":"inf:whole-settings:get","words":"inf:whole-settings:get is not a request this computer answers."}"#)
        toggleOnPhone(toggle, repeatDiscarded: false)
        let updateThere = wholePart("whole-update-there")
        XCTAssertTrue(updateThere.waitForPresence(timeout: 20), app.debugDescription)
        wholeShows(updateThere, "Update Infinitary on Test Mac mini")
        XCTAssertFalse(sections[0].exists)
        picture("whole-settings-update-there")
        toggleOnPhone(toggle, repeatDiscarded: false)
        XCTAssertTrue(wholePart("whole-off").waitForPresence(timeout: 10), app.debugDescription)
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
        // A setting the computer's Settings has that no request runs is named here too.
        wholeShows(wholePart("whole-left-reset-infinitary"), "Only the computer's own Settings changes it")
        picture("whole-settings-left-out")
        try await wholeBack()

        // A phone the computer lets only read keeps the rows, says why, and changes nothing.
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        _ = try await home("read-only")
        let readsOnly = wholePart("whole-reads-only")
        XCTAssertTrue(readsOnly.waitForPresence(timeout: 30), app.debugDescription)
        wholeBringIntoView(readsOnly)
        picture("whole-settings-read-only")
        wholeBringIntoView(sections[0])
        tapOnPhone(sections[0], repeatDiscarded: false)
        let clicks = app.switches["whole-row-words-act-like-clicks"]
        XCTAssertTrue(clicks.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertFalse(clicks.isEnabled, "A phone that only reads turns no switch")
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

    /// The automations the computer holds now, by id.
    private func wholeAutomations() async throws -> [String] {
        let state = try await home("settings-state", method: "GET")
        return try XCTUnwrap((state["whole"] as? [String: Any])?["automations"] as? [String], "\(state)")
    }

    private func wholeHeld(_ name: String) async throws -> String {
        let state = try await home("settings-state", method: "GET")
        let value = (state["whole"] as? [String: Any])?[name]
        if let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() { return number.boolValue ? "true" : "false" }
        if let number = value as? NSNumber { return number.stringValue }
        return value as? String ?? "\(state)"
    }
}
