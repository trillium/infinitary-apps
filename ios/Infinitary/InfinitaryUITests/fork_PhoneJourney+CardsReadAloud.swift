import XCTest

/// The cards-read-aloud part (scripts/phone-test-plan.ts): its test and the steps only it takes.
extension PhoneJourney {
    /// The captain's ask, "The read aloud should highlight the section being read, sentence per sentence" ("The sentence
    /// being said", docs/ios.md), on the screen's own pixels: in a card's title, body and choices, in its thread and in the
    /// message box, each brought into view as it is reached, and the switch that puts the light out. The reading itself,
    /// its strip, its keys and what stops it, is cards-media's.
    func testReadAloudLight() async throws {
        // The check's simulators have no sound device, so a reading runs on the app's stand-in clock. A line takes ten
        // seconds at speed 1, shared evenly by its sentences, which is time to see a sentence lit and then the next.
        app.launchEnvironment["INFINITARY_TEST_SPEECH_CLOCK"] = "10"
        app.launchArguments += ["-phone.readCardsAloud", "YES"]
        try await launchJoined()
        let fixture = try await home("cards-fixture")
        showCard(try XCTUnwrap(fixture["conversation"] as? String))
        waitForShownBodyRevealed()
        let line = try await verifyCardLight()
        try await verifyLightSwitch(line: line)
        try await verifyThreadLights(answer: try XCTUnwrap(fixture["replyAnswer"] as? String))
    }

    /// The light display's card, which the title and the body are written on (`PhoneTheme.surface`).
    private var cardPaper: UInt32 { 0xffffff }
    private var toggle: XCUIElement { app.buttons["card-reading-toggle"] }

