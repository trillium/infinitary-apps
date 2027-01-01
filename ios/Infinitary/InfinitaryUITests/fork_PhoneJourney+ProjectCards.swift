import XCTest

/// The project-cards part (scripts/phone-test-plan.ts): its test and the steps only it takes.
extension PhoneJourney {
    /// FORK-1282 part 1, the approved plan's iPhone line: the Projects panel shows on the Panels tab, and a row puts the
    /// project's card up on Home. Data: the test home's real core, its one open task (`phone-fixture`) giving its project
    /// open work, and Project cards turned on there (`project-cards-on`), which every other part leaves off. Completion:
    /// the Panels tab lists the panel under its title, and a tap on the project's row puts a project card on Home with
    /// the project's sections.
    func testProjectCards() async throws {
        try await launchJoined()
        // Every part seeds the switch off, so a home that serves no other panel has no Panels tab until it is turned on.
        XCTAssertFalse(app.buttons["tab-panels"].exists, "With Project cards off, the bar has no Panels tab")
        _ = try await home("project-cards-on")
        // The panel decides for itself whether it shows, so the tab comes once its page, mounted out of sight, has read
        // the board; Command-4 has nothing to reach before that.
        XCTAssertTrue(app.buttons["tab-panels"].waitForPresence(timeout: 60), "Project cards on brings the Panels tab\n\(app.debugDescription)")
        try await pressPhoneKey("4", modifiers: .command, in: app)
        let header = app.buttons["panel-header-projects"]
        XCTAssertTrue(header.waitForPresence(timeout: 60), app.debugDescription)
        XCTAssertTrue(header.label.contains("Projects"), "Its title: \(header.label)")
        let row = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Open the card of")).firstMatch
        XCTAssertTrue(row.waitForPresence(timeout: 60), app.debugDescription)
        picture("project-cards-panel")
        tapOnPhone(row, repeatDiscarded: false)
        let card = app.otherElements.matching(NSPredicate(format: "identifier BEGINSWITH %@", "panel-card-projects-project:")).firstMatch
        XCTAssertTrue(card.waitForPresence(timeout: 30), "The row puts the project's card up on Home\n\(app.debugDescription)")
        let sections = app.webViews.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Waiting on you"))
        XCTAssertTrue(sections.firstMatch.waitForPresence(timeout: 30), app.debugDescription)
        picture("project-cards-card")
    }
}
