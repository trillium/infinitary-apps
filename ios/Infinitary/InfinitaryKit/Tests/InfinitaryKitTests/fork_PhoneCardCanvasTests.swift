import Foundation
import Testing
@testable import InfinitaryKit

/// The fork's rule, the captain: a feature they ask for is gated behind a setting that is on in every instance. Open card
/// pictures on the canvas starts on and keeps each choice on this device.
struct PhoneCardCanvasTests {
    @Test func switchStartsOnAndKeepsEachChoiceAcrossReads() {
        let name = "phone-card-canvas-tests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: name)!
        defer { defaults.removePersistentDomain(forName: name) }
        #expect(PhoneCardCanvas.saved(in: defaults))
        for on in [false, true, false] {
            PhoneCardCanvas.save(on, in: defaults)
            // A fresh reader of the same domain stands in for the next launch.
            #expect(PhoneCardCanvas.saved(in: UserDefaults(suiteName: name)!) == on)
        }
    }
}
