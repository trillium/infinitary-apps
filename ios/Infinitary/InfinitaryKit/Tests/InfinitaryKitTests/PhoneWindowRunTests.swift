import Testing
@testable import InfinitaryKit

/// FORK-446: the phone answers the first mate's screen commands through the moves its own links and buttons make.
@MainActor private final class FakeScreen: PhoneRunScreen {
    var openCards = ["a", "b", "c"]
    var frontCard: String? = "a"
    var record: PhoneRunRecord?
    var messageBoxAvailable = true
    var changeRefusal: String?
    var tasks = ["FORK-1"]
    var putAside: Set<String> = []
    var moves: [String] = []
    var buttons: [PhoneRunButton.Kind: PhoneRunButton] = [
        .done: PhoneRunButton(kind: .done, card: "a", action: nil),
        .decline: PhoneRunButton(kind: .decline, card: "a", action: "not-now"),
    ]
    func canShow(card id: String) -> Bool { openCards.contains(id) }
    func page(_ delta: Int) { moves.append("page \(delta)") }
    func show(card id: String) -> PhoneRunGo {
        if putAside.contains(id) { return .refused(PhoneWindowRun.Words.notOnHome) }
        moves.append("card \(id)"); return .went
    }
    func show(task key: String) async -> PhoneRunGo {
        if tasks.contains(key) { moves.append("task \(key)"); return .went }
        return key == "FORK-LATE" ? .refused(PhoneWindowRun.Words.notRun) : .none
    }
    func show(tab id: String) { moves.append("tab \(id)") }
    func focusMessageBox() { moves.append("message") }
    func button(_ kind: PhoneRunButton.Kind) -> PhoneRunButton? { buttons[kind] }
    var pressRefusal: String?
    func press(_ button: PhoneRunButton) async -> String? { if let pressRefusal { return pressRefusal }; moves.append("press \(button.card) \(button.action ?? "-")"); return nil }
}

@MainActor private func ask(_ runs: PhoneWindowRuns, _ args: [PhoneJSON]) async -> PhoneJSON {
    await runs.answer(channel: "inf:window:run", args: args)
}

@MainActor struct PhoneWindowRunTests {
    private func setUp() -> (PhoneWindowRuns, FakeScreen) {
        let screen = FakeScreen()
        let runs = PhoneWindowRuns()
        runs.screen = screen
        return (runs, screen)
    }

    @Test func nextAndPreviousPageTheCards() async {
        let (runs, screen) = setUp()
        let next = await ask(runs, [.string("cards.next")])
        let previous = await ask(runs, [.string("cards.previous")])
        #expect(next["ran"].flag == true)
        #expect(previous["ran"].flag == true)
        #expect(screen.moves == ["page 1", "page -1"])
    }

    @Test func aCommandTheCatalogHasButThePhoneDoesNotIsNotOnThePhone() async {
        let (runs, screen) = setUp()
        let answer = await ask(runs, [.string("cards.show-browser")])
        #expect(answer["ran"].flag == false)
        #expect(answer["message"].text == "cards.show-browser is not on the phone.")
        #expect(screen.moves.isEmpty)
    }

    @Test func goToACardNamesItAndAnUnknownOneIsRefusedAsUnknown() async {
        let (runs, screen) = setUp()
        let ok = await ask(runs, [.string("cards.go-to"), .bool(false), .string("here"), .string("c")])
        let missing = await ask(runs, [.string("cards.go-to"), .bool(false), .string("here"), .string("zz")])
        #expect(ok["ran"].flag == true)
        #expect(missing["why"].text == "unknown")
        #expect(screen.moves == ["card c"])
    }

    @Test func aCardThePhoneCannotShowAnswersWhyNotThatItIsUnknown() async {
        let (runs, screen) = setUp()
        screen.openCards = ["a", "b", "c", "p"]
        screen.putAside = ["p"]
        let answer = await ask(runs, [.string("cards.go-to"), .bool(false), .string("here"), .string("p")])
        #expect(answer["ran"].flag == false)
        #expect(answer["why"].text == nil)
        #expect(answer["message"].text == PhoneWindowRun.Words.notOnHome.replacingOccurrences(of: "{target}", with: "p"))
    }

    @Test func aTaskThatArrivesTooLateIsTryAgainNotUnknown() async {
        let (runs, screen) = setUp()
        let answer = await ask(runs, [.string("tasks.go-to"), .bool(false), .string("here"), .string("FORK-LATE")])
        // The runs hold their screen weakly, so the answer below is the refusal and not a missing screen's.
        #expect(screen.moves.isEmpty)
        #expect(answer["why"].text == nil)
        #expect(answer["message"].text == "tasks.go-to could not run just now, so nothing was done. Try again.")
    }

    @Test func aPaneNotReadyYetIsTryAgainNotMissingButton() async {
        let (runs, screen) = setUp()
        screen.pressRefusal = PhoneWindowRun.Words.notRun
        let answer = await ask(runs, [.string("cards.done")])
        #expect(answer["message"].text == "cards.done could not run just now, so nothing was done. Try again.")
    }

