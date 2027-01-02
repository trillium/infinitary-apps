import XCTest

/// The cards-media part's steps for Open card pictures on the canvas (`PhoneCardCanvas`), the fork's switch that ships on:
/// off, a tap on the same picture of the card already open shows the picture viewer, and on again it opens the canvas.
extension PhoneJourney {
    func verifyCardCanvasSwitch(pressing pictureElement: XCUIElement) {
        turnCardCanvas(on: false)
        reveal(pictureElement); waitForSteadyTarget(pictureElement)
        tapOnPhone(pictureElement)
        XCTAssertTrue(app.webViews["card-picture"].waitForPresence(timeout: 10),
                      "With the switch off a body's picture opens the picture viewer\n\(app.debugDescription)")
        XCTAssertFalse(app.webViews["card-canvas"].exists, "With the switch off no canvas opens")
        tapOnPhone(app.buttons["Done"])
        XCTAssertTrue(app.webViews["card-picture"].waitForAbsence(timeout: 10), app.debugDescription)
        turnCardCanvas(on: true)
        reveal(pictureElement); waitForSteadyTarget(pictureElement)
        tapOnPhone(pictureElement)
        XCTAssertTrue(app.webViews["card-canvas"].waitForPresence(timeout: 10),
                      "With the switch back on the same picture opens the canvas\n\(app.debugDescription)")
        tapOnPhone(app.buttons["Done"])
        XCTAssertTrue(app.webViews["card-canvas"].waitForAbsence(timeout: 10), app.debugDescription)
    }

    /// Settings → Appearance, Open card pictures on the canvas, turned by a tap from what it reads now.
    private func turnCardCanvas(on: Bool) {
        let canvasSwitch = app.switches["phone-card-canvas"].firstMatch
        chromeBackOnPhone(in: app)
        tapOnPhone(app.buttons["phone-settings"])
        showThisPhoneSide()
        let appearance = app.buttons["phone-settings-appearance"]
        XCTAssertTrue(appearance.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(appearance)
        XCTAssertTrue(canvasSwitch.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(canvasSwitch.value as? String, on ? "0" : "1", "The switch reads the choice kept on this device")
        // The last row of a page taller than the screen.
        for _ in 0..<12 where canvasSwitch.frame.maxY > app.frame.maxY - 40 { app.swipeUp(velocity: .slow) }
        toggleOnPhone(canvasSwitch)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == %@", on ? "1" : "0"), object: canvasSwitch, timeout: 10), .completed,
                       "Open card pictures on the canvas never read \(on ? "on" : "off")")
        waitForSteadyTarget(canvasSwitch)
        picture(on ? "card-canvas-switch" : "card-canvas-switch-off")
        closeComputerDetails()
    }
}
