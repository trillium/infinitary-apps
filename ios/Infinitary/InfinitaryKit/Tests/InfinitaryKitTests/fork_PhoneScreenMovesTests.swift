import Foundation
import Testing
@testable import InfinitaryKit

/// The phone answers the moves a program makes on a screen (docs/screens.md, "Moving what a screen shows"). The captain:
/// "the mobile application can be like a little side viewer where we can guide it from the MCP tools if necessary".
@MainActor struct PhoneScreenMovesTests {
    /// Home with two open cards, and a pane that does what it is asked as the app's own does, a turn later: the chart has
    /// three pictures and 3,000 points of words in a 1,200 point pane.
    @MainActor final class Home: PhoneRunScreen {
        let screens = PhoneScreens(screen: "phone-1f0c2a9e", send: { _ in }, canSend: { true }, takes: { .init(place: true, view: true) })
        let runs = PhoneWindowRuns()
        var openCards = ["card-docs-deploy", "card-harbour-chart"]
        var record: PhoneRunRecord?
        var messageBoxAvailable = true
        var changeRefusal: String?
        var follows = true
        private var view = PhoneCardView(maximized: false, open: nil)
        private var place = PhoneCardPlaceRead(top: 0, height: 1200, total: 3000)

        init() {
            runs.screen = self
            runs.moves = PhoneScreenMoves(screens)
            screens.show(card: "card-docs-deploy", visible: true)
        }
        var frontCard: String? { screens.shownCard }
        func canShow(card id: String) -> Bool { openCards.contains(id) }
        func page(_ delta: Int) {}
        func show(card id: String) -> PhoneRunGo {
            screens.show(card: id, visible: true)
            screens.view(view, place: place, of: id)
            if follows { Task { await pane() } }
            return .went
        }
        func show(task key: String) async -> PhoneRunGo {
            guard key == "FORK-844" else { return .none }
            screens.show(card: nil, visible: true)
            record = PhoneRunRecord(tabs: ["info", "cards"], shown: "info", task: key)
            return .went
        }
        func show(tab id: String) { record = record.map { PhoneRunRecord(tabs: $0.tabs, shown: id, task: $0.task) } }
        func focusMessageBox() {}
        func button(_ kind: PhoneRunButton.Kind) -> PhoneRunButton? { nil }
        func press(_ button: PhoneRunButton) async -> String? { nil }

        func pane() async {
            while screens.ask == nil { await Task.yield() }
            guard let ask = screens.ask else { return }
            screens.took(ask)
            var found = true, open = view.open
            switch ask.picture {
            case .open(let number): found = number <= 3; if found { open = .init(kind: "picture", number: number, of: 3) }
            case .close: open = nil
            case nil: break
            }
            view = PhoneCardView(maximized: ask.maximized ?? view.maximized, open: open)
            if let point = ask.point { place = PhoneCardPlaceRead(top: point.down(total: 3000, room: 1800), height: 1200, total: 3000) }
            screens.view(view, place: place, of: ask.card)
            screens.finish(ask, found: found)
        }
        func ask(_ command: String, _ move: String) async -> PhoneJSON {
            await runs.answer(channel: "inf:window:run", args: [.string(command), .bool(false), .string("here"), .string(move)])
        }
    }

    @Test func bringsACardForwardSizedScrolledAndWithItsPictureOpen() async {
        let home = Home()
        let answer = await home.ask("screen.show", #"{"move":"show","by":"claude","card":"card-harbour-chart","maximized":true,"at":{"fraction":0.3},"picture":2}"#)
        #expect(answer["ran"].flag, "\(answer)")
        #expect(answer["message"].text == "shown")
        #expect(answer["value"]["front"]["card"].text == "card-harbour-chart")
        #expect(answer["value"]["view"] == .object(["maximized": .bool(true),
                                                    "open": .object(["kind": .string("picture"), "number": .number(2), "of": .number(3)])]))
        #expect(answer["value"]["place"] == .object(["top": .number(0.3), "bottom": .number(0.7), "at_end": .bool(false)]))
    }

    @Test func scrollsTheFrontCardToItsEndAndReadsTheSamePlaceBack() async {
        let home = Home()
        home.screens.view(PhoneCardView(maximized: false, open: nil), place: .init(top: 0, height: 1200, total: 3000), of: "card-docs-deploy")
        async let pane: Void = home.pane()
        let scrolled = await home.ask("screen.scroll", #"{"move":"scroll","by":"claude","to":{"edge":"end"}}"#)
        await pane
        #expect(scrolled["message"].text == "scrolled")
        let end = PhoneJSON.object(["top": .number(0.6), "bottom": .number(1), "at_end": .bool(true)])
        #expect(scrolled["value"]["place"] == end)
        let read = await home.ask("screen.place", #"{"move":"place","headings":true}"#)
        #expect(read["value"]["place"] == end)
        // The words of a card's headings are read by the computer, so a phone lists none.
        #expect(read["value"]["headings"] == .array([]))
    }

    @Test func showsATasksRecordOnTheTabAsked() async {
        let home = Home()
        let shown = await home.ask("screen.show", #"{"move":"show","by":"claude","task":"FORK-844","tab":"cards"}"#)
        #expect(shown["value"]["front"] == .object(["task": .string("FORK-844"), "tab": .string("cards")]))
        #expect(shown["value"]["place"] == .null)
        let none = await home.ask("screen.show", #"{"move":"show","by":"claude","task":"FORK-844","tab":"browser"}"#)
        #expect(none["message"].text == "The task shown has no browser tab.")
    }

    @Test(arguments: [
        (#"{"move":"show","by":"claude","card":"card-gone"}"#, "No card card-gone"),
        (#"{"move":"show","by":"claude","card":"card-harbour-chart","picture":9}"#, "The card has no picture or diagram 9"),
        (#"{"move":"show","by":"claude","card":"card-harbour-chart","pin":true}"#, "An iPhone or iPad takes no pin"),
        (#"{"move":"show","by":"claude","card":"card-harbour-chart","at":{"heading":"Risk"}}"#, "An iPhone or iPad scrolls to a fraction"),
        (#"{"move":"show","by":"claude","task":"FORK-844","maximized":true}"#, "maximized and picture size and open a card"),
        (#"{"move":"show","by":"claude"}"#, "show takes a card or a task"),
        (#"{"move":"place"}"#, "The screen did not move."),
    ]) func refusesInWordsWhatAPhoneCannotDo(_ move: String, _ words: String) async {
        let answer = await Home().ask("screen.show", move)
        #expect(!answer["ran"].flag)
        #expect(answer["message"].text?.hasPrefix(words) == true, "\(answer)")
        #expect(answer["why"].text == "unknown")
    }

    /// An ask its card left before the pane took it never moves that card later.
    @Test func anAskItsCardLeftBeforeTakingIsLetGo() {
        let home = Home()
        _ = home.screens.guide("card-docs-deploy", maximized: true)
        home.screens.show(card: "card-harbour-chart", visible: true)
        #expect(home.screens.ask == nil)
    }
}
