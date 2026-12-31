import XCTest
@testable import Infinitary

/// Keep a call going in the background (`PhoneBackgroundCall`) rests on the installed app's own word to iOS that it
/// plays sound while off screen, the audio background mode in its Info.plist: without it iOS suspends a call with the
/// app, whatever the app itself keeps open. This reads the built app as iOS does, beside the mode its pushes need.
final class PhoneBackgroundModesTests: XCTestCase {
    func testTheBuiltAppAsksForSoundAndPushesInTheBackground() {
        let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String]
        XCTAssertEqual(Set(modes ?? []), ["audio", "remote-notification"])
    }
}