    @Test func goToATaskUsesItsKey() async {
        let (runs, screen) = setUp()
        let ok = await ask(runs, [.string("tasks.go-to"), .bool(false), .string("here"), .string("FORK-1")])
        let missing = await ask(runs, [.string("tasks.go-to"), .bool(false), .string("here"), .string("FORK-9")])
        #expect(ok["ran"].flag == true)
        #expect(missing["ran"].flag == false)
        #expect(missing["why"].text == "unknown")
        #expect(screen.moves == ["task FORK-1"])
    }

    @Test func aTabNeedsARecordThatHasIt() async {
        let (runs, screen) = setUp()
        let none = await ask(runs, [.string("cards.show-files")])
        #expect(none["message"].text == "No task's record is shown on the phone.")
        screen.record = PhoneRunRecord(tabs: ["info", "cards"], shown: "info")
        let absent = await ask(runs, [.string("cards.show-files")])
        let present = await ask(runs, [.string("cards.show-cards")])
        let next = await ask(runs, [.string("cards.next-tab")])
        #expect(absent["ran"].flag == false)
        #expect(present["ran"].flag == true)
        #expect(next["ran"].flag == true)
        #expect(screen.moves == ["tab cards", "tab cards"])
    }

    @Test func theMessageBoxIsFocusedOnlyWhenOnScreen() async {
        let (runs, screen) = setUp()
        let ok = await ask(runs, [.string("focus.main-message")])
        screen.messageBoxAvailable = false
        let gone = await ask(runs, [.string("focus.main-message")])
        #expect(ok["ran"].flag == true)
        #expect(gone["ran"].flag == false)
        #expect(screen.moves == ["message"])
    }

    @Test func doneAndDeclinePressTheShownCardsButtonsAndAPhoneOutOfReachRefuses() async {
        let (runs, screen) = setUp()
        let done = await ask(runs, [.string("cards.done")])
        let decline = await ask(runs, [.string("cards.decline")])
        #expect(done["ran"].flag == true)
        #expect(decline["ran"].flag == true)
        #expect(screen.moves == ["press a -", "press a not-now"])
        screen.changeRefusal = PhoneWindowRun.Words.outOfReach
        let refused = await ask(runs, [.string("cards.done")])
        #expect(refused["message"].text == PhoneWindowRun.Words.outOfReach)
        #expect(screen.moves.count == 2)
    }

    @Test func aDryRunNamesTheButtonAndPressesNothing() async {
        let (runs, screen) = setUp()
        let dry = await ask(runs, [.string("cards.decline"), .bool(false), .string("here"), .null, .bool(true)])
        #expect(dry["ran"].flag == false)
        #expect(dry["message"].text == "would press")
        #expect(dry["press"]["card"].text == "a")
        #expect(dry["press"]["action"].text == "not-now")
        #expect(screen.moves.isEmpty)
    }

    @Test func theListSaysWhatARunWouldRefuse() async {
        let (runs, screen) = setUp()
        screen.openCards = []
        screen.frontCard = nil
        let list = await runs.answer(channel: "inf:window:commands", args: [])
        let rows = list["commands"].list
        let next = rows.first { $0["id"].text == "cards.next" }
        #expect(rows.count == PhoneWindowRun.commands.count)
        #expect(next?["refusal"].text == PhoneWindowRun.Words.noCardShown)
    }
}

struct PhoneRunButtonsTests {
    private func card(_ fields: [String: PhoneJSON]) throws -> PhoneCard {
        var base: [String: PhoneJSON] = ["id": .string("c1"), "title": .string("Merge it"), "author": .string("crewmate"), "body": .string("<p>x</p>")]
        for (key, value) in fields { base[key] = value }
        return try PhoneCard(.object(base))
    }

    @Test func declineIsTheCardsNoButtonAndDoneIsOnlyANotesOwn() throws {
        let merge = try card(["actions": .array([
            .object(["id": .string("merge"), "label": .string("Merge"), "default": .bool(true)]),
            .object(["id": .string("later"), "label": .string("Later"), "declines": .bool(true)]),
        ])])
        #expect(PhoneRunButtons.button(.decline, on: merge) == PhoneRunButton(kind: .decline, card: "c1", action: "later"))
        #expect(PhoneRunButtons.button(.done, on: merge) == nil)
        let withLabel = try card(["actions": merge.value["actions"], "noteDone": .object(["label": .string("Got it")])])
        #expect(PhoneRunButtons.button(.done, on: withLabel) == nil)
    }

    @Test func aNoteHasItsOwnDoneAndNoDecline() throws {
        let note = try card(["actions": .array([]), "noteDone": .object(["label": .string("Got it")])])
        #expect(PhoneRunButtons.button(.done, on: note) == PhoneRunButton(kind: .done, card: "c1", action: nil))
        #expect(PhoneRunButtons.button(.decline, on: note) == nil)
    }
}
