import XCTest

/// The captain's ask (FORK-1494, FORK-1505): a message box on the phone sends itself when it is left ending in one of
/// their line enders, or in a line break that came with its words (docs/composer.md, "Line enders", "On the phone").
/// The compose part runs the message box's, the computer's setting's, the line break's and the card reply's step, and
/// the tasks part the steer's. The compose part's four run after its steps that read the last message the journey sent,
/// since each sends a message of its own, and before its interrupt step, which leaves a draft in the message box the
/// first of them types into.
extension PhoneJourney {
    /// Leaves the stage clear after a message a line ender sent. The mock first mate leaves the message unanswered, so
    /// its notice card comes up a moment later, where it would rebuild an open menu and lose the tap on it, or take the
    /// place of a card whose reply is being typed. This waits for the computer to hold that card, clears the cards and
    /// waits for the phone to show none.
    private func clearLineEnderNotice(_ words: String) async throws {
        let body = try JSONSerialization.data(withJSONObject: ["text": words, "takenBack": false, "answered": true])
        _ = try await home("talk-ask", body: String(decoding: body, as: UTF8.self))
        _ = try await home("empty-cards")
        XCTAssertTrue(app.staticTexts["card-title"].waitForAbsence(timeout: 10), "The cleared cards leave the stage: \(app.debugDescription)")
    }

