import XCTest

/// The hats part (scripts/phone-test-plan.ts): its test and the steps only it takes.
extension PhoneJourney {
    /// The ask "I want the hats in the iPhone app too", and its direction: the device draws the hats and allocates them
    /// again by what is in frame (docs/hats.md, "On the iPhone").
    /// Data: this part's computer keeps Cursorless on as every home starts it, with a card whose one-word choice follow
    /// presses, two screens of tasks (tests/helpers/phoneHats.ts) and the real Secrets controller's ask to keep a secret.
    /// Completion: hats sit over the words in frame as the app opens, and none over the top bar's or the pager's icons,
    /// there or in the dark appearance; a scroll keeps the hats of words still in frame and gives hats to the words it
    /// brings in, and a tab switch leaves hats over the shown tab's words alone; Settings → Keyboard's switch turns
    /// them off and on, on the computer too; the hats split identifiers by the computer's Word separators row, which the
    /// Keyboard page shows and saves; hat mode's keys take, chuck and change a word in the message box, bring
    /// and copy a card's word into it, take a word of a card's page and follow its button, refuse chuck and follow
    /// where they cannot act, and follow presses the card's choice; Escape leaves hat mode; no hat sits over a secret
    /// box; Show or hide hats hides them and hat mode then says so; Settings over Home leaves no hat over the message
    /// box's words under it; a computer without the row draws none.
    /// Platform: either device's simulator; the probe and its switch exist only in a simulator build of the gate.
    /// Resources: this part's own simulator and test home; no account, sign-in or signing material.
    func testHatsOverWhatIsInFrame() async throws {
        app.launchEnvironment["INFINITARY_TEST_HATS_PROBE"] = "1"
        try await launchJoined()
        XCTAssertTrue(hatsProbe.waitForPresence(timeout: 10), app.debugDescription)

        // Hats on start: the row is on and Show hats at start too, so the words in frame wear hats at once. The card's page
        // draws its body after the first reading and moves the card's choice down, so the picture waits for the hats
        // placed over the body's words (tests/helpers/phoneHome.ts), which sit over the choice where it now is.
        let opened = try waitForHats("hats over the opened app and its card's body") { reading in
            reading.on && reading.showing && reading.hats.contains { $0.word == "disposable" }
        }
        let height = app.windows.firstMatch.frame.height
        XCTAssertTrue(opened.hats.allSatisfy { (0...Int(height)).contains($0.y) }, "Every hat sits over a word in frame")
        noIconWearsAHat(opened, "the opened app")
        picture("hats-home")

        try await hatsFollowFrame(height: height)
        try await hatsSwitchInSettings()
        try await hatsSplitAsTheComputerSays()
        try await hatsEditTheMessageBox()
        try await hatsOnTheCard()
        try await hatsSecretBox()
        try await hatsHideAndOlderComputer()
    }

