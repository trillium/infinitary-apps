import XCTest

/// The cards-top-bar part (scripts/phone-test-plan.ts): its test and the steps only it takes.
extension PhoneJourney {
    /// INF-6136, the captain: "now the header area is sticky and takes a massive vertical space, leaving not much space
    /// for card content, and the bottom action buttons area can't even show. i do appreciate a sticky header but i think
    /// it should limit to only the top bar to provide the minimize button row (whose Y offset seems off too, but
    /// vertically centered on the same line as the text line)".
    /// Data: a crewmate's decision with the tallest head a card draws (task key, place, model, a four-line title and a
    /// revised line), a body several screens long with a required question, three choices and a thread, beside a short
    /// first mate card.
    /// Completion, on an upright iPhone, for both cards, as each first shows and after the thread, a revision and Card, a
    /// choice pressed with the question unanswered, a swipe to the neighbour and back, and a turn onto the side and back:
    /// only a 44-point bar stays in place, the minus's centre sits on its line's centre, the title scrolls away with the
    /// body, and every choice can be pressed at rest or after one scroll to the body's end. Each step's problems are
    /// gathered and reported together, so a failing run names every step that broke.
    /// FORK-734 adds the receding bars, step 6: `recedingBarsProblems`, and FORK-1503 the roomier layout, step 7:
    /// `roomierProblems`.
    func testCardTopBar() async throws {
        try await launchJoined()
        let fixture = try await home("top-bar-card")
        let title = try XCTUnwrap(fixture["title"] as? String)
        let shortTitle = try XCTUnwrap(fixture["shortTitle"] as? String)
        var problems: [String] = []
        showCard(title)
        waitForShownBodyRevealed()
        problems += topBarProblems("1 first shown")
        // The release note's hero pair: the card at rest, its bar, title and body's start, in both appearances.
        try await appearances("top-bar-hero", showing: app.buttons["put-aside-card"])
        try await verifyCardReport()

        // The thread, the crewmate's revision while it shows, then Card back to the face.
        let cue = app.buttons["thread-cue"]
        XCTAssertTrue(cue.waitForPresence(timeout: 10), app.debugDescription)
        reveal(cue); tapOnPhone(cue)
        let back = app.descendants(matching: .any).matching(identifier: "card-back").firstMatch
        XCTAssertTrue(back.waitForPresence(timeout: 10), app.debugDescription)
        let revised = try await home("top-bar-card-revise")
        let added = try XCTUnwrap(revised["added"] as? String)
        let cardButton = app.buttons["thread-return"]
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == 'updated'"), object: cardButton, timeout: 20), .completed,
                       app.debugDescription)
        tapOnPhone(cardButton)
        XCTAssertTrue(back.waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.webViews.staticTexts[added].waitForPresence(timeout: 10), app.debugDescription)
        problems += topBarProblems("2 thread, revision and Card")

        // A choice pressed with the required question unanswered keeps the card and says the question waits.
        let both = app.buttons["card-action-both"]
        reveal(both); tapOnPhone(both)
        XCTAssertTrue(app.staticTexts["card-error"].waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(cardHeading(title).exists, "The default choice was sent with its required question unanswered")
        problems += topBarProblems("3 choice with the question unanswered")

        // A swipe to the neighbour, whose short card keeps the same bar, and back.
        cardHeading(title).swipeLeft()
        if !cardHeading(shortTitle).waitForPresence(timeout: 10) { cardHeading(title).swipeRight() }
        XCTAssertTrue(cardHeading(shortTitle).waitForPresence(timeout: 10), app.debugDescription)
        waitForShownBodyRevealed()
        problems += topBarProblems("4a the short neighbour")
        cardHeading(shortTitle).swipeRight()
        if !cardHeading(title).waitForPresence(timeout: 10) { cardHeading(shortTitle).swipeLeft() }
        XCTAssertTrue(cardHeading(title).waitForPresence(timeout: 10), app.debugDescription)
        waitForShownBodyRevealed()
        problems += topBarProblems("4b back from the neighbour")

        // On its side and upright again.
        let minus = app.buttons["put-aside-card"]
        turnPhone(to: .landscapeLeft, in: app, moving: minus)
        picture("top-bar-on-its-side")
        turnPhone(to: .portrait, in: app, moving: minus)
        problems += topBarProblems("5 turned on its side and back")
        problems += try await recedingBarsProblems(shortTitle: shortTitle)
        problems += try await roomierProblems(title: title, shortTitle: shortTitle)

        XCTAssertTrue(problems.isEmpty, problems.joined(separator: "\n"))
    }

