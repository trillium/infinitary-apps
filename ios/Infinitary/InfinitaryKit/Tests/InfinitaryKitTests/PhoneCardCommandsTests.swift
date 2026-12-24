import Testing
@testable import InfinitaryKit

/// FORK-1293: a home shows a phone a step card's Run on a computer only when its hello lists card-commands-anywhere.
struct PhoneCardCommandsTests {
    @Test func theHelloListsCardCommandsAnywhere() {
        #expect(ReadOnlySession.helloChanges.contains("card-commands-anywhere"))
    }
}
