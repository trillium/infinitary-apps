import Foundation
import InfinitaryKit
import XCTest
@testable import Infinitary

/// A call with the first mate holds the phone's one sound session as play and record, with its microphone, and off
/// screen that session is what keeps the app running (docs/ios.md, "A call that goes on in the background"). Taking it
/// for a reading would turn the call's microphone off, and giving it back would end the call's sound, so a card read
/// aloud touches the session only at a moment when no call is on, as a sound clip does (`CardSoundCallTests`).
@MainActor final class CardReaderCallTests: XCTestCase {
    /// Every case of a call on or off at each moment a reading would touch the session: its start, the app leaving the
    /// screen, Play again, and Stop. The clock speaks in place of the phone's voices, as on the phone check.
    func testAReadingTouchesTheSoundSessionOnlyWhenNoCallIsOn() async {
        let defaults = UserDefaults.standard, kept = defaults.object(forKey: CardReader.enabledKey)
        defaults.set(true, forKey: CardReader.enabledKey)
        defer { defaults.set(kept, forKey: CardReader.enabledKey) }
        for calls in 0..<16 {
            let onCall = (0..<4).map { calls & (1 << $0) != 0 }
            let phone = Phone()
            // One line outlasts the test, so the reading never goes on to the next by itself.
            let reader = CardReader(speech: ClockSpeech(lineSeconds: 900),
                                    session: .init(take: { phone.ask("take") }, letGo: { phone.ask("let go") }))
            reader.onCall = { phone.onCall }
            let started = "a call on at each moment: \(onCall)"
            func asked(_ moment: Int, _ expected: [String]) async {
                await Self.settled()
                XCTAssertEqual(phone.taken(), onCall[moment] ? [] : expected, "moment \(moment), \(started)")
            }

            phone.onCall = onCall[0]
            reader.start(card: "card-1", lines: [.init(text: "The first line.", place: .body(0)), .init(text: "The second line.", place: .body(1))])
            XCTAssertEqual(reader.reading.phase, .reading, started)
            await asked(0, ["take"])

            phone.onCall = onCall[1]
            reader.handle(.leftFront)
            XCTAssertEqual(reader.reading.phase, .paused, started)
            await asked(1, ["let go"])

            phone.onCall = onCall[2]
            reader.toggle()
            XCTAssertEqual(reader.reading.phase, .reading, started)
            await asked(2, ["take"])

            phone.onCall = onCall[3]
            reader.stop()
            XCTAssertEqual(reader.reading.phase, .idle, started)
            await asked(3, ["let go"])
        }
    }

    /// What the reading asked of the phone's sound session, from the sound's own queue, and whether a call is on.
    private final class Phone: @unchecked Sendable {
        private let lock = NSLock()
        private var asked: [String] = []
        @MainActor var onCall = false
        func ask(_ what: String) { lock.withLock { asked.append(what) } }
        func taken() -> [String] { lock.withLock { defer { asked = [] }; return asked } }
    }

    /// Whatever the reading handed the sound's queue has run.
    private static func settled() async {
        await withCheckedContinuation { done in CardSound.Output.run { done.resume() } }
    }
}