    /// INF-14415, the captain's choice "Privately to Infinitary Labs, typed facts only, no words" (docs/sharing.md, "A
    /// report of a model's words"): the crewmate's card offers Report in its bar, whose sheet asks why and lists what
    /// would go, the writer as the computer's preview names it. This test home's build has no address to send reports to,
    /// so with a reason picked Send stays off and the line under it says so; Cancel leaves the card as it was.
    private func verifyCardReport() async throws {
        let flag = app.buttons["card-report"]
        XCTAssertTrue(flag.waitForPresence(timeout: 10), "A crewmate's card offers Report: \(app.debugDescription)")
        XCTAssertEqual(flag.label, "Report this card")
        tapOnPhone(flag)
        let send = app.buttons["report-send"]
        XCTAssertTrue(send.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertFalse(send.isEnabled, "Send waits for a reason")
        XCTAssertEqual(app.staticTexts["report-fact-1"].label, "That it was a card")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label == %@", "That a crewmate wrote it"),
                                             object: app.staticTexts["report-fact-2"], timeout: 10), .completed, app.debugDescription)
        let reason = app.buttons["report-reason-violent"]
        tapOnPhone(reason)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "selected == true"), object: reason, timeout: 10), .completed,
                       app.debugDescription)
        let line = app.staticTexts["report-line"]
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label ENDSWITH %@", "has no address to send reports to."),
                                             object: line, timeout: 10), .completed, app.debugDescription)
        XCTAssertFalse(send.isEnabled, "A computer with no address to send to keeps Send off")
        XCTAssertTrue(app.staticTexts["report-never"].exists, app.debugDescription)
        try await appearances("report-sheet", showing: reason)
        tapOnPhone(app.buttons["report-cancel"])
        XCTAssertTrue(send.waitForAbsence(timeout: 10), app.debugDescription)
    }

    /// FORK-734, the captain: "scrolling down should take away both of the option sections including the chat panel
    /// and scrolling up should kind of swipe everything back or shower everything back into the UI such that when we are
    /// using the phone then we get to use as much of the viewport as possible", the settings top bar "auto hidden when
    /// we scroll down" and the left/right options too.
    /// On the long card at its top, with a draft in the message box: a drag reading further down takes Settings, the
    /// tab strip, the count and the message box away while the card grows into their room and keeps its own bar; a short
    /// drag back up brings each back, pressable, with the draft, and so does a pull past the top of the thread, which fits
    /// whole, after reading down again; Command-2 shows Tasks with its bar and Command-1 Home
    /// with its bars; Shift-Command-] or a swipe to the short neighbour shows it with the bars; and with More room for
    /// cards turned off, reading down keeps them.
    private func recedingBarsProblems(shortTitle: String) async throws -> [String] {
        var problems: [String] = []
        let say = { (words: String) in problems.append("6 receding bars: \(words)") }
        let scroll = app.scrollViews["card-scroll"].firstMatch
        let body = app.webViews.matching(identifier: "card-body").firstMatch
        let field = app.textFields["message-box"]
        let receded = app.descendants(matching: .any).matching(identifier: "phone-composer-receded").firstMatch
        let cardFrame = shownCardFrame
        let bars: [(name: String, element: XCUIElement)] = [
            ("Settings", app.buttons["phone-settings"]), ("the Home tab", app.buttons["tab-home"]),
            ("the count", app.descendants(matching: .any).matching(identifier: "card-pager").firstMatch),
            ("the message box", field)]
        // Each look starts from the state the one before it found, so the step ends at the first look that finds the
        // bars in the wrong place, before every later wait runs out in turn.
        func barsShow(_ when: String) -> Bool {
            let found = problems.count
            if !receded.waitForAbsence(timeout: 10) { say("the bars stayed away \(when)") }
            for bar in bars where !(bar.element.waitForPresence(timeout: 10) && waitForPhonePress(bar.element)) {
                say("\(bar.name) cannot be pressed \(when)")
            }
            return problems.count == found
        }
        func barsGone(_ when: String) -> Bool {
            let found = problems.count
            if !receded.waitForPresence(timeout: 10) { say("the message box stayed in view \(when)") }
            for bar in bars where bar.element.exists && bar.element.isHittable { say("\(bar.name) still shows \(when)") }
            return problems.count == found
        }

        let draft = "Check the harbour lights first"
        focusForPhoneTyping(field, in: app); field.typeText(draft)
        tapOnPhone(app.buttons["dismiss-phone-keyboard"])
        XCTAssertTrue(app.keyboards.firstMatch.waitForAbsence(timeout: 10), app.debugDescription)
        settleCardScroll(scroll, body: body, up: false)
        guard barsShow("at rest") else { return problems }
        let restHeight = cardFrame.frame.height

        dragPhoneCard(scroll, by: -160, in: app)
        guard barsGone("after reading further down") else { return problems }
        let grown = cardFrame.frame.height - restHeight
        // The top bar alone is 44 points or more, the message box with its last turn more again.
        if grown < 88 { say(String(format: "the card grew %.1f pt into the room the bars left", grown)) }
        if !waitForPhonePress(app.buttons["put-aside-card"]) { say("the card's own bar left with the top bar") }
        picture("top-bar 6 bars receded")
        // The release note's hero pair: the card under the status bar with the bars away, in both appearances.
        try await appearances("bars-receded-hero", showing: app.buttons["put-aside-card"])
        guard barsGone("after the appearances changed") else { return problems }

        dragPhoneCard(scroll, by: 60, in: app)
        guard barsShow("after a short drag back up") else { return problems }
        if field.value as? String != draft { say("the message box came back holding \(String(describing: field.value))") }
        picture("top-bar 6 bars back")

        // The thread fits whole, so no scroll of its own can bring the bars back: while they are away it bounces, and a
        // pull past its top brings them back.
        dragPhoneCard(scroll, by: -160, in: app)
        guard barsGone("before turning to the thread") else { return problems }
        try await pressPhoneKey("\\", modifiers: .command, in: app)
        let thread = app.scrollViews["card-thread"].firstMatch
        guard thread.waitForPresence(timeout: 10) else { say("Command-\\ never turned to the thread"); return problems }
        guard barsGone("on the thread") else { return problems }
        dragPhoneCard(thread, by: 60, in: app)
        guard barsShow("after a pull past the thread's top") else { return problems }
        try await pressPhoneKey("\\", modifiers: .command, in: app)
        XCTAssertTrue(thread.waitForAbsence(timeout: 10), app.debugDescription)

        dragPhoneCard(scroll, by: -160, in: app)
        guard barsGone("before Command-2") else { return problems }
        try await pressPhoneKey("2", modifiers: .command, in: app)
        let tasksTab = app.buttons["tab-tasks"]
        if waitForPhonePredicate(NSPredicate(format: "selected == true"), object: tasksTab, timeout: 10) != .completed {
            say("Command-2 left Tasks unshown or its tab strip away")
        }
        try await pressPhoneKey("1", modifiers: .command, in: app)
        guard barsShow("back on Home after Command-1") else { return problems }

        // The chevrons' keys still turn the page while the chevrons stand back, and the card they bring shows the bars.
        let longTitle = app.staticTexts["card-title"].label
        dragPhoneCard(scroll, by: -160, in: app)
        guard barsGone("before Shift-Command-]") else { return problems }
        try await pressPhoneKey("]", modifiers: [.command, .shift], in: app)
        if !cardHeading(shortTitle).waitForPresence(timeout: 10) { say("Shift-Command-] never showed the short neighbour") }
        guard barsShow("after Shift-Command-] to the neighbour") else { return problems }
        try await pressPhoneKey("[", modifiers: [.command, .shift], in: app)
        XCTAssertTrue(cardHeading(longTitle).waitForPresence(timeout: 10), app.debugDescription)
        waitForShownBodyRevealed()

        dragPhoneCard(scroll, by: -160, in: app)
        guard barsGone("before the swipe to the neighbour") else { return problems }
        swipeRowLeft(from: scroll)
        if !cardHeading(shortTitle).waitForPresence(timeout: 10) { say("the swipe never showed the short neighbour") }
        guard barsShow("on the short neighbour") else { return problems }

        // The fork's rule puts the feature behind More room for cards, which ships on: turned off, reading the long card
        // down keeps every bar where it stood.
        tapOnPhone(app.buttons["phone-settings"])
        showThisPhoneSide()
        let appearanceRow = app.buttons["phone-settings-appearance"]
        XCTAssertTrue(appearanceRow.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(appearanceRow)
        let room = app.switches["phone-cards-room"].firstMatch
        XCTAssertTrue(room.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(room)
        if waitForPhonePredicate(NSPredicate(format: "value == '0'"), object: room, timeout: 10) != .completed {
            say("More room for cards did not turn off")
        }
        closeComputerDetails()
        cardHeading(shortTitle).swipeRight()
        if !cardHeading(longTitle).waitForPresence(timeout: 10) { cardHeading(shortTitle).swipeLeft() }
        XCTAssertTrue(cardHeading(longTitle).waitForPresence(timeout: 10), app.debugDescription)
        waitForShownBodyRevealed()
        dragPhoneCard(scroll, by: -160, in: app)
        _ = barsShow("after reading down with More room for cards off")
        return problems
    }

    /// FORK-1503, the captain: "i want the areas in red to have their size reduced to give more room for the cards. The
    /// area in yellow i want it to default to hidden until we swipe up". The journey launches with Full-width cards and
    /// Top bar hidden on Home off, today's layout, which steps 1 to 6 read; this step turns both on, and More room for
    /// cards back on, with the arrow keys, then reads, on the long card: the card across the screen's width with its text 8
    /// points in; the buttons at the screen's top right, 8 points in and 6 under the card's top, staying put as the card
    /// changes; the count's pill above the message box, away while the card reads down and the keyboard is up; the top bar
    /// away at rest and shown by a pull, by reading 24 points back up and by a swipe up on the message box, and hidden by
    /// another card, reading down and the keyboard; and Shift-Command-T, Command-1 to -4 and Command-Comma.
    private func roomierProblems(title: String, shortTitle: String) async throws -> [String] {
        var problems: [String] = []
        let say = { (words: String) in problems.append("7 roomier cards: \(words)") }
        let screen = app.frame
        let settings = app.buttons["phone-settings"]
        let minus = app.buttons["put-aside-card"]
        let field = app.textFields["message-box"]
        let next = app.buttons["next-card"]
        let receded = app.descendants(matching: .any).matching(identifier: "phone-composer-receded").firstMatch
        func barShows(_ shows: Bool, _ when: String) -> Bool {
            let ok = shows ? settings.waitForPresence(timeout: 10) && waitForPhonePress(settings) : settings.waitForAbsence(timeout: 10)
            if !ok { say("the top bar \(shows ? "stayed away" : "stayed in view") \(when)") }
            return ok
        }

        // Settings is in the bar, which these launches keep; the arrow keys walk Appearance as far as the three switches.
        tapOnPhone(settings)
        showThisPhoneSide()
        let appearanceRow = app.buttons["phone-settings-appearance"]
        XCTAssertTrue(appearanceRow.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(appearanceRow)
        let room = app.switches["phone-cards-room"].firstMatch
        let wide = app.switches["phone-full-width-cards"].firstMatch
        let top = app.switches["phone-top-bar-hidden"].firstMatch
        XCTAssertTrue(room.waitForPresence(timeout: 10), app.debugDescription)
        waitForSteadyTarget(phoneThemeTiles)
        for _ in 0..<3 { app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: []) }
        for (name, toggle) in [("More room for cards", room), ("Full-width cards", wide), ("Top bar hidden on Home", top)] {
            if toggle.value as? String != "1" { app.typeKey(" ", modifierFlags: []) }
            if waitForPhonePredicate(NSPredicate(format: "value == '1'"), object: toggle, timeout: 10) != .completed {
                say("\(name) did not turn on from the keyboard")
            }
            if name != "Top bar hidden on Home" { app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: []) }
        }
        guard problems.isEmpty else { return problems }
        closeComputerDetails()
        XCTAssertTrue(cardHeading(title).waitForPresence(timeout: 10), app.debugDescription)
        waitForShownBodyRevealed()
        // The card's frame is no element of its own while it draws no surface, so its scroller, which runs to the screen's
        // edges, stands for the card's width.
        let scroll = app.scrollViews["card-scroll"].firstMatch
        let controls = app.descendants(matching: .any).matching(identifier: "card-controls").firstMatch

        // At rest.
        guard barShows(false, "at rest on Home") else { return problems }
        if abs(scroll.frame.minX - screen.minX) > 1 || abs(scroll.frame.width - screen.width) > 1 {
            say("the card stands at \(scroll.frame), not across the screen's width \(screen)")
        }
        let heading = app.staticTexts["card-title"]
        if abs(heading.frame.minX - screen.minX - 8) > 2 { say(String(format: "the title starts %.1f pt in, not 8", heading.frame.minX - screen.minX)) }
        guard minus.waitForPresence(timeout: 10) else { say("the card's buttons are not on the screen"); return problems }
        let restMinus = minus.frame
        // One glass group 33 points tall, 8 points in from the right edge, its buttons 44 points square inside it.
        if !controls.waitForPresence(timeout: 10) { say("the buttons are not in one group") }
        else {
            if abs(controls.frame.height - 33) > 1 { say(String(format: "the group is %.1f pt tall, not 33", controls.frame.height)) }
            if abs(screen.maxX - controls.frame.maxX - 8) > 1 { say(String(format: "the group is %.1f pt from the right edge, not 8", screen.maxX - controls.frame.maxX)) }
            if abs(restMinus.midY - controls.frame.midY) > 1 { say("the minus's centre is not on the group's") }
        }
        if abs(restMinus.width - 44) > 1 || abs(restMinus.height - 44) > 1 { say("the minus's touch area is \(restMinus.size), not 44 points square") }
        if !next.exists || !next.isHittable { say("the count's pill is not at rest") }
        else if field.frame.minY - next.frame.maxY < -1 || field.frame.minY - next.frame.maxY > 24 {
            say(String(format: "the pill stands %.1f pt above the message box", field.frame.minY - next.frame.maxY))
        }
        // A card round the journey's own steps brought (a revision, a choice) floats for its 15-second clock, which runs
        // only while Home shows, so the turn is read once that clock has run out.
        let turnGone = NSPredicate { _, _ in self.floatingTurnFrame(in: self.app) == nil }
        if waitForPhonePredicate(turnGone, object: nil, timeout: 30) != .completed {
            say("the last turn holds room with nothing new said: \(String(describing: floatingTurnFrame(in: app)))\n\(app.debugDescription)")
        }
        picture("top-bar 7 roomier at rest")
        try await appearances("roomier-cards-hero", showing: minus)
        guard barShows(false, "after the appearances changed") else { return problems }

        // A pull shows the bar, and the buttons move down under it.
        dragPhoneCard(scroll, by: 80, in: app)
        guard barShows(true, "after a pull past the card's top") else { return problems }
        if minus.frame.minY - restMinus.minY < 30 { say("the buttons did not move down under the top bar") }
        picture("top-bar 7 top bar shown")

        // Reading down takes the bar, the pill and the message box away, and the buttons stay.
        dragPhoneCard(scroll, by: -160, in: app)
        guard barShows(false, "after reading down") else { return problems }
        if !receded.waitForPresence(timeout: 10) { say("the message box stayed in view after reading down") }
        if next.exists && next.isHittable { say("the count's pill stayed in view after reading down") }
        if !waitForPhonePress(minus) { say("the buttons left with the bars") }
        if abs(minus.frame.minY - restMinus.minY) > 2 { say("the buttons moved while the card read down") }
        picture("top-bar 7 reading down")

        // Reading 24 points back up brings the pill and shows the bar.
        dragPhoneCard(scroll, by: 60, in: app)
        guard barShows(true, "after reading back up") else { return problems }
        if !(next.waitForPresence(timeout: 10) && waitForPhonePress(next)) { say("the pill stayed away after reading back up") }

        // Another card hides the bar, and the buttons stay where they were.
        swipeRowLeft(from: scroll)
        if !cardHeading(shortTitle).waitForPresence(timeout: 10) { say("the swipe never showed the short neighbour") }
        guard barShows(false, "on another card") else { return problems }
        waitForShownBodyRevealed()
        if !waitForPhonePress(minus) { say("the buttons were not on the neighbour") }
        else if abs(minus.frame.minX - restMinus.minX) > 1 || abs(minus.frame.minY - restMinus.minY) > 1 {
            say("the buttons moved from \(restMinus) to \(minus.frame) as the card changed")
        }

        // A swipe up on the message box shows the bar and opens no keyboard.
        let start = field.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: -80)), withVelocity: .slow, thenHoldForDuration: 0.2)
        guard barShows(true, "after a swipe up on the message box") else { return problems }
        if app.keyboards.firstMatch.exists { say("the swipe on the message box opened the keyboard") }

        // Typing keeps it away, the pill with it.
        tapOnPhone(field)
        XCTAssertTrue(app.keyboards.firstMatch.waitForPresence(timeout: 10), app.debugDescription)
        guard barShows(false, "while typing") else { return problems }
        if next.exists && next.isHittable { say("the pill stood over the keyboard") }
        // A message sent is the newest round, and the last turn holds no room: it floats above the message box only while
        // the person types there, so it shows again once the field takes focus.
        field.typeText("Check the harbour lights first")
        tapOnPhone(app.buttons["send-message"])
        // The test home's reply floats the turn on its 15-second clock, and a press on it opens the Conversation, so it
        // must stand wholly above the box when the second tap lands. Read the frame once the reply is on screen.
        if !app.descendants(matching: .any).matching(identifier: "last-turn-reply").firstMatch.waitForPresence(timeout: 60) {
            say("the test home's reply never reached the last turn")
        }
        if let floating = floatingTurnFrame(in: app), floating.maxY > field.frame.minY + 1 {
            say("the last turn covers the message box before the tap: \(floating) over \(field.frame)\n\(app.debugDescription)")
            return problems
        }
        tapOnPhone(field)
        if !app.keyboards.firstMatch.waitForPresence(timeout: 5) {
            say("the second tap on the message box brought no keyboard; the tree with frames:\n\(app.debugDescription)")
            return problems
        }
        let anyRound = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'last-turn-' AND NOT identifier CONTAINS 'older'")).firstMatch
        _ = anyRound.waitForPresence(timeout: 10)
        if let floated = floatingTurnFrame(in: app) {
            if floated.maxY > field.frame.minY + 1 { say("the last turn floats at \(floated), not above the message box at \(field.frame)") }
        } else { say("the last turn never floated while typing") }
        picture("top-bar 7 last turn floating")
        // The keyboard is up, so Shift-Command-K has something to put away.
        try await pressPhoneKey("k", modifiers: [.command, .shift], in: app)
        if !app.keyboards.firstMatch.waitForAbsence(timeout: 10) { say("Shift-Command-K left the keyboard up") }

        // Keys: Shift-Command-T shows and hides the bar, Command-2 and Command-1 switch tabs, and Command-Comma shows it.
        try await pressPhoneKey("t", modifiers: [.command, .shift], in: app)
        guard barShows(true, "after Shift-Command-T") else { return problems }
        try await pressPhoneKey("t", modifiers: [.command, .shift], in: app)
        guard barShows(false, "after Shift-Command-T again") else { return problems }
        try await pressPhoneKey("2", modifiers: .command, in: app)
        if waitForPhonePredicate(NSPredicate(format: "selected == true"), object: app.buttons["tab-tasks"], timeout: 10) != .completed {
            say("Command-2 did not show Tasks with the bar away")
        }
        try await pressPhoneKey("1", modifiers: .command, in: app)
        guard barShows(false, "back on Home after Command-1") else { return problems }
        try await pressPhoneKey(",", modifiers: .command, in: app)
        guard barShows(true, "after Command-Comma") else { return problems }
        if !app.buttons["close-phone-settings"].waitForPresence(timeout: 10) { say("Command-Comma showed the bar but never opened Settings") }
        else { closeComputerDetails() }
        return problems
    }

    /// The shown card's layout after one step: what stays in place, where the minus sits and whether every choice can be
    /// pressed; the card is left scrolled back to its top.
    private func topBarProblems(_ step: String) -> [String] {
        let minus = app.buttons["put-aside-card"]
        let key = app.buttons["card-task-key"]
        let title = app.staticTexts["card-title"]
        let scroll = app.scrollViews["card-scroll"].firstMatch
        let body = app.webViews.matching(identifier: "card-body").firstMatch
        guard minus.waitForPresence(timeout: 10), scroll.exists, title.exists else {
            return ["\(step): no minus, scroller or title\n\(app.debugDescription)"]
        }
        settleCardScroll(scroll, body: body, up: false)
        let frame = shownCardFrame
        let pager = app.descendants(matching: .any).matching(identifier: "card-pager").firstMatch
        // FORK-734: the scroll to the body's end takes the top bar, the arrows and the message box away, and the card grows
        // into their room, so what can be pressed is read against the card as it stands at each end, and where the bar
        // stays against the card's own top.
        func bounds() -> (card: CGRect, foot: CGFloat) {
            let card = frame.exists ? frame.frame : scroll.frame
            return (card, min(card.maxY, pager.exists ? pager.frame.minY : app.frame.maxY))
        }
        let (card, visibleFoot) = bounds()
        let stays = scroll.frame.minY - card.minY
        let atRest = minus.frame
        // The bar's line: the kind of card leads it on every card; a card drawn before the bar named it has its task's key.
        let kind = app.staticTexts["card-kind"]
        let line = kind.exists ? kind.frame.midY : key.exists ? key.frame.midY : title.frame.midY
        var problems: [String] = []
        let say = { (words: String) in problems.append("\(step): \(words)") }
        if abs(stays - 44) > 1 { say(String(format: "%.1f pt stays in place above the scroller, not 44", stays)) }
        if abs(atRest.midY - line) > 1 { say(String(format: "the minus's centre is %.1f pt from its line's centre", atRest.midY - line)) }
        func pressable(_ button: XCUIElement, in card: CGRect, to foot: CGFloat) -> Bool {
            button.exists && button.isHittable && button.frame.minY >= card.minY - 0.5 && button.frame.maxY <= foot + 0.5
        }
        let choices = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'card-action-'")).allElementsBoundByIndex
        if choices.isEmpty { say("no choice is drawn") }
        let atRestChoices = Set(choices.filter { pressable($0, in: card, to: visibleFoot) }.map(\.identifier))
        picture("top-bar \(step) at rest")
        settleCardScroll(scroll, body: body, up: true)
        picture("top-bar \(step) at the end")
        let (cardAtEnd, footAtEnd) = bounds()
        let moved = (minus.frame.minY - cardAtEnd.minY) - (atRest.minY - card.minY)
        if abs(moved) > 1 { say(String(format: "the minus moved %.1f pt in its card as the body scrolled to its end", moved)) }
        let bodyTall = body.exists && body.frame.height > scroll.frame.height
        if bodyTall && title.frame.maxY > scroll.frame.minY + 1 { say("the title stayed in view with the body scrolled to its end") }
        for choice in app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'card-action-'")).allElementsBoundByIndex
            where !atRestChoices.contains(choice.identifier) && !pressable(choice, in: cardAtEnd, to: footAtEnd) {
            say("\(choice.identifier) cannot be pressed at rest or at the body's end, at \(choice.frame) in a card to \(footAtEnd)")
        }
        let summary = String(format: "TOP BAR %@: card %@ scroll %@ minus %@ line %.1f -> ", step, "\(card)", "\(scroll.frame)", "\(atRest)", line)
        print(summary + (problems.isEmpty ? "ok" : problems.joined(separator: "; ")))
        settleCardScroll(scroll, body: body, up: false)
        return problems
    }

    /// Swipes the card's scroller to one end, until the body holds still between swipes.
    private func settleCardScroll(_ scroll: XCUIElement, body: XCUIElement, up: Bool) {
        for _ in 0..<12 {
            let before = body.exists ? body.frame.minY : scroll.frame.minY
            up ? scroll.swipeUp() : scroll.swipeDown()
            waitForSteadyTarget(scroll)
            if abs((body.exists ? body.frame.minY : scroll.frame.minY) - before) < 1 { return }
        }
    }
}

extension PhoneJourney {
    /// The floating last turn has no element of its own: its rounds carry last-turn-you, -reply, -card and -sending. This
    /// is the frame that holds the newest round's elements, or nil while none is on screen.
    func floatingTurnFrame(in app: XCUIApplication) -> CGRect? {
        let ids = ["last-turn-you", "last-turn-reply", "last-turn-card", "last-turn-sending"]
        let frames = ids.map { app.descendants(matching: .any).matching(identifier: $0).firstMatch }.filter(\.exists).map(\.frame)
        return frames.dropFirst().reduce(frames.first) { $0?.union($1) }
    }
}