    /// The captain's direction: hats placed again by what is in frame. A word still in frame keeps its hat unless a
    /// word Cursorless ranks ahead of it, nearer the middle of the frame, took that hat, as on the computer; a word the
    /// scroll brings in gets one, and a word gone out of frame keeps none.
    private func hatsFollowFrame(height: CGFloat) async throws {
        let seeded = try await home("hats-tasks")
        let titles = try XCTUnwrap(seeded["titles"] as? [String])
        let words = Set(titles.compactMap { $0.split(separator: " ").last.map(String.init) })
        tab("Tasks")
        let column = phoneTasksColumn(app)
        XCTAssertTrue(column.waitForPresence(timeout: 10), app.debugDescription)
        let before = try waitForHats("hats over the tasks in frame") { reading in reading.hats.contains { words.contains($0.word) } }
        let first = Dictionary(before.hats.filter { words.contains($0.word) }.map { ($0.word, $0) }, uniquingKeysWith: { a, _ in a })
        picture("hats-tasks")
        column.swipeUp()
        let after = try waitForHats("hats placed again after the scroll") { reading in
            reading.hats.contains { words.contains($0.word) && first[$0.word] == nil }
        }
        let second = Dictionary(after.hats.filter { words.contains($0.word) }.map { ($0.word, $0) }, uniquingKeysWith: { a, _ in a })
        XCTAssertTrue(after.hats.allSatisfy { (0...Int(height)).contains($0.y) }, "Every hat sits over a word in frame: \(hatsProbe.label)")
        let wearers = Dictionary(after.hats.map { ("\($0.style) \($0.grapheme)", $0.word) }, uniquingKeysWith: { a, _ in a })
        for (word, hat) in second {
            guard let earlier = first[word] else { continue }
            let was = "\(earlier.style) \(earlier.grapheme)"
            guard "\(hat.style) \(hat.grapheme)" != was else { continue }
            XCTAssertNotNil(wearers[was].flatMap { $0 == word ? nil : $0 },
                            "\(word) gave up its hat \(was) only to another word: before \(first), after \(hatsProbe.label)")
        }
        XCTAssertFalse(Set(first.keys).isSubset(of: Set(second.keys)), "A word the scroll took out of frame keeps no hat")
        picture("hats-tasks-scrolled")
        // The same frame in the dark appearance, once the hats are placed again over it, then back to light.
        _ = try await home("display-dark", budget: displayBudget)
        app.activate()
        let dark = try waitForHats("hats placed again in the dark") { $0.placings > after.placings && !$0.hats.isEmpty }
        noIconWearsAHat(dark, "the dark appearance")
        picture("hats-tasks-scrolled-dark")
        _ = try await home("display-light", budget: displayBudget)
        app.activate()
        _ = try waitForHats("hats placed again in the light") { $0.placings > dark.placings && !$0.hats.isEmpty }
        tab("Home")
    }

    /// Settings → Keyboard's Cursorless switch is the computer's own row: off takes every hat away, on brings them back.
    private func hatsSwitchInSettings() async throws {
        tapOnPhone(app.buttons["phone-settings"], repeatDiscarded: false)
        let row = app.buttons["phone-settings-keyboard"]
        XCTAssertTrue(row.waitForPresence(timeout: 20), app.debugDescription)
        picture("hats-settings-list")
        tapOnPhone(row, repeatDiscarded: false)
        let toggle = app.switches["hats-enabled"]
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(toggle.value as? String, "1")
        picture("hats-keyboard-settings")
        tapOnPhone(toggle, repeatDiscarded: false)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == '0'"), object: toggle, timeout: 10), .completed)
        let off = try await home("hats-state", method: "GET")
        XCTAssertEqual((off["row"] as? [String: Any])?["enabled"] as? Bool, false, "The computer's row turned off: \(off)")
        _ = try waitForHats("no hats with Cursorless off") { !$0.on && $0.hats.isEmpty }
        tapOnPhone(toggle, repeatDiscarded: false)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == '1'"), object: toggle, timeout: 10), .completed)
        let on = try await home("hats-state", method: "GET")
        XCTAssertEqual((on["row"] as? [String: Any])?["enabled"] as? Bool, true, "The computer's row turned on: \(on)")
        closeComputerDetails(repeatDiscarded: false)
        _ = try waitForHats("hats back with Cursorless on") { $0.on && $0.showing && !$0.hats.isEmpty }
    }

