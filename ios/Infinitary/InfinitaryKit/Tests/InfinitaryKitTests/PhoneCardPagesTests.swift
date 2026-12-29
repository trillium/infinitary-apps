import Testing
@testable import InfinitaryKit

/// FORK-495: a card page's note keeps Open the page and End the page only for a view whose hello lists card-pages.
struct PhoneCardPagesTests {
    @Test func theHelloListsCardPages() {
        #expect(ReadOnlySession.helloChanges.contains("card-pages"))
    }
}
