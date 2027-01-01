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
        var reads = PhoneScreens.Takes(place: false, view: false)
        var refuses = false
        var said: [PhoneJSON] = []
        lazy var screens = PhoneScreens(
            screen: "phone-1f0c2a9e",
            send: { [unowned self] shown in
                self.said.append(shown)
                if self.refuses { throw PhoneError.refused("inf:screens:shown changes something") }
            },
            canSend: { [unowned self] in self.takes },
            takes: { [unowned self] in self.reads })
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
    @Test func saysHowItsFrontCardIsViewedAndHowFarDownItIsOnceEachTimeThatChanges() async {
        let home = Home()
        home.reads = .init(place: true, view: true)
        let screens = home.screens
        let top = PhoneCardPlaceRead(top: 0, height: 1200, total: 3000)
        screens.show(card: "card-harbour-chart", visible: true)
        screens.view(PhoneCardView(maximized: false, open: nil), place: top, of: "card-harbour-chart")
        screens.view(PhoneCardView(maximized: false, open: nil), place: top, of: "card-harbour-chart")
        screens.view(PhoneCardView(maximized: true, open: .init(kind: "picture", number: 2, of: 3)),
                     place: PhoneCardPlaceRead(top: 900, height: 1200, total: 3000), of: "card-harbour-chart")
        // A card that fits whole is at its end, and a log has no number.
        screens.show(card: "card-docs-deploy", visible: true)
        screens.view(PhoneCardView(maximized: false, open: .init(kind: "log")),
                     place: PhoneCardPlaceRead(top: 0, height: 1200, total: 400), of: "card-docs-deploy")
        screens.show(card: nil, visible: true)
        await home.settle()
        func word(_ card: String?, _ view: PhoneJSON, _ place: PhoneJSON? = nil) -> PhoneJSON {
            var fields: [String: PhoneJSON] = ["screen": .string("phone-1f0c2a9e"), "card": card.map(PhoneJSON.string) ?? .null,
                                               "visible": .bool(true), "view": view]
            fields["place"] = place
            return .object(fields)
        }
        func place(_ top: Double, _ bottom: Double, _ atEnd: Bool) -> PhoneJSON {
            .object(["top": .number(top), "bottom": .number(bottom), "at_end": .bool(atEnd)])
        }
        #expect(home.said == [
            word("card-harbour-chart", .null),
            word("card-harbour-chart", .object(["maximized": .bool(false), "open": .null]), place(0, 0.4, false)),
            word("card-harbour-chart", .object(["maximized": .bool(true),
                                                "open": .object(["kind": .string("picture"), "number": .number(2), "of": .number(3)])]),
                 place(0.3, 0.7, false)),
            // The card before it is not how this one is viewed.
            word("card-docs-deploy", .null),
            word("card-docs-deploy", .object(["maximized": .bool(false), "open": .object(["kind": .string("log")])]), place(0, 1, true)),
            word(nil, .null),
        ])
    }

    /// A computer from before `screen-moves` or `screen-view` refuses a word that carries their fields, so the phone would
    /// leave its list.
    @Test func saysOnlyWhatTheComputerReads() async {
        let home = Home()
        func look(_ screens: PhoneScreens) {
            screens.view(PhoneCardView(maximized: false, open: nil), place: .init(top: 900, height: 1200, total: 3000), of: "card-harbour-chart")
        }
        home.screens.show(card: "card-harbour-chart", visible: true)
        look(home.screens)
        await home.settle()
        #expect(home.said == [Self.shown("card-harbour-chart", visible: true)])
        home.reads = .init(place: true, view: false)
        home.screens.welcome()
        await home.settle()
        #expect(home.said.last?["place"]["top"].numeric == 0.3)
        #expect(home.said.last?["view"] == .null)
        guard case .object(let fields)? = home.said.last else { Issue.record("The phone said no word"); return }
        #expect(fields["view"] == nil)
    }

    /// 3,000 points of card in a 1,200 point pane leave 1,800 to scroll.
    @Test func aPlaceIsTheViewsEdgesInEverythingTheCardHolds() {
        func read(_ top: Double) -> [Double] { let at = PhoneCardPlaceRead(top: top, height: 1200, total: 3000); return [at.top, at.bottom] }
        #expect(read(0) == [0, 0.4])
        #expect(read(901) == [0.3, 0.7])
        // The bounce past each end is the end.
        #expect(read(-40) == [0, 0.4])
        #expect(read(1860) == [0.6, 1])
        #expect(PhoneCardPlaceRead(top: 1799, height: 1200, total: 3000).atEnd)
        #expect(!PhoneCardPlaceRead(top: 1700, height: 1200, total: 3000).atEnd)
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
