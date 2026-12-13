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
        var refuses = false
        var said: [PhoneJSON] = []
        lazy var screens = PhoneScreens(
            screen: "phone-1f0c2a9e",
            send: { [unowned self] shown in
                self.said.append(shown)
                if self.refuses { throw PhoneError.refused("inf:screens:shown changes something") }
            },
            canSend: { [unowned self] in self.takes })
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