    /// FORK-1494, line enders on the phone: the test home's computer lists the change with its default words on. Typing on
    /// within the second keeps the box as typed and sends nothing; a message left ending in `bravely` then loses the word
    /// after a second and arrives without it, as the Send button would send it. Data: this part's test home with the
    /// default words. Resources: this part's own simulator.
    func verifyLineEnder() async throws {
        let input = app.textFields["message-box"]
        let kept = "hold this one bravely and more"
        focusForPhoneTyping(input, in: app)
        let beforeWait = try await home("talk-state", method: "GET")
        input.typeText("hold this one bravely and more")
        XCTAssertTrue(phoneStaysUnsatisfied(NSPredicate { _, _ in (input.value as? String) != kept }, object: nil, for: 2.5),
                      "An edit within the second ends the wait: the box keeps its words \(app.debugDescription)")
        let before = try await home("talk-state", method: "GET")
        XCTAssertEqual((before["writes"] as? [Any])?.count, (beforeWait["writes"] as? [Any])?.count,
                       "Nothing was sent while the wait was cancelled")
        input.typeText(" bravely")
        picture("line-ender-waiting")
        let sent = try await readPhoneUntil(10, interval: 0.5, read: { () async throws -> String? in
            let state = try await home("talk-state", method: "GET")
            return (state["lastTurn"] as? [String: Any])?["you"] as? String
        }) { $0 == kept }
        XCTAssertEqual(sent, kept, "A message ending in bravely sends what stands before it")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in (input.value as? String) != kept + " bravely" }, object: nil, timeout: 10), .completed,
                       "The box is emptied by the send, the word never put back: \(app.debugDescription)")
        picture("line-ender-sent")
        try await clearLineEnderNotice(kept)
    }

    /// FORK-1494's part for the phones, "same word list and switch, read from the paired computer's setting" and "a
    /// computer too old to know the setting leaves the phone as it is": the message box follows the computer's Line
    /// enders row as it changes. With the computer's words changed to `over` and `out`, a message left ending in
    /// `bravely` stays in the box; of a computer from before the setting, `over` sends nothing; with the computer's
    /// switch off, `out` sends nothing; and with the default words back, `bravely` sends all that stands before it.
    /// Each word that sends nothing is one the row the phone held a moment before would have sent on, so the step
    /// first holds the row each control answers: a computer that saved another row would let those words pass unseen.
    /// Data: this part's test home, whose controls save the row through the computer's own channel and answer once the
    /// phone has asked that computer again (tests/helpers/fork_phoneLineEnders.ts). Stand-in: this build's computer with
    /// `line-enders-settings` left out of its welcome stands for a computer from before the setting. Resources: this
    /// part's own simulator. It leaves the computer's row as it found it.
    func verifyLineEnderSetting() async throws {
        let input = app.textFields["message-box"], send = app.buttons["send-message"]
        func writes() async throws -> Int {
            let state = try await home("talk-state", method: "GET")
            return try XCTUnwrap(state["writes"] as? [Any]).count
        }
        /// Asks the test home's `control` and holds that the computer's row then reads `on` with `words`.
        func saves(_ control: String, on: Bool, words: [String]) async throws {
            let answer = try await home(control)
            let row = try XCTUnwrap(answer["row"] as? [String: Any], "\(control) answers the computer's row: \(answer)")
            XCTAssertEqual(row["enabled"] as? Bool, on, "\(control) leaves the computer's switch \(on ? "on" : "off"): \(row)")
            XCTAssertEqual(row["words"] as? [String], words, "\(control) leaves the computer's words as \(words): \(row)")
        }
        /// Types `word` after the box's words and holds that the box keeps it and the computer takes no message.
        func staysUnsent(_ word: String, after words: String, _ why: String) async throws {
            let before = try await writes()
            input.typeText(word)
            XCTAssertTrue(phoneStaysUnsatisfied(NSPredicate { _, _ in (input.value as? String) != words + word }, object: nil, for: 2.5),
                          "\(why): the box keeps its words \(app.debugDescription)")
            let after = try await writes()
            XCTAssertEqual(after, before, "\(why): nothing was sent")
        }

        try await saves("line-enders-words", on: true, words: ["over", "out"])
        let typed = "Fuel dock is clear"
        focusForPhoneTyping(input, in: app)
        input.typeText(typed)
        try await staysUnsent(" bravely", after: typed, "The computer's words no longer hold bravely")
        let withBravely = typed + " bravely"

        _ = try await home("line-enders-older-home")
        // Send is on for the box's words once the phone takes changes again, so it is the missing setting that sends nothing.
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in send.exists && send.isEnabled }, object: nil, timeout: 20), .completed,
                       app.debugDescription)
        try await staysUnsent(" over", after: withBravely, "A computer from before the setting sends on no word")
        let withOver = withBravely + " over"

        try await saves("line-enders-current-home", on: true, words: ["over", "out"])
        try await saves("line-enders-off", on: false, words: ["over", "out"])
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in send.exists && send.isEnabled }, object: nil, timeout: 20), .completed,
                       app.debugDescription)
        try await staysUnsent(" out", after: withOver, "The computer's switch is off")
        let whole = withOver + " out"

        let restored = try await home("line-enders-default")
        let defaults = try XCTUnwrap(restored["row"] as? [String: Any], "line-enders-default answers the computer's row: \(restored)")
        XCTAssertEqual(defaults["enabled"] as? Bool, true, "The default row is on: \(defaults)")
        XCTAssertEqual((defaults["words"] as? [String])?.contains("bravely"), true, "The default words hold bravely: \(defaults)")
        input.typeText(" bravely")
        let sent = try await readPhoneUntil(10, interval: 0.5, read: { () async throws -> String? in
            let state = try await home("talk-state", method: "GET")
            return (state["lastTurn"] as? [String: Any])?["you"] as? String
        }) { $0 == whole }
        XCTAssertEqual(sent, whole, "With the computer's default words back, bravely sends what stands before it")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in (input.value as? String) != whole + " bravely" }, object: nil, timeout: 10), .completed,
                       "The box is emptied by the send: \(app.debugDescription)")
        try await clearLineEnderNotice(whole)
    }

    /// FORK-1505, for a keyboard with a line ender of its own, such as SayType: it takes the word out itself and leaves a
    /// line break, so words and a line break that reach the box in one edit send after the same second, without the
    /// break. A Return pressed by hand, alone and after its words, adds a line and sends nothing. Data: the words
    /// FORK-2117 dictated through SayType, and this part's test home with the default words. Stand-in: a paste of the
    /// words and a line break stands for SayType's keyboard, which adds both in one edit too. Resources: this part's
    /// own simulator.
    func verifyLineBreakEnder() async throws {
        let input = app.textFields["message-box"]
        let dictated = "Check the harbor lights tonight."
        UIPasteboard.general.string = dictated + "\n"
        focusForPhoneTyping(input, in: app)
        // A second tap where the first put the caret opens the field's menu.
        tapOnPhone(input)
        let paste = app.menuItems["Paste"]
        XCTAssertTrue(paste.waitForPresence(timeout: 10), "Copied words offer Paste in the message box's menu\n\(app.debugDescription)")
        tapOnPhone(paste)
        picture("line-break-waiting")
        let sent = try await readPhoneUntil(10, interval: 0.5, read: { () async throws -> String? in
            let state = try await home("talk-state", method: "GET")
            return (state["lastTurn"] as? [String: Any])?["you"] as? String
        }) { $0 == dictated }
        XCTAssertEqual(sent, dictated, "Words that came with a line break send without it")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in (input.value as? String) != dictated + "\n" }, object: nil, timeout: 10), .completed,
                       "The box is emptied by the send: \(app.debugDescription)")
        try await clearLineEnderNotice(dictated)

        let byHand = "Moor at the north quay"
        focusForPhoneTyping(input, in: app)
        input.typeText(byHand)
        // A line break right behind its words reads as dictated, so Return follows them as a hand presses it: later.
        XCTAssertTrue(phoneStaysUnsatisfied(NSPredicate { _, _ in (input.value as? String) != byHand }, object: nil, for: 0.5),
                      "The typed words wait in the box: \(app.debugDescription)")
        let before = try await home("talk-state", method: "GET")
        input.typeText("\n")
        XCTAssertTrue(phoneStaysUnsatisfied(NSPredicate { _, _ in (input.value as? String) != byHand + "\n" }, object: nil, for: 2.5),
                      "A Return pressed by hand adds a line and the box keeps its words: \(app.debugDescription)")
        let after = try await home("talk-state", method: "GET")
        XCTAssertEqual((after["writes"] as? [Any])?.count, (before["writes"] as? [Any])?.count, "Nothing was sent after the Return")
        // The compose part's interrupt step types its own message into this box next, so the unsent draft comes out.
        input.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: (byHand + "\n").count))
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in (input.value as? String)?.hasPrefix("Moor") != true }, object: nil, timeout: 10), .completed,
                       "The step leaves the message box without its draft: \(app.debugDescription)")
    }

    /// FORK-1505, line enders in a card's reply field: a reply left ending in `bravely` loses the word after a second and
    /// goes under the card as the Send button sends it, and the box is emptied. Data: a first mate card of this step's
    /// own, since the app never shows again a note that was closed and `verifyCardActsOnTheStrip` closed
    /// conversation-mate-card's, and the default words. Stand-in: the card's revision stays the same while it waits, so
    /// a revision changing mid-wait is held only by the Kit tests. Resources: this part's simulator.
    func verifyCardReplyLineEnder() async throws {
        let card = try await home("line-ender-reply-card")
        XCTAssertTrue(cardHeading(try XCTUnwrap(card["title"] as? String)).waitForPresence(timeout: 10), app.debugDescription)
        let reply = app.textFields["card-reply"]
        let kept = "Hold it until Friday"
        func replies() async throws -> [[String: Any]] {
            let calls = try await home("card-state", method: "GET")["calls"] as? [[String: Any]] ?? []
            return calls.filter { $0["channel"] as? String == "inf:cards:reply" }
        }
        let before = try await replies().count
        reveal(reply); focusForPhoneTyping(reply, in: app); reply.typeText(kept)
        // The reply's line ender stays blocked until the card's body has drawn, so the word goes in once Send is enabled.
        let send = app.buttons["send-reply"]
        reveal(send)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "isEnabled == true"), object: send, timeout: 20), .completed,
                       app.debugDescription)
        reply.typeText(" bravely")
        picture("line-ender-reply-waiting")
        let seen = try await readPhoneUntil(10, interval: 0.5, read: { try await replies().count }) { $0 != before }
        XCTAssertEqual(seen, before + 1, "A reply ending in bravely goes once: \(app.debugDescription)")
        let sentReplies = try await replies()
        let args = try XCTUnwrap(sentReplies.last?["args"] as? [Any])
        XCTAssertEqual((args[1] as? [String: Any])?["text"] as? String, kept, "The reply goes without the word")
        _ = try await home("empty-cards")
    }

    /// FORK-1505, line enders in a task's message box: a steer left ending in `bravely` loses the word after a second and
    /// arrives as one more steer without it, as the Steer button sends it, and the box keeps the keyboard. It runs after
    /// the iPad's record pin steps, which press Tab for the pin: the box holds the keys while it has the keyboard. Data:
    /// the default words on this part's test home. Resources: this part's simulator.
    func verifyLineEnderSteer(_ steerField: XCUIElement) async throws {
        func steers() async throws -> [[String: Any]] {
            let state = try await home("talk-state", method: "GET")
            return try XCTUnwrap(state["writes"] as? [[String: Any]]).filter { $0["channel"] as? String == "inf:task:steer" }
        }
        let before = try await steers().count
        let words = "Take the north channel"
        focusForPhoneTyping(steerField, in: app); steerField.typeText(words + " bravely")
        picture("line-ender-steer-waiting")
        let seen = try await readPhoneUntil(10, interval: 0.5, read: { try await steers().count }) { $0 != before }
        XCTAssertEqual(seen, before + 1, "A steer ending in bravely sends once: \(app.debugDescription)")
        let sentSteers = try await steers()
        let last = try XCTUnwrap(sentSteers.last?["args"] as? [Any])
        XCTAssertEqual(last[1] as? String, words, "The steer goes without the word")
        XCTAssertEqual(steerField.value(forKey: "hasKeyboardFocus") as? Bool, true, "The task's box keeps the keyboard, as its Steer button does")
    }
}
