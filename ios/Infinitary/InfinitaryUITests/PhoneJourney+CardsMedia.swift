import CoreImage
import XCTest

/// The cards-media part (scripts/phone-test-plan.ts): its test and the steps only it takes.
extension PhoneJourney {
    /// INF-2125 direction C, the third cards test: pictures, a recording, a thread, a body's choice, out of reach and large type.
    func testCardMediaAndBody() async throws {
        app.launchEnvironment["INFINITARY_TEST_RETRIED_CARD_LAG"] = "3"
        // The check's simulators have no sound device, so a clip keeps its time on the app's stand-in clock.
        app.launchEnvironment["INFINITARY_TEST_SOUND_CLOCK"] = "1"
        // Reading a card aloud has no sound device on the check's simulators either: its lines run on the stand-in clock,
        // and the device's own Read cards aloud switch is on, as it is until a person turns it off in Settings.
        // A line takes ten seconds at speed 1, shared evenly by its sentences, so a check pauses the reading in the line, or
        // in the sentence, it waits for.
        app.launchEnvironment["INFINITARY_TEST_SPEECH_CLOCK"] = "10"
        app.launchArguments += ["-phone.readCardsAloud", "YES"]
        try await launchJoined()
        try await verifyCardMediaAndBody()
    }

    /// The captain's plan for sound in cards ("Sound clips", docs/card-authoring.md): a clip's Listen button in the body plays
    /// it in the strip under the body, only on that press; Pause and Play hold it and go on, and leaving the app pauses it.
    private func verifyCardSound() async throws {
        let strip = app.descendants(matching: .any).matching(identifier: "card-sound").firstMatch
        XCTAssertFalse(strip.exists, "Nothing plays before the captain's press")
        let listen = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Listen,")).firstMatch
        XCTAssertTrue(listen.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(listen.label, "Listen, 20 seconds", "The button says the clip's length the home wrote")
        reveal(listen); tapOnPhone(listen)
        let toggle = app.buttons["card-sound-toggle"]
        XCTAssertTrue(toggle.waitForPresence(timeout: 15), app.debugDescription)
        let time = app.staticTexts["card-sound-time"]
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in toggle.label == "Pause" }, object: nil, timeout: 15), .completed,
                       "The press plays the clip: \(app.debugDescription)")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in time.exists && !time.label.hasPrefix("0:00") }, object: nil, timeout: 10),
                       .completed, "The clip's time moves while it plays: \(time.label)")
        XCTAssertTrue(time.label.hasSuffix(" / 0:20"), "The strip reads the clip's own length: \(time.label)")
        XCTAssertTrue(app.staticTexts["The harbour bell at the north entrance."].exists, "The strip carries the clip's caption")
        reveal(toggle)
        picture("card-sound-playing")
        tapOnPhone(toggle)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in toggle.label == "Play" }, object: nil, timeout: 10), .completed,
                       "Pause holds the clip")
        // The strip held still, in both appearances, for the change's pictures.
        try await appearances("card-sound", showing: strip)
        tapOnPhone(toggle)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in toggle.label == "Pause" }, object: nil, timeout: 10), .completed,
                       "Play goes on with the clip")
        XCUIDevice.shared.press(.home)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in self.app.state != .runningForeground }, object: nil, timeout: 10), .completed,
                       "Home leaves the app")
        app.activate()
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in toggle.label == "Play" }, object: nil, timeout: 10), .completed,
                       "Leaving the app stopped the clip: \(toggle.label)")
    }

    /// INA-167's phone part ("Reading a card aloud", docs/ios.md): the speaker button reads the shown card in a strip with its
    /// line count, which steps with the stand-in speech clock, goes back and forward, pauses, changes speed and stops; a
    /// card sound clip and a reading take the sound in turn, one stopping the other.
    private func verifyCardReading() async throws {
        let reading = app.descendants(matching: .any).matching(identifier: "card-reading").firstMatch
        let sound = app.buttons["card-sound-toggle"]
        XCTAssertFalse(reading.exists, "Nothing reads before the press")
        let speaker = app.buttons["read-aloud-card"]
        XCTAssertTrue(speaker.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(speaker.label, "Read aloud")
        tapOnPhone(speaker)
        let count = app.staticTexts["card-reading-count"]
        XCTAssertTrue(count.waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertTrue(count.label.hasPrefix("Line 1 of "), "The strip starts at the title: \(count.label)")
        XCTAssertEqual(speaker.label, "Stop reading", "The speaker now stops the reading")
        XCTAssertTrue(sound.waitForAbsence(timeout: 10), "A reading takes the sound from the clip that was playing")
        // Pause at once, so the checks below drive a reading that holds still.
        let toggle = app.buttons["card-reading-toggle"]
        tapOnPhone(toggle)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in toggle.label == "Play" }, object: nil, timeout: 10), .completed, "Pause holds the reading")
        // Step on to a later line first, so the jump below has somewhere to come back from whatever line the pause caught.
        tapOnPhone(app.buttons["card-reading-forward"])
        tapOnPhone(app.buttons["card-reading-forward"])
        XCTAssertFalse(count.label.hasPrefix("Line 1 of ") || count.label.hasPrefix("Line 2 of "), "Two lines forward leave the first two: \(count.label)")
        // A tap on the card body's own first line, which is the reading's second after the title, jumps the reading there.
        let bodyLine = app.webViews.matching(identifier: "card-body").firstMatch.staticTexts.element(boundBy: 0)
        reveal(bodyLine); tapOnPhone(bodyLine)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in count.label.hasPrefix("Line 2 of ") }, object: nil, timeout: 10), .completed,
                       "A tap on a body line jumps the reading to it: \(count.label)")
        XCTAssertEqual(toggle.label, "Play", "A jump keeps a paused reading paused")
        let held = count.label
        tapOnPhone(app.buttons["card-reading-forward"])
        XCTAssertNotEqual(count.label, held, "A line forward moves the paused reading")
        tapOnPhone(app.buttons["card-reading-back"])
        XCTAssertEqual(count.label, held, "A line back moves it again")
        try await verifyReadingLight(speaker: speaker, count: count, toggle: toggle, line: bodyLine)
        let speed = app.buttons["card-reading-speed"]
        XCTAssertEqual(speed.label, "Speed 1×")
        tapOnPhone(speed)
        XCTAssertEqual(speed.label, "Speed 1.25×", "The speed button steps the speed")
        // Play goes on, and the stand-in clock ends the line so the reading moves on by itself.
        tapOnPhone(toggle)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in toggle.label == "Pause" }, object: nil, timeout: 10), .completed, "Play goes on")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in count.label.hasPrefix("Line 3 of ") }, object: nil, timeout: 20), .completed,
                       "The speech clock ends the line and the reading moves on by itself: \(count.label)")
        picture("card-reading")
        // A sound clip takes the sound back and stops the reading.
        let listen = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Listen,")).firstMatch
        reveal(listen); tapOnPhone(listen)
        XCTAssertTrue(sound.waitForPresence(timeout: 15), app.debugDescription)
        XCTAssertTrue(reading.waitForAbsence(timeout: 10), "A clip stops the reading")
        // Stop ends a reading and leaves the card as it was.
        reveal(speaker); tapOnPhone(speaker)
        XCTAssertTrue(count.waitForPresence(timeout: 20), app.debugDescription)
        let title = app.staticTexts["card-title"].firstMatch
        waitForLight(title, over: cardPaper, "The title is lit as its reading starts")
        tapOnPhone(app.buttons["card-reading-stop"])
        XCTAssertTrue(reading.waitForAbsence(timeout: 10), "Stop ends the reading")
        showCardTop()
        waitForLight(title, over: cardPaper, shows: false, "Stop takes the light with it")
        XCTAssertEqual(speaker.label, "Read aloud")
        // ⌥⌘S starts a reading of the shown card and, pressed again, stops it.
        try await pressPhoneKey("s", modifiers: [.command, .option], in: app)
        XCTAssertTrue(count.waitForPresence(timeout: 20), "⌥⌘S starts a reading: \(app.debugDescription)")
        try await pressPhoneKey("s", modifiers: [.command, .option], in: app)
        XCTAssertTrue(reading.waitForAbsence(timeout: 10), "⌥⌘S pressed again stops it")
        try await verifyReadingLightSwitch(speaker: speaker, toggle: toggle, title: title)
    }

    /// The light display's card, which the title and the body are written on (`PhoneTheme.surface`).
    private var cardPaper: UInt32 { 0xffffff }

    /// Brings the card's title and the body's first line back into view. The reading strip stands under the body in the
    /// card's own scroller, so a press on it takes the top of a card longer than the phone off the screen.
    private func showCardTop() { show(app.staticTexts["card-title"].firstMatch, in: app.scrollViews["card-scroll"]) }

    /// Swipes `scroller` toward `words` until all of them show, and requires that they do.
    private func show(_ words: XCUIElement, in scroller: XCUIElement) {
        func room() -> CGRect { phoneCardReadingBounds(scroller, app: app) }
        func shows() -> Bool { room().contains(phoneAccessibilityBounds(words.frame)) }
        for _ in 0..<4 where !shows() {
            if words.frame.midY < room().midY { scroller.swipeDown() } else { scroller.swipeUp() }
            waitForSteadyTarget(words)
        }
        XCTAssertTrue(shows(), "\(words) is in view: \(words.frame) in \(scroller.frame)")
    }

    /// The captain's ask, "The read aloud should highlight the section being read, sentence per sentence" ("The sentence
    /// being said", docs/ios.md), on the screen's own pixels: the title; the body's first line, its first sentence and then
    /// its second while the strip still names that line; and, with no press, a line below the screen and then a choice, each
    /// brought into view as the clock reaches it. A reading started from the card's foot brings the title back, and someone
    /// who scrolls the sentence away is left there. Takes and leaves a reading paused on line 2, the body's first.
    private func verifyReadingLight(speaker: XCUIElement, count: XCUIElement, toggle: XCUIElement, line: XCUIElement) async throws {
        let title = app.staticTexts["card-title"].firstMatch, scroller = app.scrollViews["card-scroll"]
        let body = app.webViews.matching(identifier: "card-body").firstMatch
        func isLine(_ number: Int) -> Bool { count.label.hasPrefix("Line \(number) of ") }
        func inView(_ element: XCUIElement) -> Bool {
            phoneCardReadingBounds(scroller, app: app).contains(phoneAccessibilityBounds(element.frame))
        }
        showCardTop()
        waitForLight(line, over: cardPaper, opening: true, "A paused reading keeps its line's first sentence lit")
        waitForLight(title, over: cardPaper, shows: false, "The title's light left with its line")
        // The sentence lit in the card's body, in both appearances, for the change's pictures.
        try await appearances("card-reading-first-sentence", showing: line)
        tapOnPhone(app.buttons["card-reading-back"])
        showCardTop()
        waitForLight(title, over: cardPaper, "The title is lit while it is read")
        waitForLight(line, over: cardPaper, shows: false, "Only the sentence being said is lit")
        picture("card-reading-title")

        // From here the clock says the lines. A tap on a line it has left says that line again from its first sentence.
        tapOnPhone(toggle)
        showCardTop()
        tapOnPhone(line)
        waitForLight(line, over: cardPaper, opening: true, "A tapped line is lit from its first sentence")
        waitForLight(line, over: cardPaper, opening: true, shows: false, "The first sentence's light goes as the second is said")
        waitForLight(line, over: cardPaper, "The second sentence is lit")
        picture("card-reading-second-sentence")
        XCTAssertTrue(isLine(2), "The light moved inside the line: \(count.label)")

        let below = body.staticTexts["Move the harbour marker."].firstMatch, choice = app.buttons["card-action-browser"]
        XCTAssertFalse(inView(below), "The line starts below the screen: \(below.frame) in \(scroller.frame)")
        tapOnPhone(body.staticTexts["The approach in three legs"].firstMatch)
        // A picture is said between the two, so the line is two lines of ten seconds on. The choice is four after it: the
        // sound clip's caption, the word that leads the choices and Decline, which the app adds, come first.
        waitForLight(below, over: cardPaper, timeout: 40, "The line from below the screen is lit")
        waitForSteadyTarget(below)
        XCTAssertTrue(inView(below), "The line being said is brought into view: \(below.frame) in \(scroller.frame)")
        XCTAssertFalse(inView(title), "The card scrolled to it: \(title.frame) in \(scroller.frame)")
        picture("card-reading-followed")
        waitForLight(choice, over: cardPaper, timeout: 60, "The choice being said is lit on its button")
        waitForSteadyTarget(choice)
        XCTAssertTrue(inView(choice), "The choice being said is brought into view: \(choice.frame) in \(scroller.frame)")
        picture("card-reading-choice")
        waitForLight(choice, over: cardPaper, shows: false, timeout: 20, "The choice's light goes as the last one is said")
        XCTAssertTrue(count.waitForAbsence(timeout: 20), "The reading ends by itself after the last choice")

        XCTAssertFalse(inView(title), "The card stays at its foot: \(title.frame) in \(scroller.frame)")
        tapOnPhone(speaker)
        waitForLight(title, over: cardPaper, "A new reading's title is lit")
        waitForSteadyTarget(title)
        XCTAssertTrue(inView(title), "A new reading brings its title back into view: \(title.frame) in \(scroller.frame)")
        tapOnPhone(line)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in isLine(2) }, object: nil, timeout: 10), .completed, count.label)
        scroller.swipeUp(); waitForSteadyTarget(body)
        let next = body.images["Blue harbour survey"].firstMatch
        XCTAssertFalse(phoneCardReadingBounds(scroller, app: app).intersects(line.frame), "The swipe took the sentence out of view: \(line.frame)")
        XCTAssertFalse(inView(next), "It took the picture said next too, which a reading that followed would bring back: \(next.frame)")
        let left = body.frame.minY
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in isLine(3) }, object: nil, timeout: 20), .completed, count.label)
        XCTAssertTrue(phoneStaysUnsatisfied(NSPredicate { _, _ in abs(body.frame.minY - left) > 1 }, object: nil, for: 1.5),
                      "A reading scrolled away from leaves the card where it is: \(body.frame.minY), was \(left)")
        tapOnPhone(toggle)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in toggle.label == "Play" }, object: nil, timeout: 10), .completed, "Pause holds the reading")
        showCardTop()
        tapOnPhone(line)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in isLine(2) }, object: nil, timeout: 10), .completed, count.label)
    }

    /// The captain's standing ask that a new feature stands behind a switch that is on at first: under Read cards aloud,
    /// the highlight switch is on though nothing set it; Space turns it off by keys while a card is read, which goes on
    /// with no light, and Return turns it back on.
    private func verifyReadingLightSwitch(speaker: XCUIElement, toggle: XCUIElement, title: XCUIElement) async throws {
        reveal(speaker); tapOnPhone(speaker)
        XCTAssertTrue(toggle.waitForPresence(timeout: 20), app.debugDescription)
        tapOnPhone(toggle)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in toggle.label == "Play" }, object: nil, timeout: 10), .completed, "Pause holds the reading")
        showCardTop()
        waitForLight(title, over: cardPaper, "The title is lit")
        let highlight = app.switches["phone-read-highlight"]
        for (key, name, value) in [(" ", "Space turns it off", "0"), ("\n", "Return turns it on", "1")] {
            try await openAppearanceByKeys()
            XCTAssertTrue(highlight.waitForPresence(timeout: 10), app.debugDescription)
            waitForSteadyTarget(phoneThemeTiles)
            // Theme holds focus as Appearance opens, with Language under it; the rows from there to the switch depend on
            // what the device has seen.
            let rows = ["phone-swipe-to-decide", "phone-fold-split", "phone-pencil-top", "phone-read-cards-aloud"].filter { app.switches[$0].exists }
            XCTAssertNotEqual(highlight.value as? String, value, "The switch stands as it was left, and on at first")
            for _ in 0..<(rows.count + 2) { app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: []) }
            // As PhoneKeys owns, Xcode emits the physical Return for LF, not CR.
            app.typeKey(key, modifierFlags: [])
            XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == %@", value), object: highlight, timeout: 10), .completed,
                           "\(name), past \(rows): \(app.debugDescription)")
            if value == "1" {
                bringThemeTileUp(highlight)
                try await appearances("phone-read-highlight", showing: highlight)
            }
            let close = app.buttons["close-phone-settings"]
            tapOnPhone(close)
            XCTAssertTrue(close.waitForAbsence(timeout: 10), app.debugDescription)
            XCTAssertEqual(toggle.label, "Play", "The reading is still there, paused where it was")
            waitForLight(title, over: cardPaper, shows: value == "1", value == "1" ? "On again, the title is lit" : "Off, nothing is lit")
        }
        tapOnPhone(app.buttons["card-reading-stop"])
        XCTAssertTrue(toggle.waitForAbsence(timeout: 10), "Stop ends the reading")
    }

    /// The color a place draws under its words before anything in it is lit.
    private func paper(of element: XCUIElement) throws -> UInt32 {
        waitForSteadyTarget(element)
        let image = try XCTUnwrap(XCUIScreen.main.screenshot().image.cgImage), raster = try XCTUnwrap(SRGBRaster(image))
        let scale = CGFloat(image.width) / app.frame.width
        return try XCTUnwrap(raster.paper(in: element.frame.applying(CGAffineTransform(scaleX: scale, y: scale))))
    }

    /// Waits until `element` draws the reading's light, or draws none of it: the light display's `accentDim`
    /// (PhoneTheme.generated.swift), a tenth of 0e8fd0, over `paper`. `opening` reads only where its first words start.
    /// Pixels off the screen draw no light either, so a place that should be unlit has to be on it.
    private func waitForLight(_ element: XCUIElement, over paper: UInt32, opening: Bool = false, shows: Bool = true,
                              timeout: TimeInterval = 10, _ what: String) {
        let lit = [16, 8, 0].reduce(UInt32(0)) { color, shift in
            let channel = Double(paper >> UInt32(shift) & 0xff) * 0.9 + Double(UInt32(0x0e8fd0) >> UInt32(shift) & 0xff) * 0.1
            return color | UInt32(channel.rounded()) << UInt32(shift)
        }
        var drawn = 0
        let result = waitForPhonePredicate(NSPredicate { _, _ in
            guard let image = XCUIScreen.main.screenshot().image.cgImage, let raster = SRGBRaster(image) else { return false }
            let scale = CGFloat(image.width) / self.app.frame.width
            var place = element.frame
            if opening { place.size = CGSize(width: 60, height: 14) }
            drawn = raster.count(lit, in: place.applying(CGAffineTransform(scaleX: scale, y: scale)))
            return shows ? drawn >= 300 : drawn == 0 && self.app.frame.contains(place)
        }, object: nil, timeout: timeout)
        XCTAssertEqual(result, .completed, "\(what): \(drawn) pixels of \(element) at \(element.frame) draw \(String(lit, radix: 16))")
    }

    /// The newest answer's sentences, lit one after the other in that message only; the address in the second stays a link.
    private func verifyMessageLight(_ words: XCUIElement, in back: XCUIElement, link: String) throws {
        let earlier = back.staticTexts["The chart is ready."].firstMatch, thread = app.scrollViews["card-thread"]
        let paper = try paper(of: words)
        let speaker = back.buttons.matching(identifier: "read-aloud-message").allElementsBoundByIndex.last
        tapOnPhone(try XCTUnwrap(speaker, app.debugDescription))
        let toggle = app.buttons["card-reading-toggle"]
        XCTAssertTrue(toggle.waitForPresence(timeout: 20), app.debugDescription)
        tapOnPhone(toggle)
        // A message's first line says who wrote it, and its second is the words.
        tapOnPhone(app.buttons["card-reading-forward"])
        waitForLight(words, over: paper, opening: true, "The message's first sentence is lit")
        tapOnPhone(toggle)
        waitForLight(words, over: paper, opening: true, shows: false, "Its light goes as the next is said")
        tapOnPhone(toggle)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in toggle.label == "Play" }, object: nil, timeout: 10), .completed, "Pause holds the reading")
        waitForLight(words, over: paper, "The message's second sentence is lit")
        XCTAssertTrue(back.links[link].exists, "The lit address stays a link: \(app.debugDescription)")
        picture("card-reading-message")
        show(earlier, in: thread)
        waitForLight(earlier, over: paper, shows: false, "Another message is not lit")
        show(words, in: thread)
        waitForLight(words, over: paper, "The message being read is still the one lit")
        tapOnPhone(app.buttons["card-reading-stop"])
        XCTAssertTrue(toggle.waitForAbsence(timeout: 10), "Stop ends the message's reading")
    }

    /// The same ask for a whole thread, longer than the screen, read from its title: the title over it is lit and the
    /// thread stays at its foot; the first message is brought in from there, and the last once the reading reaches it.
    /// Someone who scrolls away between them is left there. The card's face behind the thread stands where it was left
    /// when the card is turned back.
    private func verifyThreadLight(cue: XCUIElement, back: XCUIElement) async throws {
        let survey = try await home("thread-survey")
        let count = try XCTUnwrap(survey["count"] as? Int)
        let words = { (key: String) -> XCUIElement in
            // XCTest refuses a query string past 128 characters, which these messages are, so the label is matched instead.
            back.staticTexts.matching(NSPredicate(format: "label == %@", survey[key] as? String ?? key)).firstMatch
        }
        let face = app.scrollViews["card-scroll"], title = app.staticTexts["card-title"].firstMatch
        let body = app.webViews.matching(identifier: "card-body").firstMatch
        face.swipeUp(); reveal(cue); waitForSteadyTarget(body)
        XCTAssertFalse(phoneCardReadingBounds(face, app: app).intersects(title.frame), "The face's own title is scrolled away: \(title.frame)")
        let left = body.frame.minY
        tapOnPhone(cue)
        let first = words("first"), last = words("last"), thread = app.scrollViews["card-thread"]
        XCTAssertTrue(last.waitForPresence(timeout: 10), app.debugDescription)
        waitForSteadyTarget(last)
        /// The start of a message's words, whose first sentence is the one lit as it is reached.
        func opens(_ line: XCUIElement) -> Bool {
            phoneCardReadingBounds(thread, app: app).contains(CGRect(origin: line.frame.origin, size: CGSize(width: 60, height: 14)))
        }
        XCTAssertFalse(opens(first), "The thread is longer than the screen: \(first.frame) in \(thread.frame)")
        let heading = back.staticTexts["thread-title"], paper = try paper(of: heading)
        tapOnPhone(back.buttons["read-aloud-thread"])
        let toggle = app.buttons["card-reading-toggle"], forward = app.buttons["card-reading-forward"]
        XCTAssertTrue(toggle.waitForPresence(timeout: 20), app.debugDescription)
        tapOnPhone(toggle)
        waitForLight(heading, over: paper, "The title over the thread is lit")
        XCTAssertFalse(app.buttons["thread-jump"].exists, "The title moves nothing, so the thread is still at its foot")
        // Each message is two lines: who wrote it, then its words.
        for _ in 0..<2 { tapOnPhone(forward) }
        waitForLight(first, over: paper, "The thread's first message is lit")
        waitForSteadyTarget(first)
        XCTAssertTrue(opens(first), "It is brought into view from the thread's foot: \(first.frame) in \(thread.frame)")
        XCTAssertFalse(opens(last), "The last message is off the screen: \(last.frame) in \(thread.frame)")
        picture("card-reading-thread-first")
        // Someone who scrolls the message away is left there as the reading goes on to the next writer, and back at it the
        // reading is followed again.
        thread.swipeUp(); waitForSteadyTarget(first)
        XCTAssertFalse(opens(first), "The swipe took the message out of view: \(first.frame) in \(thread.frame)")
        let place = first.frame.minY
        tapOnPhone(forward)
        XCTAssertTrue(phoneStaysUnsatisfied(NSPredicate { _, _ in abs(first.frame.minY - place) > 1 }, object: nil, for: 1.5),
                      "A reading scrolled away from leaves the thread where it is: \(first.frame.minY), was \(place)")
        for _ in 0..<4 where !opens(first) { thread.swipeDown(); waitForSteadyTarget(first) }
        XCTAssertTrue(opens(first), "The swipe back shows the message: \(first.frame) in \(thread.frame)")
        for _ in 0..<(2 * (count - 1) - 1) { tapOnPhone(forward) }
        waitForLight(last, over: paper, "The thread's last message is lit")
        waitForSteadyTarget(last)
        XCTAssertTrue(opens(last), "The thread is followed from message to message: \(last.frame) in \(thread.frame)")
        picture("card-reading-thread-last")
        tapOnPhone(app.buttons["thread-return"])
        XCTAssertTrue(back.waitForAbsence(timeout: 10), app.debugDescription)
        waitForSteadyTarget(body)
        XCTAssertEqual(body.frame.minY, left, accuracy: 1, "Reading the thread left the card's face where it was")
        tapOnPhone(app.buttons["card-reading-stop"])
        XCTAssertTrue(toggle.waitForAbsence(timeout: 10), "Stop ends the thread's reading")
    }

    private func verifyCardMediaAndBody() async throws {
        let fixture = try await home("cards-fixture")
        let choice = try XCTUnwrap(fixture["choice"] as? String)
        let chart = try XCTUnwrap(fixture["conversation"] as? String)
        let note = try XCTUnwrap(fixture["note"] as? String)
        // INF-1879: put the staged choice aside without discarding it or answering it.
        showCard(choice)
        let reported = phoneFormCount(in: app, matching: #"1 to answer · 1 changed"#)
        XCTAssertTrue(reported.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(app.buttons["put-aside-card"])
        XCTAssertTrue(cardHeading(choice).waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertFalse(app.alerts.firstMatch.exists, "Putting a card aside never asks to discard its staged settings")

        showCard(chart)
        // INF-1062: with no bar under it, scrolling a long card leaves the message box where it is, in the column's width.
        if phoneShownLayout(app) == .column {
            let composer = app.otherElements["phone-composer"].firstMatch
            let before = composer.frame
            app.scrollViews["card-scroll"].swipeUp()
            XCTAssertEqual(composer.frame.minY, before.minY, accuracy: 1, "Scrolling a card does not move the message box")
            XCTAssertEqual(composer.frame.width, before.width, accuracy: 1, "Scrolling a card does not narrow the message box")
            verifyPhoneComposerBounds(app: app)
            // INF-3460: the card arrives with its body drawn, so the swipe scrolls its head, and the minus with it, off the
            // top; the message box is what this picture is about and stays on the screen.
            try await appearances("card-scrolled", showing: composer)
            // The steps below start from the card's top, as it stood before this swipe.
            let scroller = app.scrollViews["card-scroll"]
            scroller.swipeDown()
            XCTAssertTrue(app.buttons["put-aside-card"].waitForPresence(timeout: 10))
            _ = waitForRedraw(app.buttons["put-aside-card"], from: nil)
        }
        let pictureElement = app.webViews.images["Blue harbour survey"].firstMatch
        XCTAssertTrue(pictureElement.waitForPresence(timeout: 10))
        reveal(pictureElement); tapOnPhone(pictureElement)
        XCTAssertTrue(app.webViews["card-picture"].waitForPresence(timeout: 10))
        picture("picture-viewer")
        _ = try await home("capture-picture-start")
        app.webViews["card-picture"].pinch(withScale: 1.6, velocity: 1)
        picture("picture-zoomed")
        _ = try await home("capture-stop")
        tapOnPhone(app.buttons["Done"])
        // INF-1337: a finger held on the picture opens it too. WebKit can send a press it holds past its own press moment
        // no click, so before the fix a 1.5 s press could open no viewer.
        XCTAssertTrue(app.webViews["card-picture"].waitForAbsence(timeout: 10), app.debugDescription)
        reveal(pictureElement); waitForSteadyTarget(pictureElement)
        pictureElement.press(forDuration: 1.5)
        XCTAssertTrue(app.webViews["card-picture"].waitForPresence(timeout: 10),
                      "A held press on the picture opened no viewer\n\(app.debugDescription)")
        // The viewer's sheet has finished sliding in once its Done holds still, so the picture shows it whole.
        waitForSteadyTarget(app.buttons["Done"])
        picture("picture-viewer-after-a-held-press")
        tapOnPhone(app.buttons["Done"])
        // INF-3107 (the captain's Approve and build): a tapped diagram opens full screen, fitted; a double-tap shows it
        // at its own size where tapped and a second one fits it again; a swipe down while fitted closes it.
        let diagram = app.webViews.images["Harbour approach in three legs"].firstMatch
        XCTAssertTrue(diagram.waitForPresence(timeout: 10), app.debugDescription)
        reveal(diagram); tapOnPhone(diagram)
        let viewer = app.webViews["card-picture"]
        XCTAssertTrue(viewer.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.navigationBars["Card diagram"].waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(viewer.images["Harbour approach in three legs"].firstMatch.waitForPresence(timeout: 10), app.debugDescription)
        // WebKit places the drawing's own frame inside the picture, not where it is drawn, so the zoom is read from
        // the viewer's horizontal scroll bar: one page fitted, more once enlarged.
        let across = viewer.otherElements.matching(NSPredicate(format: "label BEGINSWITH %@", "Horizontal scroll bar")).firstMatch
        XCTAssertTrue(across.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(across.label, "Horizontal scroll bar, 1 page", "A diagram opens fitted")
        picture("diagram-viewer")
        viewer.doubleTap()
        XCTAssertTrue(waitForPhonePredicate(NSPredicate { _, _ in across.label != "Horizontal scroll bar, 1 page" }, object: across, timeout: 10) == .completed,
                      "A double-tap enlarges the diagram: \(across.label)")
        picture("diagram-enlarged")
        viewer.doubleTap()
        XCTAssertTrue(waitForPhonePredicate(NSPredicate { _, _ in across.label == "Horizontal scroll bar, 1 page" }, object: across, timeout: 10) == .completed,
                      "A second double-tap fits it again: \(across.label)")
        viewer.swipeDown()
        XCTAssertTrue(viewer.waitForAbsence(timeout: 10), "A swipe down while fitted closes the viewer")
        // INF-3887 (the captain's pick: "Open the log on the phone too"): a proof log the card names by one line opens
        // in the phone's log reader, its text read from the computer, never written into the card.
        let logName = try XCTUnwrap(fixture["log"] as? String)
        let logLine = app.webViews.buttons[logName].firstMatch
        XCTAssertTrue(logLine.waitForPresence(timeout: 10), app.debugDescription)
        reveal(logLine); tapOnPhone(logLine)
        let logText = app.descendants(matching: .any).matching(identifier: "card-log-text").firstMatch
        XCTAssertTrue(logText.waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertTrue(app.navigationBars[logName].exists, app.debugDescription)
        // The log's text draws, not only its place: a whole half-megabyte log in one Text once left the reader blank.
        let firstBlock = app.descendants(matching: .any).matching(identifier: "card-log-block").firstMatch
        XCTAssertTrue(firstBlock.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(drawsInk(firstBlock.screenshot().image), "The log reader's first block draws its text")
        picture("log-reader")
        tapOnPhone(app.buttons["Done"])
        XCTAssertTrue(logText.waitForAbsence(timeout: 10), "Done closes the log reader")
        // The home measures the recording and owns its duration label.
        let play = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Play the demo,")).firstMatch
        reveal(play)
        _ = try await home("capture-media-start")
        tapOnPhone(play)
        let player = app.descendants(matching: .any).matching(identifier: "card-recording").firstMatch
        XCTAssertTrue(player.waitForPresence(timeout: 10))
        // The body's Play already starts playback; AVKit may hide its controls before a short clip ends.
        // Completion comes from the real player's end notification, not a transient controls snapshot.
        XCTAssertTrue(app.staticTexts["recording-finished"].waitForPresence(timeout: 15), app.debugDescription)
        tapOnPhone(app.buttons["Play again"])
        XCTAssertTrue(app.staticTexts["recording-finished"].waitForPresence(timeout: 15))
        let mediaState = XCTAttachment(string: app.debugDescription)
        mediaState.name = "recording-controls"; mediaState.lifetime = .keepAlways; add(mediaState)
        picture("recording-playing")
        _ = try await home("capture-stop")
        tapOnPhone(app.buttons["Done"])
        try await verifyCardSound()
        try await verifyCardReading()
        let reply = app.textFields["card-reply"]
        reveal(reply)
        _ = try await home("capture-reply-start")
        focusForPhoneTyping(reply, in: app); reply.typeText("Keep the northern entrance clear.")
        let send = app.buttons["send-reply"]
        reveal(send); tapOnPhone(send)
        XCTAssertTrue(app.staticTexts["Keep the northern entrance clear."].waitForPresence(timeout: 10), app.debugDescription)
        // The reply wakes the first mate, whose answer joins this card's thread a turn later. The count is read once that
        // answer is in, or an answer landing after the read leaves the thread one longer than the count.
        let back = app.descendants(matching: .any).matching(identifier: "card-back").firstMatch
        XCTAssertTrue(back.waitForPresence(timeout: 10), app.debugDescription)
        let answer = try XCTUnwrap(fixture["replyAnswer"] as? String)
        XCTAssertTrue(back.staticTexts[answer].waitForPresence(timeout: 10), app.debugDescription)
        let replied = try await home("card-state", method: "GET")
        let thread = try XCTUnwrap(replied["thread"] as? [String: Any])
        let sent = thread["messages"] as? [[String: Any]] ?? []
        XCTAssertTrue(sent.contains {
            $0["who"] as? String == "captain" && $0["text"] as? String == "Keep the northern entrance clear."
        })
        // INF-1919 (the captain's Approve and build): the send turns the card over to its thread, where the reply shows.
        XCTAssertEqual(app.staticTexts["thread-count"].label, "THREAD · \(sent.count)")
        picture("card-thread-sent")
        // Card turns it back; the face's latest line names the reply, and an answer that lands there lights it.
        tapOnPhone(app.buttons["thread-return"])
        let cue = app.buttons["thread-cue"]
        XCTAssertTrue(cue.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(back.waitForAbsence(timeout: 10), "The face hides the back")
        let answered = try await home("thread-answer")
        XCTAssertTrue(waitForPhonePredicate(NSPredicate { _, _ in cue.value as? String == "1 new" }, object: cue, timeout: 10) == .completed,
                      app.debugDescription)
        XCTAssertTrue(app.buttons["put-aside-card"].exists, "A landing reply never turns the card")
        picture("card-thread-unread")
        tapOnPhone(cue)
        let threadAnswer = try XCTUnwrap(answered["threadAnswer"] as? String)
        // XCTest refuses a query string past 128 characters, and this answer is longer, so the label is matched instead.
        let answerLine = app.staticTexts.matching(NSPredicate(format: "label == %@", threadAnswer)).firstMatch
        XCTAssertTrue(answerLine.waitForPresence(timeout: 10), app.debugDescription)
        picture("card-thread")
        // A first mate message in the thread has a speaker button of its own; its reading shows the strip and Stop ends it.
        let messageSpeaker = back.buttons["read-aloud-message"].firstMatch
        XCTAssertTrue(messageSpeaker.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(messageSpeaker)
        let threadReading = app.descendants(matching: .any).matching(identifier: "card-reading").firstMatch
        XCTAssertTrue(threadReading.waitForPresence(timeout: 20), "A thread message reads in a strip: \(app.debugDescription)")
        tapOnPhone(app.buttons["card-reading-stop"])
        XCTAssertTrue(threadReading.waitForAbsence(timeout: 10), "Stop ends a message's reading")
        try verifyMessageLight(answerLine, in: back, link: try XCTUnwrap(answered["threadAddress"] as? String))
        // The first mate's reply in the message box has a speaker of its own, with the same strip and Stop; the
        // message box stays beside the thread, so the card stays turned over.
        let replySpeaker = app.buttons["read-aloud-reply"]
        XCTAssertTrue(replySpeaker.waitForPresence(timeout: 10), "The message box's reply has a speaker: \(app.debugDescription)")
        let replyLine = app.buttons["last-turn-reply"].firstMatch, replyPaper = try paper(of: replyLine), answerPaper = try paper(of: answerLine)
        tapOnPhone(replySpeaker)
        XCTAssertTrue(threadReading.waitForPresence(timeout: 20), "A message box reply reads in a strip: \(app.debugDescription)")
        waitForLight(replyLine, over: replyPaper, "The reply's sentence is lit in the message box")
        waitForLight(answerLine, over: answerPaper, shows: false, "No message of the thread is lit with it")
        picture("card-reading-reply")
        tapOnPhone(app.buttons["card-reading-stop"])
        XCTAssertTrue(threadReading.waitForAbsence(timeout: 10), "Stop ends the reply's reading")
        XCTAssertTrue(back.waitForPresence(timeout: 10), app.debugDescription)
        // INF-7045's plan, part 2: the answer's https address is a link that a tap opens in the browser; its comma and
        // the older public http address stay words.
        let address = try XCTUnwrap(answered["threadAddress"] as? String)
        let link = back.links[address]
        XCTAssertTrue(link.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(back.links.matching(NSPredicate(format: "label BEGINSWITH 'http'")).count, 1, app.debugDescription)
        tapOnPhone(link)
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 20), "A tap on the address opens it in the browser")
        app.activate()
        XCTAssertTrue(back.waitForPresence(timeout: 10), app.debugDescription)
        _ = try await home("capture-stop")
        // Command-backslash turns it back, as on the Mac; the line is read now.
        try await pressPhoneKey("\\", modifiers: .command, in: app)
        XCTAssertTrue(waitForPhonePredicate(NSPredicate { _, _ in cue.value as? String == "\(sent.count + 1) messages" }, object: cue, timeout: 10) == .completed,
                      app.debugDescription)
        try await verifyThreadLight(cue: cue, back: back)
        let browser = app.buttons["card-action-browser"]
        reveal(browser); tapOnPhone(browser)
        XCTAssertTrue(app.staticTexts["Do this on Test Mac mini."].waitForPresence(timeout: 10))

        _ = try await home("offline")
        outOfReach()
        XCTAssertFalse(app.buttons["put-aside-card"].isEnabled)
        XCTAssertFalse(app.buttons["card-action-body"].isEnabled)
        let atDisconnect = try await home("card-state", method: "GET")
        let bodyButton = app.webViews.buttons["Choose from the body"]
        reveal(bodyButton); tapOnPhone(bodyButton)
        // INF-6677: the phone answers the body's choice out of reach with its refusal, so the tap reached the choice and
        // not the log button above it, whose open reader then took the tap made after reconnecting.
        let refused = app.staticTexts.matching(identifier: "card-notice")
            .matching(NSPredicate(format: "label == %@", "Your computer is out of reach. Nothing will be sent later.")).firstMatch
        XCTAssertTrue(refused.waitForPresence(timeout: 10), app.debugDescription)
        picture("card-out-of-reach")
        _ = try await home("online")
        reach("Live", timeout: 20)
        let afterReconnect = try await home("card-state", method: "GET")
        let writes: ([String: Any]) -> Int = { state in (state["calls"] as? [[String: Any]] ?? []).filter { $0["channel"] as? String == "inf:cards:act" }.count }
        XCTAssertEqual(writes(afterReconnect), writes(atDisconnect), "An offline body action is never replayed")
        // INF-2553 (the captain: "the card leaves at the tap and the next card is up at once"): the body's choice
        // takes the card off Home while the computer still holds its request, so no second input can reach it.
        _ = try await home("hold-card-action")
        // A reading stops with the card's answer.
        reveal(app.buttons["read-aloud-card"]); tapOnPhone(app.buttons["read-aloud-card"])
        XCTAssertTrue(app.descendants(matching: .any).matching(identifier: "card-reading").firstMatch.waitForPresence(timeout: 20), app.debugDescription)
        reveal(bodyButton); tapOnPhone(bodyButton)
        _ = try await home("card-action-held")
        XCTAssertTrue(cardHeading(chart).waitForAbsence(timeout: 10), "A body choice shows at the tap, before the computer answers")
        picture("card-choice-at-tap")
        // This sees the strip leave with the card; that an answer ends a reading, and a card or revision in front does, is
        // CardReadingTests' (`eachStopRuleEndsTheReading`, `whatHappensToAnotherCardLeavesTheReadingAlone`).
        XCTAssertFalse(app.descendants(matching: .any).matching(identifier: "card-reading").firstMatch.exists, "An answer stops the reading with the card")
        _ = try await home("release-card-action")
        XCTAssertFalse(cardHeading(chart).exists, "The computer's answer leaves the choice as shown")
        let bodyChoice = try await home("card-state", method: "GET")
        XCTAssertEqual(writes(bodyChoice), writes(afterReconnect) + 1, "The choice sends one change")
        let bodyPast = try XCTUnwrap(bodyChoice["conversation"] as? [String: Any])
        XCTAssertEqual((bodyPast["ending"] as? [String: Any])?["actionId"] as? String, "body")
        // The choice wakes the first mate; its turn ends before INF-1060 below reads the footer's reply button.
        _ = try await home("script-choice-heard")
        _ = try await home("show-body-past")
        XCTAssertTrue(app.staticTexts["Past"].waitForPresence(timeout: 10))
        XCTAssertEqual((bodyPast["ending"] as? [String: Any])?["by"] as? String, "frame")
        let pastWords = try XCTUnwrap(bodyChoice["conversationEnding"] as? String)
        XCTAssertTrue(app.staticTexts["past-ending"].label.hasPrefix(pastWords), "A script's choice is not credited to the captain")
        // INF-1879: photograph the past card's minus only once its body is drawn, not its incoming shell.
        showCard(chart)
        picture("past-body-choice")
        tapOnPhone(app.buttons["put-aside-card"])
        showCard(note)
        // INF-2553 (the captain: "to its place in the stack, with a short notice where you are"): a close the
        // computer refuses brings the card back where it was and says why on Home.
        let refusal = "This card changed on your computer. Look at it again."
        _ = try await home("refuse-next-change", body: #"{"channel":"inf:cards:close","words":"\#(refusal)"}"#)
        tapOnPhone(app.buttons["put-aside-card"])
        let notice = app.buttons["change-notice"]
        XCTAssertTrue(notice.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(notice.label, refusal)
        XCTAssertTrue(cardHeading(note).waitForPresence(timeout: 10), "A refused close puts the card back")
        picture("card-close-refused")
        tapOnPhone(notice)
        XCTAssertTrue(notice.waitForAbsence(timeout: 10))
        // INF-4241: of the four refusals this part read, it keeps the upright close above; where a refused close puts the
        // card is PhoneIntentsTests' aRefusedCloseReturnsTheCardToItsPlace.
        // INF-2794: the note's own Got it sits in the pinned row under the hairline and reads it; a press the
        // computer still holds has already taken the card off Home.
        let gotIt = app.buttons["note-done"]
        XCTAssertTrue(gotIt.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(gotIt.label, "Got it")
        picture("note-got-it")
        // INF-4241: a choice leaving at the tap, before the computer answers, is read once in this part, on the body's
        // choice above, and on the merge part's note Done (testMergeCard).
        tapOnPhone(gotIt)
        XCTAssertTrue(cardHeading(note).waitForAbsence(timeout: 10), app.debugDescription)
        let closed = try await home("card-state", method: "GET")
        XCTAssertNotNil(closed["note"] as? [String: Any])
        XCTAssertEqual(closed["leaks"] as? Int, 0)
        // INF-1060, the captain: "after cards are dismissed, it doesn't extend back". With the last card closed,
        // the message box keeps its place and the column's width at the foot of Home.
        verifyPhoneComposerBounds(app: app)
        picture("cards-answered-and-closed")
        // INF-1059, the captain's "why images couldn't render inline?": a picture card already in the stack when the
        // phone comes back is drawn from the first cards read while the board read is still out, so its picture is asked
        // before the computer is in reach. The phone asks for it once it is in reach, rather than keeping a broken box.
        // The home's offline answers once it has closed the phone's connection and refuses new ones until online, so
        // the late card reaches the phone only through the board read after it comes back; no Out of reach wait is needed.
        _ = try await home("offline")
        let late = try await home("late-picture-card")
        let lateTitle = try XCTUnwrap(late["title"] as? String)
        _ = try await home("online")
        XCTAssertTrue(cardHeading(lateTitle).waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertTrue(app.webViews.staticTexts[try XCTUnwrap(late["words"] as? String)].waitForPresence(timeout: 10))
        _ = try await home("board-read-held")
        _ = try await home("release-board-read")
        reach("Live", timeout: 20)
        _ = try await home("late-picture-asked")
        picture("card-picture-after-reaching")
        tapOnPhone(app.buttons["put-aside-card"])
        XCTAssertTrue(cardHeading(lateTitle).waitForAbsence(timeout: 10))
        // The same after view in both themes supplies the release note's native hero pair.
        let hero = try await home("hero-card")
        showCard(try XCTUnwrap(hero["title"] as? String))
        XCTAssertTrue(app.webViews.staticTexts["Chart for daylight sailing"].waitForPresence(timeout: 10))
        verifyPhoneComposerBounds(app: app)
        picture("cards-hero-light")
        _ = try await home("appearance-dark", budget: displayBudget)
        XCTAssertTrue(app.webViews.staticTexts["Chart for night sailing"].waitForPresence(timeout: 10))
        verifyPhoneComposerBounds(app: app)
        picture("cards-hero-dark")
        _ = try await home("appearance-light", budget: displayBudget)
        // INF-944 item 5 with INF-945's pick: the Mac's row, pinned at the card's foot with no scrolling,
        // the default last at the right and every choice keeping a 44-point touch area.
        let keepChoice = app.buttons["card-action-keep"], waitChoice = app.buttons["card-action-wait"]
        XCTAssertTrue(waitForPhonePress(keepChoice), "The choices sit in view without scrolling")
        XCTAssertTrue(waitForPhonePress(waitChoice))
        // The answered count starts the first line, so the row wraps where its choices do not fit beside it.
        if abs(keepChoice.frame.midY - waitChoice.frame.midY) < 1 {
            XCTAssertLessThan(waitChoice.frame.maxX, keepChoice.frame.minX, "The default is drawn last")
        } else {
            XCTAssertGreaterThan(keepChoice.frame.minY, waitChoice.frame.minY, "The default is drawn last")
            XCTAssertEqual(keepChoice.frame.maxX, waitChoice.frame.maxX, accuracy: 1, "Each line sits at the trailing edge")
        }
        // XCUI reports the 44-point area in fractions of a pixel, such as 43.99999999999994.
        XCTAssertGreaterThanOrEqual(keepChoice.frame.height.rounded(), 44)
        XCTAssertLessThan(keepChoice.frame.width, app.scrollViews["card-scroll"].frame.width / 2, "A choice keeps its own width")
        // INF-944 item 3: a card minimized on the computer leaves the phone's stack.
        // INF-1517, the captain's picks: Home keeps no Minimized menu; the card waits in Tasks under Waiting on you,
        // in its own row since it has no task, and a tap brings it back on Home and on the computer.
        let heroTitle = try XCTUnwrap(hero["title"] as? String)
        _ = try await home("minimize-hero")
        XCTAssertTrue(cardHeading(heroTitle).waitForAbsence(timeout: 10), app.debugDescription)
        let pager = app.descendants(matching: .any).matching(identifier: "card-pager").firstMatch
        XCTAssertTrue(pager.waitForAbsence(timeout: 10), "Home shows no Minimized menu")
        tab("Tasks")
        let restore = app.buttons.matching(identifier: "minimized-card").matching(NSPredicate(format: "label == %@", heroTitle)).firstMatch
        XCTAssertTrue(restore.waitForPresence(timeout: 10), app.debugDescription)
        // INF-2928 piece 1: Waiting on you always shows its rows, so its header is a label, not a button, as on the Mac.
        XCTAssertLessThan(app.staticTexts["group-waiting"].frame.minY, restore.frame.minY, "It is listed under Waiting on you")
        picture("tasks-minimized")
        tapOnPhone(restore)
        XCTAssertTrue(cardHeading(heroTitle).waitForPresence(timeout: 10), "Its row brings the card back on Home")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "selected == true"), object: app.buttons["tab-home"], timeout: 10), .completed)
        let restored = try await home("hero-state", method: "GET")
        let restoredCard = try XCTUnwrap(restored["card"] as? [String: Any])
        XCTAssertNil(restoredCard["minimized"], "The phone brings it back on the computer too")
        // INF-4241: the phone at the largest standard type is the join-read part's to read (testJoinAndRead).
    }
}

/// True when the picture holds both a light and a dark area, as drawn text on its surface does in either appearance;
/// a blank surface is one shade. The half-way gap separates ink from its surface, not a pixel golden.
private func drawsInk(_ image: UIImage) -> Bool {
    guard let pixels = image.cgImage else { return false }
    let picture = CIImage(cgImage: pixels)
    let context = CIContext()
    func shade(_ filter: String) -> Double {
        var rgba = [UInt8](repeating: 0, count: 4)
        let reduced = picture.applyingFilter(filter, parameters: [kCIInputExtentKey: CIVector(cgRect: picture.extent)])
        context.render(reduced, toBitmap: &rgba, rowBytes: 4, bounds: CGRect(x: 0, y: 0, width: 1, height: 1),
                       format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB))
        return rgba.prefix(3).reduce(0.0) { $0 + Double($1) } / (3 * Double(UInt8.max))
    }
    return shade("CIAreaMaximum") - shade("CIAreaMinimum") > 0.5
}