    /// Holds the reading where it is, so nothing it lights leaves while it is read off the screen.
    private func pauseReading() {
        XCTAssertTrue(toggle.waitForPresence(timeout: 20), app.debugDescription)
        tapOnPhone(toggle)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in self.toggle.label == "Play" }, object: nil, timeout: 10), .completed,
                       "Pause holds the reading: \(toggle.label)")
    }

    private func stopReading(_ what: String) {
        tapOnPhone(app.buttons["card-reading-stop"])
        XCTAssertTrue(toggle.waitForAbsence(timeout: 10), what)
    }

    /// Brings the card's title and the body's first line back into view. The reading strip stands under the body in the
    /// card's own scroller, so a press on it takes the top of a card longer than the phone off the screen.
    private func showCardTop() { show(app.staticTexts["card-title"].firstMatch, in: app.scrollViews["card-scroll"]) }

    /// Drags `scroller` toward `words` until all of them show, and requires that they do. Each drag goes only as far as
    /// the words need, so a title at the top pulls nothing past the scroller's own top.
    private func show(_ words: XCUIElement, in scroller: XCUIElement) {
        func room() -> CGRect { phoneCardReadingBounds(scroller, app: app) }
        func shows() -> Bool { room().contains(phoneAccessibilityBounds(words.frame)) }
        for _ in 0..<8 where !shows() {
            let shown = room(), place = phoneAccessibilityBounds(words.frame)
            let need = place.maxY > shown.maxY ? place.maxY - shown.maxY + 8 : place.minY - shown.minY - 8
            slowDrag(scroller, by: max(-shown.height * 0.8, min(shown.height * 0.8, need)))
            waitForSteadyTarget(words)
        }
        XCTAssertTrue(shows(), "\(words) is in view: \(words.frame) in \(scroller.frame)")
    }

    /// Drags `scroller` up by most of what it shows until `shows` is false.
    private func dragAway(in scroller: XCUIElement, steady: XCUIElement, while shows: () -> Bool) {
        for _ in 0..<4 where shows() {
            slowDrag(scroller, by: phoneCardReadingBounds(scroller, app: app).height * 0.8)
            waitForSteadyTarget(steady)
        }
    }

    /// Drags `scroller` by `distance` points, up for a positive one, slowly and at rest before the lift, as someone does
    /// who means to stop where they let go. XCTest's swipe leaves a scroller gliding for seconds after its pixels hold
    /// still, and a tap in the glide only stops it, as on any iPhone: a tap on a body line 5 s after a swipe moved no
    /// reading, since WebKit never made it a click. Each drag runs a quarter of the way in from the leading edge, clear of
    /// the jump-down button that stands centred at a thread's foot once it is scrolled up: a drag that starts on the
    /// button presses it and scrolls nothing. A scroller's pan starts only once the finger has gone 10 points and moves
    /// the content by the rest, so the finger goes 10 points further than `distance`: a drag asked for 381 points moved
    /// a card 371, and one asked for 10 moved it not at all.
    private func slowDrag(_ scroller: XCUIElement, by distance: CGFloat) {
        let room = phoneCardReadingBounds(scroller, app: app), travel = distance + (distance < 0 ? -10 : 10)
        let start = app.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: room.minX + room.width / 4, dy: room.midY + travel / 2))
        start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: -travel)), withVelocity: .slow,
                    thenHoldForDuration: 0.3)
    }

    /// The title; the body's first line, its first sentence and then its second while the strip still names that line;
    /// someone who scrolls the sentence away, who is left there; and, with no press, a line below the screen and then a
    /// choice, each brought into view as the clock reaches it. A reading started from the card's foot brings the title
    /// back. Leaves a reading paused on the body's first line, which it returns.
    private func verifyCardLight() async throws -> XCUIElement {
        let title = app.staticTexts["card-title"].firstMatch, scroller = app.scrollViews["card-scroll"]
        let body = app.webViews.matching(identifier: "card-body").firstMatch
        let line = body.staticTexts.element(boundBy: 0)
        let speaker = app.buttons["read-aloud-card"], count = app.staticTexts["card-reading-count"]
        let speed = app.buttons["card-reading-speed"]
        func isLine(_ number: Int) -> Bool { count.label.hasPrefix("Line \(number) of ") }
        func reads(_ number: Int, timeout: TimeInterval = 10) {
            XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in isLine(number) }, object: nil, timeout: timeout), .completed,
                           "The reading comes to line \(number): \(count.label)")
        }
        func inView(_ element: XCUIElement) -> Bool {
            phoneCardReadingBounds(scroller, app: app).contains(phoneAccessibilityBounds(element.frame))
        }
        XCTAssertTrue(line.waitForPresence(timeout: 10), app.debugDescription)
        showCardTop()
        tapOnPhone(speaker)
        waitForLight(title, over: cardPaper, "The title is lit while it is read")
        waitForLight(line, over: cardPaper, shows: false, "Only the sentence being said is lit")
        picture("card-reading-title")

        // A tap on a line of the body takes the reading there, and a paused one stays paused.
        pauseReading()
        showCardTop()
        tapOnPhone(line)
        reads(2)
        waitForLight(line, over: cardPaper, opening: true, "A paused reading keeps its line's first sentence lit")
        waitForLight(title, over: cardPaper, shows: false, "The title's light left with its line")
        // The sentence lit in the card's body, in both appearances, for the change's pictures.
        try await appearances("card-reading-first-sentence", showing: line)

        // From here the clock says the lines. A tap on the line being said says it again from its first sentence.
        tapOnPhone(toggle)
        showCardTop()
        tapOnPhone(line)
        waitForLight(line, over: cardPaper, opening: true, "A tapped line is lit from its first sentence")
        waitForLight(line, over: cardPaper, opening: true, shows: false, "The first sentence's light goes as the second is said")
        waitForLight(line, over: cardPaper, "The second sentence is lit")
        picture("card-reading-second-sentence")
        XCTAssertTrue(isLine(2), "The light moved inside the line: \(count.label)")

        tapOnPhone(line)
        let next = body.images["Blue harbour survey"].firstMatch
        dragAway(in: scroller, steady: body) { phoneCardReadingBounds(scroller, app: app).intersects(line.frame) || inView(next) }
        XCTAssertFalse(phoneCardReadingBounds(scroller, app: app).intersects(line.frame), "The drag took the sentence out of view: \(line.frame)")
        XCTAssertFalse(inView(next), "It took the picture said next too, which a reading that followed would bring back: \(next.frame)")
        let left = body.frame.minY
        reads(3, timeout: 20)
        XCTAssertTrue(phoneStaysUnsatisfied(NSPredicate { _, _ in abs(body.frame.minY - left) > 1 }, object: nil, for: 1.5),
                      "A reading scrolled away from leaves the card where it is: \(body.frame.minY), was \(left)")

        // Twice as fast from here, where the steps wait for whole lines. A tap back on the first line is followed again.
        for _ in 0..<3 { tapOnPhone(speed) }
        XCTAssertEqual(speed.label, "Speed 2×")
        showCardTop()
        tapOnPhone(line)
        let below = body.staticTexts["Move the harbour marker."].firstMatch, choice = app.buttons["card-action-browser"]
        XCTAssertFalse(inView(below), "The line starts below the screen: \(below.frame) in \(scroller.frame)")
        tapOnPhone(body.staticTexts["The approach in three legs"].firstMatch)
        // A picture is said between the two. The choice is four lines after: the sound clip's caption, the word that leads
        // the choices and Decline, which the app adds, come first.
        waitForLight(below, over: cardPaper, timeout: 20, "The line from below the screen is lit")
        waitForSteadyTarget(below)
        XCTAssertTrue(inView(below), "The line being said is brought into view: \(below.frame) in \(scroller.frame)")
        XCTAssertFalse(inView(title), "The card scrolled to it: \(title.frame) in \(scroller.frame)")
        picture("card-reading-followed")
        waitForLight(choice, over: cardPaper, timeout: 40, "The choice being said is lit on its button")
        waitForSteadyTarget(choice)
        XCTAssertTrue(inView(choice), "The choice being said is brought into view: \(choice.frame) in \(scroller.frame)")
        picture("card-reading-choice")
        waitForLight(choice, over: cardPaper, shows: false, timeout: 20, "The choice's light goes as the last one is said")
        XCTAssertTrue(count.waitForAbsence(timeout: 20), "The reading ends by itself after the last choice")

        XCTAssertFalse(inView(title), "The card stays at its foot: \(title.frame) in \(scroller.frame)")
        tapOnPhone(speaker)
        waitForLight(title, over: cardPaper, "A new reading's title is lit")
        // The next line, also at the top, would bring the title into view too, its own light crossing the title on the way.
        XCTAssertTrue(isLine(1), "The title is brought in while it is read, not with the line after it: \(count.label)")
        waitForSteadyTarget(title)
        XCTAssertTrue(inView(title), "A new reading brings its title back into view: \(title.frame) in \(scroller.frame)")
        pauseReading()
        tapOnPhone(speed)
        XCTAssertEqual(speed.label, "Speed 1×")
        showCardTop()
        tapOnPhone(line)
        reads(2)
        return line
    }

    /// The captain's standing ask that a new feature stands behind a switch that is on at first: under Read cards aloud,
    /// the highlight switch is on though nothing set it; Space turns it off by keys while a card is read, which goes on
    /// with no light, and Return turns it back on. Takes a reading paused on `line` and stops it.
    private func verifyLightSwitch(line: XCUIElement) async throws {
        waitForLight(line, over: cardPaper, opening: true, "The sentence is lit")
        let highlight = app.switches["phone-read-highlight"]
        for (key, name, value) in [(" ", "Space turns it off", "0"), ("\n", "Return turns it on", "1")] {
            try await openAppearanceByKeys()
            XCTAssertTrue(highlight.waitForPresence(timeout: 10), app.debugDescription)
            waitForSteadyTarget(phoneThemeTiles)
            // Theme holds focus as Appearance opens, with Language under it; the rows from there to the switch depend on
            // what the device has seen.
            let rows = ["phone-swipe-to-decide", "phone-fold-split", "phone-pencil-top", "phone-cards-room", "phone-read-cards-aloud"].filter { app.switches[$0].exists }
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
            waitForLight(line, over: cardPaper, opening: true, shows: value == "1", value == "1" ? "On again, the sentence is lit" : "Off, nothing is lit")
        }
        stopReading("Stop ends the reading")
        showCardTop()
        waitForLight(line, over: cardPaper, opening: true, shows: false, "Stop takes the light with it")
    }

    /// A message of the card's thread, the first mate's reply in the message box beside it, and then the whole thread.
    private func verifyThreadLights(answer: String) async throws {
        let reply = app.textFields["card-reply"], back = app.descendants(matching: .any).matching(identifier: "card-back").firstMatch
        reveal(reply)
        focusForPhoneTyping(reply, in: app); reply.typeText("Keep the northern entrance clear.")
        let send = app.buttons["send-reply"]
        reveal(send); tapOnPhone(send)
        XCTAssertTrue(back.staticTexts[answer].waitForPresence(timeout: 20), app.debugDescription)
        let answered = try await home("thread-answer")
        let threadAnswer = try XCTUnwrap(answered["threadAnswer"] as? String)
        // XCTest refuses a query string past 128 characters, and this answer is longer, so the label is matched instead.
        let answerLine = back.staticTexts.matching(NSPredicate(format: "label == %@", threadAnswer)).firstMatch
        XCTAssertTrue(answerLine.waitForPresence(timeout: 10), app.debugDescription)
        try verifyMessageLight(answerLine, in: back, link: try XCTUnwrap(answered["threadAddress"] as? String))

        // The message box is at rest beside a card and shows its last reply and speaker only while focused.
        let focused = focusBoxForLastTurn()
        let replyLine = app.buttons["last-turn-reply"].firstMatch, replyPaper = try paper(of: replyLine), answerPaper = try paper(of: answerLine)
        tapOnPhone(app.buttons["read-aloud-reply"])
        // The reply is one short line, whose reading would end by itself under the checks.
        pauseReading()
        waitForLight(replyLine, over: replyPaper, "The reply's sentence is lit in the message box")
        waitForLight(answerLine, over: answerPaper, shows: false, "No message of the thread is lit with it")
        picture("card-reading-reply")
        stopReading("Stop ends the reply's reading")
        if focused { try await dismissKeyboardForProbe() }
        tapOnPhone(app.buttons["thread-return"])
        XCTAssertTrue(back.waitForAbsence(timeout: 10), app.debugDescription)
        try await verifyThreadLight(back: back)
    }

    /// The newest answer's sentences, lit one after the other in that message only; the address in the second stays a link.
    private func verifyMessageLight(_ words: XCUIElement, in back: XCUIElement, link: String) throws {
        let earlier = back.staticTexts["The chart is ready."].firstMatch, thread = app.scrollViews["card-thread"]
        show(words, in: thread)
        let paper = try paper(of: words)
        let speaker = back.buttons.matching(identifier: "read-aloud-message").allElementsBoundByIndex.last
        tapOnPhone(try XCTUnwrap(speaker, app.debugDescription))
        pauseReading()
        // A message's first line says who wrote it, and its second is the words.
        tapOnPhone(app.buttons["card-reading-forward"])
        waitForLight(words, over: paper, opening: true, "The message's first sentence is lit")
        tapOnPhone(toggle)
        waitForLight(words, over: paper, opening: true, shows: false, "Its light goes as the next is said")
        pauseReading()
        waitForLight(words, over: paper, "The message's second sentence is lit")
        XCTAssertTrue(back.links[link].exists, "The lit address stays a link: \(app.debugDescription)")
        picture("card-reading-message")
        show(earlier, in: thread)
        waitForLight(earlier, over: paper, shows: false, "Another message is not lit")
        show(words, in: thread)
        waitForLight(words, over: paper, "The message being read is still the one lit")
        stopReading("Stop ends the message's reading")
    }

    /// A thread longer than the screen, read from its title: the title over it is lit and the thread stays at its foot; the
    /// first message is brought in from there, and the last once the reading reaches it. Someone who scrolls away between
    /// them is left there. The card's face behind the thread stands where it was left when the card is turned back.
    private func verifyThreadLight(back: XCUIElement) async throws {
        let survey = try await home("thread-survey")
        let count = try XCTUnwrap(survey["count"] as? Int)
        let words = { (key: String) -> XCUIElement in
            // Past XCTest's 128 characters too.
            back.staticTexts.matching(NSPredicate(format: "label == %@", survey[key] as? String ?? key)).firstMatch
        }
        let face = app.scrollViews["card-scroll"], title = app.staticTexts["card-title"].firstMatch, cue = app.buttons["thread-cue"]
        let body = app.webViews.matching(identifier: "card-body").firstMatch
        dragAway(in: face, steady: body) { phoneCardReadingBounds(face, app: app).intersects(title.frame) }
        reveal(cue)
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
        waitForLight(heading, over: paper, "The title over the thread is lit")
        XCTAssertFalse(app.buttons["thread-jump"].exists, "The title moves nothing, so the thread is still at its foot")
        pauseReading()
        // Each message is two lines: who wrote it, then its words.
        let forward = app.buttons["card-reading-forward"]
        for _ in 0..<2 { tapOnPhone(forward) }
        waitForLight(first, over: paper, "The thread's first message is lit")
        waitForSteadyTarget(first)
        XCTAssertTrue(opens(first), "It is brought into view from the thread's foot: \(first.frame) in \(thread.frame)")
        XCTAssertFalse(opens(last), "The last message is off the screen: \(last.frame) in \(thread.frame)")
        picture("card-reading-thread-first")
        // Someone who scrolls the message away is left there as the reading goes on to the next writer, and back at it the
        // reading is followed again.
        dragAway(in: thread, steady: first) { opens(first) }
        XCTAssertFalse(opens(first), "The drag took the message out of view: \(first.frame) in \(thread.frame)")
        let place = first.frame.minY
        tapOnPhone(forward)
        XCTAssertTrue(phoneStaysUnsatisfied(NSPredicate { _, _ in abs(first.frame.minY - place) > 1 }, object: nil, for: 1.5),
                      "A reading scrolled away from leaves the thread where it is: \(first.frame.minY), was \(place)")
        for _ in 0..<8 where !opens(first) {
            let room = phoneCardReadingBounds(thread, app: app)
            slowDrag(thread, by: max(-room.height * 0.8, min(room.height * 0.8, first.frame.minY - room.minY - 8)))
            waitForSteadyTarget(first)
        }
        XCTAssertTrue(opens(first), "The drag back shows the message: \(first.frame) in \(thread.frame)")
        for _ in 0..<(2 * (count - 1) - 1) { tapOnPhone(forward) }
        waitForLight(last, over: paper, "The thread's last message is lit")
        waitForSteadyTarget(last)
        XCTAssertTrue(opens(last), "The thread is followed from message to message: \(last.frame) in \(thread.frame)")
        picture("card-reading-thread-last")
        tapOnPhone(app.buttons["thread-return"])
        XCTAssertTrue(back.waitForAbsence(timeout: 10), app.debugDescription)
        waitForSteadyTarget(body)
        XCTAssertEqual(body.frame.minY, left, accuracy: 1, "Reading the thread left the card's face where it was")
        stopReading("Stop ends the thread's reading")
    }

    /// The color a place draws under its words before anything in it is lit.
    private func paper(of element: XCUIElement) throws -> UInt32 {
        waitForSteadyTarget(element)
        let image = try XCTUnwrap(XCUIScreen.main.screenshot().image.cgImage), raster = try XCTUnwrap(SRGBRaster(image))
        let scale = CGFloat(image.width) / app.frame.width
        return try XCTUnwrap(raster.paper(in: element.frame.applying(CGAffineTransform(scaleX: scale, y: scale))))
    }

    /// Waits until `element` draws the reading's light, or does not: the light display's `accentDim`
    /// (PhoneTheme.generated.swift), a tenth of 0e8fd0, over `paper`. `opening` reads only where its first words start.
    /// Pixels off the screen draw no light either, so a place that should be unlit has to be on it.
    private func waitForLight(_ element: XCUIElement, over paper: UInt32, opening: Bool = false, shows: Bool = true,
                              timeout: TimeInterval = 10, _ what: String) {
        let lit = [16, 8, 0].reduce(UInt32(0)) { color, shift in
            let channel = Double(paper >> UInt32(shift) & 0xff) * 0.9 + Double(UInt32(0x0e8fd0) >> UInt32(shift) & 0xff) * 0.1
            return color | UInt32(channel.rounded()) << UInt32(shift)
        }
        // The smoothed edges of a link's letters draw up to a few hundred pixels of this very color with nothing lit, and
        // the smallest light read here, the first words of a sentence, fills several thousand.
        let least = 1_000
        var drawn = 0
        let result = waitForPhonePredicate(NSPredicate { _, _ in
            guard let image = XCUIScreen.main.screenshot().image.cgImage, let raster = SRGBRaster(image) else { return false }
            let scale = CGFloat(image.width) / self.app.frame.width
            var place = element.frame
            if opening { place.size = CGSize(width: 60, height: 14) }
            drawn = raster.count(lit, in: place.applying(CGAffineTransform(scaleX: scale, y: scale)))
            return shows ? drawn >= least : drawn < least && self.app.frame.contains(place)
        }, object: nil, timeout: timeout)
        XCTAssertEqual(result, .completed, "\(what): \(drawn) pixels of \(element) at \(element.frame) draw \(String(lit, radix: 16))")
    }
}
