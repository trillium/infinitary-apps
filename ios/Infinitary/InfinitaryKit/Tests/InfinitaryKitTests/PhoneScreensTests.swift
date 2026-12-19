import Foundation
import Testing
@testable import InfinitaryKit

/// The phone as one of the screens a program reads and drives (docs/screens.md). The captain: "the ability for an API to
/// have the knowledge of what card is present as the first card on any given machine including the iPhone" and "the
/// ability to the choices on the card displaying animations".
@MainActor struct PhoneScreensTests {
    /// The computer as the phone reaches it: each word the phone said, and whether it takes one now.
    @MainActor final class Home {
        var takes = true
        var keepsViews = false
        var refuses = false
        var said: [PhoneJSON] = []
        lazy var screens = PhoneScreens(
            screen: "phone-1f0c2a9e",
            send: { [unowned self] shown in
                self.said.append(shown)
                if self.refuses { throw PhoneError.refused("inf:screens:shown changes something") }
            },
            canSend: { [unowned self] in self.takes },
            keepsViews: { [unowned self] in self.keepsViews })
        func settle() async { for _ in 0..<20 { await Task.yield() } }
    }

    static func shown(_ card: String?, visible: Bool) -> PhoneJSON {
        .object(["screen": .string("phone-1f0c2a9e"), "card": card.map(PhoneJSON.string) ?? .null, "visible": .bool(visible)])
    }

