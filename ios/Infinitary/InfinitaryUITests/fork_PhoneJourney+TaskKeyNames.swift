import XCTest

/// The captain, on a phone card whose head read only FIS-14: "there needs to be a better way for me to see what project
/// this is". Write task keys with project names starts on, under Settings → Appearance, and is this device's own.
extension PhoneJourney {
    /// The shown card's key reads `shown`, the key with its project's name, and its head names the project on a line of
    /// its own; the switch turned off draws the stored `key` and no project line, and turned back on draws both again.
    func verifyTaskKeyNamesSwitch(shown: String, key: String) {
        XCTAssertNotEqual(shown, key, "The card's task sits in a project whose name the key can carry")
        let taskKey = app.buttons["card-task-key"], project = app.staticTexts["card-project"]
        XCTAssertTrue(taskKey.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(taskKey.label, shown)
        XCTAssertTrue(project.waitForPresence(timeout: 10), "The card's head names its project\n\(app.debugDescription)")
        turnTaskKeyNames(on: false)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label == %@", key), object: taskKey, timeout: 10),
                       .completed, "Off, the card's head reads the short code: \(taskKey.label)")
        XCTAssertTrue(project.waitForAbsence(timeout: 10), "Off, the card's head draws no project line")
        picture("task-key-names-off-card")
        turnTaskKeyNames(on: true)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label == %@", shown), object: taskKey, timeout: 10),
                       .completed, "On again, the card's head reads the project's name: \(taskKey.label)")
        XCTAssertTrue(project.waitForPresence(timeout: 10), "On again, the card's head names its project")
    }

    /// The captain's choice for a long project name the card bar cuts (`raiseLongProjectCard`,
    /// tests/helpers/fork_phoneTaskKeyNames.ts): on a card about a task of a project named firstmate-share, as in the
    /// captain's own picture, the bar keeps the named key, cut where it does not fit, and the head names the project in
    /// full on a line of its own. The task's record then writes the key it waits on with its project's name in its
    /// Waiting on banner, never the short code. Leaves the record open.
    func verifyLongProjectName() async throws {
        let fixture = try await home("task-key-names-long-card")
        let title = try XCTUnwrap(fixture["title"] as? String)
        let shown = try XCTUnwrap(fixture["shownKey"] as? String)
        let name = try XCTUnwrap(fixture["project"] as? String)
        let blocker = try XCTUnwrap(fixture["blockerKey"] as? String)
        let blockerShown = try XCTUnwrap(fixture["blockerShownKey"] as? String)
        XCTAssertNotEqual(blockerShown, blocker, "The task it waits on sits in a project whose name the key can carry")
        showCard(title)
        let taskKey = app.buttons["card-task-key"], project = app.staticTexts["card-project"]
        XCTAssertTrue(taskKey.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(taskKey.label, shown)
        XCTAssertTrue(project.waitForPresence(timeout: 10), "The card's head names its project\n\(app.debugDescription)")
        XCTAssertEqual(project.value as? String, name)
        picture("task-key-names-long-project")
        tapOnPhone(taskKey)
        let banner = app.staticTexts["task-record-attention"]
        XCTAssertTrue(banner.waitForPresence(timeout: 10), "The record shows what its task waits on\n\(app.debugDescription)")
        XCTAssertTrue(banner.label.contains(blockerShown), "The banner names \(blockerShown): \(banner.label)")
        XCTAssertFalse(banner.label.contains(blocker), "The banner keeps the short code \(blocker): \(banner.label)")
        picture("task-key-names-long-record")
    }

    private func turnTaskKeyNames(on: Bool) {
        chromeBackOnPhone(in: app)
        tapOnPhone(app.buttons["phone-settings"], repeatDiscarded: false)
        showThisPhoneSide()
        let appearance = app.buttons["phone-settings-appearance"]
        XCTAssertTrue(appearance.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(appearance)
        let toggle = app.switches["phone-task-key-names"].firstMatch
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(toggle.value as? String, on ? "0" : "1", "The switch starts on and keeps what it was turned to")
        // The last of the device's switches, on a page taller than the screen.
        for _ in 0..<12 where toggle.frame.maxY > app.frame.maxY - 40 { app.swipeUp(velocity: .slow) }
        toggleOnPhone(toggle)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == %@", on ? "1" : "0"), object: toggle, timeout: 10),
                       .completed, app.debugDescription)
        if !on { picture("task-key-names-switch-off") }
        closeComputerDetails()
    }
}