    /// The ask that the phone's hats split identifiers with the computer's saved word separators, as its window does, and
    /// its Keyboard page shows that row (docs/hats.md, "On the iPhone"). Words in the message box split at VS Code's `_`
    /// from the start, join at `-` as soon as the computer saves it, and split at `_` again on a computer that keeps the
    /// Cursorless row and not this one. The page's field, reached by arrows and Return, saves what is typed in it.
    private func hatsSplitAsTheComputerSays() async throws {
        let input = app.textFields["message-box"]
        XCTAssertTrue(input.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(input)
        input.typeText("read the tide-table and dock_log")
        try waitForWords(["tide", "table", "dock_log"], none: ["tide-table"], "VS Code's default")
        _ = try await home("hats-separators-hyphen")
        try waitForWords(["tide-table", "dock_log"], none: ["tide", "table"], "the computer saved -")
        picture("hats-separators-joined")
        _ = try await home("hats-before-separators-home")
        try waitForWords(["tide", "table", "dock_log"], none: ["tide-table"], "a computer that keeps no separators")

        // Done takes the Settings button's place, and its key, while the on-screen keyboard is up; iPadOS then takes ⌘,
        // for its own Settings.
        try await dismissKeyboardForProbe()
        try await pressPhoneKey(",", modifiers: .command, in: app)
        let row = app.buttons["phone-settings-keyboard"]
        XCTAssertTrue(row.waitForPresence(timeout: 20), app.debugDescription)
        tapOnPhone(row, repeatDiscarded: false)
        let field = app.textFields["hats-separators"], update = app.descendants(matching: .any)["hats-separators-update"]
        XCTAssertTrue(update.waitForPresence(timeout: 10), app.debugDescription)
        for _ in 0..<6 where update.frame.maxY > app.frame.maxY - 40 { app.swipeUp(velocity: .slow) }
        XCTAssertFalse(field.isEnabled, "Nothing is saved to a computer that keeps no separators")
        XCTAssertTrue(app.switches["hats-enabled"].isEnabled, "The Cursorless row is still the computer's")
        try waitForAHatOverTheSeparatorsRow()
        picture("hats-separators-update-there")
        _ = try await home("hats-current-home")
        XCTAssertTrue(update.waitForAbsence(timeout: 20), app.debugDescription)
        waitForSeparators(field, "_ -")
        try waitForAHatOverTheSeparatorsRow()
        picture("hats-separators-row")

        // Word separators is the page's last stop, after the two switches, each color and shape, and the size and height.
        let checks = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'hats-color-' OR identifier BEGINSWITH 'hats-shape-'"))
        for _ in 0..<(checks.count + 5) { app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: []) }
        app.typeKey("\n", modifierFlags: [])
        waitForSeparatorsFocus(field, true)
        // A straight quote is saved as typed: iOS would curl it in a field that lets it.
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 3) + "_'\n")
        waitForSeparators(field, "_ '")
        let saved = try await home("hats-state", method: "GET")
        XCTAssertEqual((saved["separators"] as? [String: Any])?["wordSeparators"] as? [String], ["_", "'"], "The computer's row: \(saved)")
        // The page has its keys again: Return opens the field once more, and Escape leaves it as the computer saved it.
        waitForSeparatorsFocus(field, false)
        app.typeKey("\n", modifierFlags: [])
        waitForSeparatorsFocus(field, true)
        field.typeText("+")
        try await pressKeyThroughHome("escape")
        waitForSeparatorsFocus(field, false)
        waitForSeparators(field, "_ '")
        // A link that drops as someone types leaves the characters in the field, and they are saved once it is back.
        app.typeKey("\n", modifierFlags: [])
        waitForSeparatorsFocus(field, true)
        field.typeText("=")
        _ = try await home("offline")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "isEnabled == false"), object: field, timeout: 20), .completed, app.debugDescription)
        waitForSeparators(field, "_ '=")
        _ = try await home("online")
        waitForSeparators(field, "_ ' =", timeout: 20)
        let late = try await home("hats-state", method: "GET")
        XCTAssertEqual((late["separators"] as? [String: Any])?["wordSeparators"] as? [String], ["_", "'", "="], "The computer's row: \(late)")
        closeComputerDetails(repeatDiscarded: false)
        // An iPhone's box shows its whole text only while it is being typed in.
        tapOnPhone(input)
        try waitForWords(["tide", "table", "dock_log"], none: ["tide-table"], "the phone saved separators without -")
        app.typeKey("a", modifierFlags: .command)
        input.typeText(XCUIKeyboardKey.delete.rawValue)
    }

    private func waitForWords(_ words: Set<String>, none: Set<String>, _ what: String) throws {
        _ = try waitForHats("hats split by \(what)") { reading in
            let worn = Set(reading.hats.map(\.word))
            return words.isSubset(of: worn) && worn.isDisjoint(with: none)
        }
    }

    /// The hats follow the page as it scrolls and as a row above grows or shrinks: one sits over the row's own title.
    private func waitForAHatOverTheSeparatorsRow() throws {
        let title = app.staticTexts["Word separators"].firstMatch
        _ = try waitForHats("a hat over the Word separators row") { reading in
            let named = reading.hats.filter { $0.word == "separators" }
            guard !named.isEmpty else { return false }
            let box = title.frame.insetBy(dx: -4, dy: -8)
            return named.contains { box.contains(CGPoint(x: $0.x, y: $0.y)) }
        }
    }

    private func waitForSeparators(_ field: XCUIElement, _ text: String, timeout: TimeInterval = 10) {
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == %@", text), object: field, timeout: timeout), .completed,
                       "Word separators read \(text): \(field.value ?? "")")
    }

    private func waitForSeparatorsFocus(_ field: XCUIElement, _ focused: Bool) {
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "hasKeyboardFocus == %@", NSNumber(value: focused)), object: field, timeout: 10),
                       .completed, app.debugDescription)
    }

    /// Hat mode in the message box: take selects the word, so typing replaces it; chuck takes the word and its space;
    /// change clears the word and leaves the caret there; Escape leaves hat mode and types nothing.
    private func hatsEditTheMessageBox() async throws {
        let input = app.textFields["message-box"]
        XCTAssertTrue(input.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(input)
        input.typeText("pull the harbour rope")
        try await hatAction("x", on: "harbour", among: ["rope"], picture: "hats-mode-chuck")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == 'pull the rope'"), object: input, timeout: 10), .completed,
                       "Chuck took the word and its space: \(input.value ?? "")")
        try await hatAction("g", on: "rope", without: ["harbour"])
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == 'pull the '"), object: input, timeout: 10), .completed,
                       "Change cleared the word: \(input.value ?? "")")
        input.typeText("line")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == 'pull the line'"), object: input, timeout: 10), .completed,
                       "Change left the caret where the word was: \(input.value ?? "")")
        try await hatAction(nil, on: "pull", among: ["line"])
        input.typeText("tie")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == 'tie the line'"), object: input, timeout: 10), .completed,
                       "Take selected the word: \(input.value ?? "")")
        // Typing brings the on-screen keyboard up, and a frame that moves wears no hats until a reading of it places them.
        _ = try waitForHats("hats over the edited message box") { Set($0.hats.map(\.word)).isSuperset(of: ["tie", "line"]) }
        picture("hats-message-box")
        // Nothing here names a hat, hides the hats or turns Cursorless off, so only Escape can end hat mode, with the caret
        // in the message box. Escape goes through the test home, since XCTest's typist sends no event for it.
        try await pressPhoneKey("h", modifiers: [.control, .command], in: app)
        _ = try waitForHats("hat mode") { $0.mode == "take" }
        try await pressKeyThroughHome("escape")
        _ = try waitForHats("hat mode left on Escape") { $0.mode == nil }
        XCTAssertEqual(input.value as? String, "tie the line", "Escape typed nothing into the message box")
    }

    /// A card's words: they wear hats on Home and none on Tasks, chuck refuses on words no message box holds, bring writes one into the message box at its caret,
    /// copy puts one on the clipboard, take selects one of the card's own page for the keyboard's copy, follow presses the
    /// body's own button, refuses where no button is under the hat and presses the button under a hat as a tap would, so
    /// the card's choice reaches the computer.
    private func hatsOnTheCard() async throws {
        let card = try await home("hats-card")
        let choice = try XCTUnwrap(card["choice"] as? String)
        let draft = try XCTUnwrap(card["draft"] as? String)
        XCTAssertTrue(cardHeading("The harbour chart").waitForPresence(timeout: 20), app.debugDescription)
        // Only the shown tab's words wear hats: on Tasks no hat stays over the card's words, which wear hats on Home.
        let words: Set<String> = ["harbour", "buoy", "twenty", "metres"]
        _ = try waitForHats("hats over the card's words") { !Set($0.hats.map(\.word)).isDisjoint(with: words) }
        // A card not yet drawn at rest is still new, and its notice, which names its title, would follow to Tasks and stay.
        try await waitForSighted("The harbour chart")
        try await pressPhoneKey("2", modifiers: .command, in: app)
        _ = try waitForHats("hats over the Tasks tab's words alone") { reading in
            let worn = Set(reading.hats.map(\.word))
            return worn.contains("Check") && worn.isDisjoint(with: words)
        }
        try await pressPhoneKey("1", modifiers: .command, in: app)
        XCTAssertTrue(cardHeading("The harbour chart").waitForPresence(timeout: 20), app.debugDescription)
        let input = app.textFields["message-box"]
        try await hatAction("x", on: "chart")
        let refused = try waitForHats("chuck refused on a card's title") { $0.notice != nil }
        print("Chuck on a card's title: \(refused.notice ?? "")")
        XCTAssertEqual(input.value as? String, "tie the line", "Chuck changed nothing outside the message box")
        tapOnPhone(input)
        app.typeKey(.rightArrow, modifierFlags: .command)
        input.typeText(" ")
        try await hatAction("b", on: "buoy")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == 'tie the line buoy'"), object: input, timeout: 10), .completed,
                       "Bring wrote the card's word at the caret: \(input.value ?? "")")
        try await hatAction("c", on: "north")
        input.typeText(" ")
        app.typeKey("v", modifierFlags: .command)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == 'tie the line buoy north'"), object: input, timeout: 10), .completed,
                       "Copy put the card's word on the clipboard: \(input.value ?? "")")
        // Take selects the word in the card's own page, which then holds focus, so the attached keyboard's copy copies it.
        try await hatAction(nil, on: "metres")
        _ = try waitForHats("the card's page took the word") { $0.inCard == 0 }
        app.typeKey("c", modifierFlags: .command)
        tapOnPhone(input)
        app.typeKey(.rightArrow, modifierFlags: .command)
        input.typeText(" ")
        app.typeKey("v", modifierFlags: .command)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == 'tie the line buoy north metres'"), object: input, timeout: 10),
                       .completed, "Take selected the card's word for the copy: \(input.value ?? "")")
        // The body's own button puts its draft at the start of the message box, pressed through the card's page.
        try await hatAction("o", on: "Recheck")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == %@", "\(draft) tie the line buoy north metres"), object: input,
                                             timeout: 10), .completed, "Follow pressed the card body's button: \(input.value ?? "")")
        try await hatAction("o", on: "twenty")
        let nothing = try waitForHats("follow refused with no button under the hat") { $0.notice != nil }
        print("Follow with no button: \(nothing.notice ?? "")")
        // The keyboard each simulated key attaches goes again after it, so while the message box holds focus the on-screen
        // keyboard comes up between two keys, shortens the card until its choices leave the frame, and the choice comes
        // back under a new hat. With the box let go, the choice stays in frame from the hat read here to its last key.
        if (input.value(forKey: "hasKeyboardFocus") as? Bool) == true { try await dismissKeyboardForProbe() }
        try await hatAction("o", on: choice)
        // The answered card leaves Home once the computer took the choice.
        XCTAssertTrue(cardHeading("The harbour chart").waitForAbsence(timeout: 20), app.debugDescription)
        let state = try await home("hats-chosen", method: "GET")
        XCTAssertEqual(state["chosen"] as? String, "chart", "Follow pressed the card's choice: \(state)")
    }

    /// A secret box: with a word typed into the masked field of the computer's ask to keep a secret, the hats placed over
    /// the card name none of it and none sits over the box (docs/hats.md, "On the iPhone"). The simulator draws only dots
    /// there, which a reading takes no line from, so this step passes even when the box's own text is not kept from its
    /// lines (`PhoneHatsBoxes.holdsSecret`): it shows what a person sees, not that guard.
    private func hatsSecretBox() async throws {
        _ = try await home("secrets-ready")
        let asked = try await home("secrets-ask-keep")
        let title = try XCTUnwrap(asked["title"] as? String)
        showCard(title)
        waitForShownBodyRevealed()
        let field = app.secureTextFields["secret-ask-s1"]
        XCTAssertTrue(field.waitForPresence(timeout: 10), app.debugDescription)
        revealPhoneCardReading(field, in: app.scrollViews["card-scroll"], app: app)
        tapOnPhone(field)
        field.typeText("harbourmaster")
        // The on-screen keyboard came up under the card and shortened it, so the field is brought wholly into frame again,
        // where a reading sees its masked characters.
        revealPhoneCardReading(field, in: app.scrollViews["card-scroll"], app: app)
        // Each reading of the frame from here on takes the box's text as it is now.
        let typed = try XCTUnwrap(hatsReading()).placings
        let reading = try waitForHats("hats placed with the secret typed") { $0.placings > typed && !$0.hats.isEmpty }
        let box = field.frame
        XCTAssertFalse(reading.hats.contains { $0.word.contains("harbourmaster") }, "A hat named the secret: \(hatsProbe.label)")
        XCTAssertFalse(reading.hats.contains { box.contains(CGPoint(x: $0.x, y: $0.y)) },
                       "A hat sits over the secret box \(box): \(hatsProbe.label)")
        picture("hats-secret-box")
        let decline = app.buttons["card-action-\(try XCTUnwrap(asked["dontSave"] as? String))"]
        revealPhoneCardReading(decline, in: app.scrollViews["card-scroll"], app: app)
        tapOnPhone(decline)
        XCTAssertTrue(cardHeading(title).waitForAbsence(timeout: 20), app.debugDescription)
    }

    /// Show or hide hats hides them while Cursorless stays on, and hat mode then says they are hidden; a sheet over Home
    /// leaves no hat over the words under it; a computer that keeps no Cursorless row draws none.
    private func hatsHideAndOlderComputer() async throws {
        try await pressPhoneKey("h", modifiers: [.control, .option], in: app)
        _ = try waitForHats("hats hidden") { $0.on && !$0.showing && $0.hats.isEmpty }
        try await pressPhoneKey("h", modifiers: [.control, .command], in: app)
        let hidden = try waitForHats("hat mode refused while hidden") { $0.notice != nil && $0.mode == nil }
        print("Hat mode while hidden: \(hidden.notice ?? "")")
        try await pressPhoneKey("h", modifiers: [.control, .option], in: app)
        _ = try waitForHats("hats shown again") { $0.showing && !$0.hats.isEmpty }
        // A word in the message box wears a hat while Home is in frame.
        let input = app.textFields["message-box"]
        tapOnPhone(input)
        // The box's text runs over several lines by now, where ⌘→ ends only the caret's own line: ⌘↓ ends the text.
        app.typeKey(.downArrow, modifierFlags: .command)
        input.typeText(" dinghy")
        _ = try waitForHats("a hat over the message box's word") { $0.hats.contains { $0.word == "dinghy" } }
        // Settings opens from its key: Home's crew move behind its button, which a tap waits to hold still, and a key
        // from the attached keyboard has put the on-screen one away, so the bar holds Settings and not Done.
        try await pressPhoneKey(",", modifiers: .command, in: app)
        let keyboard = app.buttons["phone-settings-keyboard"]
        XCTAssertTrue(keyboard.waitForPresence(timeout: 20), app.debugDescription)
        // Settings is a sheet, which leaves Home under it in the window: the message box's word there is out of frame, so
        // the hats placed over Settings name none of it.
        let sheet = try waitForHats("hats over Settings") { $0.hats.contains { $0.word == "Keyboard" } }
        XCTAssertFalse(sheet.hats.contains { $0.word == "dinghy" }, "A hat named a word under the sheet: \(hatsProbe.label)")
        tapOnPhone(keyboard, repeatDiscarded: false)
        XCTAssertTrue(app.switches["hats-enabled"].waitForPresence(timeout: 10), app.debugDescription)
        // A computer without the row: the open Keyboard page says to update Infinitary there, and offers no switch
        // that would change nothing.
        _ = try await home("hats-older-home")
        XCTAssertTrue(app.descendants(matching: .any)["hats-update-there"].waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertTrue(app.switches["hats-enabled"].waitForAbsence(timeout: 10), app.debugDescription)
        _ = try waitForHats("no hats from a computer without the row") { !$0.on && $0.hats.isEmpty }
        picture("hats-keyboard-older-computer")
        closeComputerDetails(repeatDiscarded: false)
        _ = try await home("hats-current-home")
        _ = try waitForHats("hats back from a computer with the row") { $0.on && !$0.hats.isEmpty }
    }

    /// Starts hat mode, chooses the action by its ⌃ letter (none for take) and types the keys of `word`'s hat; `name`
    /// keeps a picture of hat mode's status line before the keys. A line's hats follow its text, so after an edit the
    /// keys are read from hats placed over the text as it is now: wearing every word in `among`, and none in `without`.
    private func hatAction(_ action: String?, on word: String, among: Set<String> = [], without: Set<String> = [],
                           picture name: String? = nil) async throws {
        let shown = try waitForHats("a hat over \(word) in the text as it is now") { reading in
            let worn = Set(reading.hats.map(\.word))
            return worn.contains(word) && among.isSubset(of: worn) && worn.isDisjoint(with: without)
        }
        let hat = try XCTUnwrap(shown.hats.first { $0.word == word })
        try await pressPhoneKey("h", modifiers: [.control, .command], in: app)
        _ = try waitForHats("hat mode") { $0.mode == "take" }
        if let action {
            try await pressPhoneKey(action, modifiers: .control, in: app)
            _ = try waitForHats("hat mode's action") { $0.mode != nil && $0.mode != "take" }
        }
        if let name { picture(name) }
        // ⇧ with each colour's or shape's letter, then the character, as the hat's keys name them; hat mode shows each
        // key it read until the last names the hat.
        var typed = ""
        for key in hat.keys.map(String.init) {
            let shifted = key != key.lowercased()
            app.typeKey(key.lowercased(), modifierFlags: shifted ? .shift : [])
            typed += key
            let read = typed, last = read == hat.keys
            _ = try waitForHats(last ? "hat mode over" : "hat mode read \(read)") { last ? $0.mode == nil : $0.typed == read }
        }
    }

    /// Reading takes some icons for characters, the Tasks tab's list for "0-", the pager's chevrons for "<" and ">" and
    /// the gear for "503" or, in the dark appearance, for a word that wore a hat, so the reading finds the top bar's icons
    /// and no icon in frame wears a hat.
    private func noIconWearsAHat(_ reading: HatsReading, _ what: String) {
        let icons = ["phone-settings", "phone-tabs", "previous-card", "next-card"]
            .map { app.descendants(matching: .any).matching(identifier: $0).firstMatch }.filter(\.exists).map(\.frame)
        XCTAssertFalse(icons.isEmpty, app.debugDescription)
        let hatted = reading.hats.filter { hat in icons.contains { $0.contains(CGPoint(x: hat.x, y: hat.y)) } }
        XCTAssertEqual(hatted.map(\.word), [], "\(what): no icon wears a hat: \(hatsProbe.label)")
        for name in ["phone-settings", "phone-tabs"] {
            let frame = app.descendants(matching: .any).matching(identifier: name).firstMatch.frame
            XCTAssertTrue(reading.icons.contains { frame.contains(CGPoint(x: $0.x, y: $0.y)) },
                          "\(what): the reading finds \(name)'s icon at \(frame): \(hatsProbe.label)")
        }
    }

    private struct HatsReading: Decodable {
        struct Hat: Decodable { let word: String; let grapheme: String; let style: String; let keys: String; let x: Int; let y: Int }
        struct Icon: Decodable { let x: Int; let y: Int }
        let on: Bool
        let showing: Bool
        let mode: String?
        let typed: String?
        let line: String?
        let notice: String?
        let lit: Bool
        let placings: Int
        let inCard: Int
        let hats: [Hat]
        let icons: [Icon]
    }

    private var hatsProbe: XCUIElement { app.descendants(matching: .any).matching(identifier: "phone-hats-probe").firstMatch }

    private func hatsReading() -> HatsReading? {
        try? JSONDecoder().decode(HatsReading.self, from: Data(hatsProbe.label.utf8))
    }

    /// The probe's reading that held: the hats can go a moment later, as when the on-screen keyboard moves the frame, so
    /// a second look at the probe may no longer show what the wait saw.
    private func waitForHats(_ what: String, timeout: TimeInterval = 30, _ holds: @escaping (HatsReading) -> Bool) throws -> HatsReading {
        var held: HatsReading?
        let predicate = NSPredicate { [self] _, _ in
            guard let reading = hatsReading(), holds(reading) else { return false }
            held = reading
            return true
        }
        XCTAssertEqual(waitForPhonePredicate(predicate, object: nil, timeout: timeout), .completed, "\(what): \(hatsProbe.label)")
        return try XCTUnwrap(held, "\(what): \(hatsProbe.label)")
    }
}