    @Test func saysWhatHomeShowsOnceEachTimeItChanges() async {
        let home = Home()
        home.screens.show(card: "card-release-window", visible: true)
        home.screens.show(card: "card-release-window", visible: true)
        home.screens.show(card: "card-release-window", visible: false)
        home.screens.show(card: nil, visible: false)
        await home.settle()
        #expect(home.said == [
            Self.shown("card-release-window", visible: true),
            Self.shown("card-release-window", visible: false),
            Self.shown(nil, visible: false),
        ])
    }

    @Test func aComputerThatDoesNotTakeItHearsItAtTheNextWelcome() async {
        let home = Home()
        home.takes = false
        home.screens.show(card: "card-docs-deploy", visible: true)
        await home.settle()
        #expect(home.said.isEmpty)
        home.takes = true
        home.screens.welcome()
        await home.settle()
        // The computer's word went with the old connection, so a welcome says it again even when nothing changed.
        home.screens.welcome()
        await home.settle()
        #expect(home.said == [Self.shown("card-docs-deploy", visible: true), Self.shown("card-docs-deploy", visible: true)])
    }

    @Test func aWordTheComputerRefusedIsSaidAgainAtTheNextChange() async {
        let home = Home()
        home.refuses = true
        home.screens.show(card: "card-docs-deploy", visible: true)
        await home.settle()
        home.refuses = false
        home.screens.show(card: "card-docs-deploy", visible: true)
        await home.settle()
        #expect(home.said == [Self.shown("card-docs-deploy", visible: true), Self.shown("card-docs-deploy", visible: true)])
    }

    @Test func bringsToTheFrontOnlyACardShownOnThisScreen() {
        let home = Home()
        let here = PhoneJSON.object(["card": .string("card-release-window"), "screen": .string("phone-1f0c2a9e")])
        let elsewhere = PhoneJSON.object(["card": .string("card-release-window"), "screen": .string("window-8d3b")])
        #expect(home.screens.heard(here) == "card-release-window")
        #expect(home.screens.heard(elsewhere) == nil)
        #expect(home.screens.presses.isEmpty)
    }

    @Test func drawsAProgramsPressUntilItEndsOrTheCardLeaves() {
        let home = Home()
        let press = PhoneJSON.object(["card": .string("card-release-window"), "press": .string("morning")])
        #expect(home.screens.heard(press) == nil)
        #expect(home.screens.presses == ["card-release-window": "morning"])
        // The end of another button's press leaves this one drawn.
        _ = home.screens.heard(.object(["card": .string("card-release-window"), "release": .string("hold")]))
        #expect(home.screens.presses == ["card-release-window": "morning"])
        _ = home.screens.heard(.object(["card": .string("card-release-window"), "release": .string("morning")]))
        #expect(home.screens.presses.isEmpty)

        _ = home.screens.heard(press)
        home.screens.cards(["card-release-window", "card-docs-deploy"])
        #expect(home.screens.presses == ["card-release-window": "morning"])
        home.screens.cards(["card-docs-deploy"])
        #expect(home.screens.presses.isEmpty)
    }

    // Review of FORK-403: a press's release sent while the link was down is never sent again, so a press drawn when the
    // phone went out of reach would leave the card's buttons waiting until the card leaves.
    @Test func aWelcomeEndsAPressWhoseReleaseWasMissed() {
        let home = Home()
        _ = home.screens.heard(.object(["card": .string("card-release-window"), "press": .string("morning")]))
        #expect(home.screens.presses == ["card-release-window": "morning"])
        home.screens.welcome()
        #expect(home.screens.presses.isEmpty)
    }

    /// The ask: "is it maximized? ... are you 50% down the card? Are you looking at the card and have a image maximized?".
    /// A chart two and a half screens long, read to its middle with the second of its three pictures open.
    @Test func saysHowItsFrontCardIsViewedOnceEachTimeThatChanges() async {
        let home = Home()
        home.keepsViews = true
        let screens = home.screens
        screens.show(card: "card-harbour-chart", visible: true)
        screens.view(PhoneCardView(maximized: false, scroll: 0, open: nil), of: "card-harbour-chart")
        screens.view(PhoneCardView(maximized: false, scroll: 0, open: nil), of: "card-harbour-chart")
        screens.view(PhoneCardView(maximized: true, scroll: 0.5, open: .init(kind: "picture", number: 2, of: 3)), of: "card-harbour-chart")
        // A card that fits whole has no place, and a log has no number.
        screens.show(card: "card-docs-deploy", visible: true)
        screens.view(PhoneCardView(maximized: false, scroll: nil, open: .init(kind: "log")), of: "card-docs-deploy")
        screens.show(card: nil, visible: true)
        await home.settle()
        func word(_ card: String?, _ view: PhoneJSON) -> PhoneJSON {
            .object(["screen": .string("phone-1f0c2a9e"), "card": card.map(PhoneJSON.string) ?? .null, "visible": .bool(true), "view": view])
        }
        #expect(home.said == [
            word("card-harbour-chart", .null),
            word("card-harbour-chart", .object(["maximized": .bool(false), "scroll": .number(0), "open": .null])),
            word("card-harbour-chart", .object(["maximized": .bool(true), "scroll": .number(0.5),
                                                "open": .object(["kind": .string("picture"), "number": .number(2), "of": .number(3)])])),
            // The card before it is not how this one is viewed.
            word("card-docs-deploy", .null),
            word("card-docs-deploy", .object(["maximized": .bool(false), "scroll": .null, "open": .object(["kind": .string("log")])])),
            word(nil, .null),
        ])
    }

    /// A computer from before `screen-view` refuses a word that carries it, so the phone would leave its list.
    @Test func saysNoViewToAComputerThatKeepsNone() async {
        let home = Home()
        home.screens.show(card: "card-harbour-chart", visible: true)
        home.screens.view(PhoneCardView(maximized: false, scroll: 0.5, open: nil), of: "card-harbour-chart")
        await home.settle()
        #expect(home.said == [Self.shown("card-harbour-chart", visible: true)])
    }

    /// 3,000 points of card in a 1,200 point pane leave 1,800 to scroll.
    @Test func aPlaceIsAFractionOfWhatIsLeftToScroll() {
        #expect(PhoneCardView.place(top: 0, room: 1800) == 0)
        #expect(PhoneCardView.place(top: 901, room: 1800) == 0.5)
        // The bounce past each end is the end.
        #expect(PhoneCardView.place(top: -40, room: 1800) == 0)
        #expect(PhoneCardView.place(top: 1860, room: 1800) == 1)
        #expect(PhoneCardView.place(top: 0, room: 0) == nil)
    }

    /// The ask: "a little side viewer where we can guide it from the MCP tools".
    @Test func keepsAProgramsAskUntilItsCardTakesIt() throws {
        let home = Home()
        func frame(_ card: String, _ view: PhoneJSON?) -> PhoneJSON {
            var fields: [String: PhoneJSON] = ["card": .string(card), "screen": .string("phone-1f0c2a9e")]
            fields["view"] = view
            return .object(fields)
        }
        home.screens.show(card: "card-docs-deploy", visible: true)
        #expect(home.screens.heard(frame("card-harbour-chart", .object(["maximized": .bool(true), "scroll": .number(0.5), "picture": .number(2)])))
            == "card-harbour-chart")
        let asked = try #require(home.screens.ask)
        #expect(asked.card == "card-harbour-chart")
        #expect(asked.maximized == true)
        #expect(asked.scroll == 0.5)
        #expect(asked.picture == .open(2))
        // It waits for its card, which comes to the front after it.
        home.screens.show(card: "card-harbour-chart", visible: true)
        #expect(home.screens.ask == asked)
        home.screens.took(asked)
        #expect(home.screens.ask == nil)

        // A null picture closes what is open, and what an ask leaves out stays as it is.
        _ = home.screens.heard(frame("card-harbour-chart", .object(["picture": .null])))
        let closing = try #require(home.screens.ask)
        #expect(closing.picture == .close)
        #expect(closing.maximized == nil)
        #expect(closing.scroll == nil)
        _ = home.screens.heard(frame("card-harbour-chart", .object(["scroll": .number(1)])))
        #expect(try #require(home.screens.ask).picture == nil)
        // The card left the front before its pane took the ask: it never moves that card later.
        home.screens.show(card: "card-docs-deploy", visible: true)
        #expect(home.screens.ask == nil)
        // A frame that only brings a card to the front asks nothing of how it is viewed.
        _ = home.screens.heard(frame("card-harbour-chart", nil))
        #expect(home.screens.ask == nil)
    }

    /// Review of this change: on an iPad that keeps Maximize, a draft let go of a program's restore, so the kept choice
    /// maximized the card again over the message box the draft was for. A card a program maximized gives the box its room.
    @Test func askingForTheMessageBoxEndsOnlyAMaximizedSize() {
        let restored = PhoneAskedSize(card: "card-harbour-chart", maximized: false)
        #expect(restored.leavingMessageBox == restored)
        #expect(PhoneAskedSize(card: "card-harbour-chart", maximized: true).leavingMessageBox == nil)
    }

    @Test func keepsOneScreenIdAcrossStarts() throws {
        let suite = "PhoneScreensTests-\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let first = PhoneScreens.savedScreen(defaults)
        #expect(first.hasPrefix("phone-"))
        #expect(first.count <= 64)
        #expect(PhoneScreens.savedScreen(defaults) == first)
    }
}
