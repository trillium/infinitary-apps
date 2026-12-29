import Foundation
import Testing
@testable import InfinitaryKit

/// The fork's rule, the captain: "When I ask for new features I would like them to be gated behind settings, but my
/// stance is that on my fork, those settings are on in every instance of a feature that I asked for." More room for
/// cards starts on and keeps each choice on this device.
struct PhoneCardsRoomTests {
    @Test func switchStartsOnAndKeepsEachChoiceAcrossReads() {
        let name = "phone-cards-room-tests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: name)!
        defer { defaults.removePersistentDomain(forName: name) }
        #expect(PhoneCardsRoom.saved(in: defaults))
        for on in [false, true, false] {
            PhoneCardsRoom.save(on, in: defaults)
            // A fresh reader of the same domain stands in for the next launch.
            #expect(PhoneCardsRoom.saved(in: UserDefaults(suiteName: name)!) == on)
        }
    }
}
