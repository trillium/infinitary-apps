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
    /// FORK-734 adds the receding bars, the last step: `recedingBarsProblems`.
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
