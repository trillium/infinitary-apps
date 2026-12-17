import XCTest
@testable import Infinitary
@testable import InfinitaryKit

/// FORK-718's spec for tiny-voca as an optional read-aloud voice: the phone's own voice speaks any line tiny-voca cannot
/// make, a stop or a newer line lets an old line go, and only the finished line calls `done`. The voice choice's own
/// rules are `TinyVocaVoiceTests`' (InfinitaryKit); the real model is the phone check's.
final class TinyVocaSpeechTests: XCTestCase {
    /// Stands in for the model: the samples it was asked for, or a failure.
    final class Synth: TinyVocaSynthesizing, @unchecked Sendable {
        let lock = NSLock()
        private var asked: [(line: String, speaker: Int, speed: Float)] = []
        var result: Result<[Float], Error> = .success([0.1, 0.2, 0.3])
        var delay: TimeInterval = 0
        var requests: [(line: String, speaker: Int, speed: Float)] { lock.withLock { asked } }
        func samples(for line: String, speaker: Int, speed: Float) throws -> [Float] {
            lock.withLock { asked.append((line, speaker, speed)) }
            if delay > 0 { Thread.sleep(forTimeInterval: delay) }
            return try result.get()
        }
    }

    /// Stands in for the speaker: records what plays, and finishes it only when told.
    final class Sound: TinyVocaSound, @unchecked Sendable {
        let lock = NSLock()
        private var played: [Int] = []
        private var finish: [@Sendable () -> Void] = []
        private var stops = 0
        var plays: [Int] { lock.withLock { played } }
        var stopCount: Int { lock.withLock { stops } }
        func play(_ samples: [Float], sampleRate: Double, done: @escaping @Sendable () -> Void) {
            lock.withLock { played.append(samples.count); finish.append(done) }
        }
        func stop() { lock.withLock { stops += 1 } }
        func endAll() { let all = lock.withLock { let all = finish; finish = []; return all }; all.forEach { $0() } }
    }

    /// Stands in for the phone's own voice.
    final class Phone: CardSpeech, @unchecked Sendable {
        let lock = NSLock()
        private var spoken: [String] = []
        var lines: [String] { lock.withLock { spoken } }
        func speak(_ line: String, language: String?, speed: Double, done: @escaping @Sendable () -> Void) {
            lock.withLock { spoken.append(line) }
            done()
        }
        func halt() {}
    }

    private func wait(_ ok: @autoclosure () -> Bool, _ what: String) {
        let until = Date().addingTimeInterval(3)
        while !ok(), Date() < until { Thread.sleep(forTimeInterval: 0.01) }
        XCTAssertTrue(ok(), what)
    }

    private func make(speaker: Int = 1) -> (TinyVocaSpeech, Synth, Sound, Phone) {
        let synth = Synth(), sound = Sound(), phone = Phone()
        return (TinyVocaSpeech(speaker: speaker, synthesizer: synth, sound: sound, fallback: phone), synth, sound, phone)
    }

    func testALineIsMadeInTheChosenVoiceAtTheStripsSpeedAndSaysDoneWhenPlayed() {
        let (speech, synth, sound, phone) = make(speaker: 1)
        let done = expectation(description: "done")
        speech.speak("Infinitary α", language: "en", speed: 1.5) { done.fulfill() }
        wait(sound.plays == [3], "the made samples play")
        XCTAssertEqual(synth.requests.map(\.line), ["Infinitary alpha"])
        XCTAssertEqual(synth.requests.map(\.speaker), [1])
        XCTAssertEqual(synth.requests.map(\.speed), [1.5])
        XCTAssertTrue(phone.lines.isEmpty)
        sound.endAll()
        wait(for: [done], timeout: 3)
    }

    func testALineTheModelCannotMakeIsSpokenByThePhonesOwnVoiceAndStillSaysDoneOnce() {
        let (speech, synth, sound, phone) = make()
        synth.result = .failure(TinyVocaFailure.notReady("no tables"))
        let done = expectation(description: "done"); done.assertForOverFulfill = true
        speech.speak("A line", language: "en", speed: 1) { done.fulfill() }
        wait(for: [done], timeout: 3)
        XCTAssertEqual(phone.lines, ["A line"])
        XCTAssertTrue(sound.plays.isEmpty)
    }

    func testSilenceFromTheModelFallsBackToo() {
        let (speech, synth, _, phone) = make()
        synth.result = .success([])
        let done = expectation(description: "done")
        speech.speak("A line", language: "en", speed: 1) { done.fulfill() }
        wait(for: [done], timeout: 3)
        XCTAssertEqual(phone.lines, ["A line"])
    }

    func testAStopWhileALineIsBeingMadeLetsItGoSilently() {
        let (speech, synth, sound, phone) = make()
        synth.delay = 0.3
        speech.speak("A line", language: "en", speed: 1) { XCTFail("a stopped line says done") }
        wait(synth.requests.count == 1, "the line is being made")
        speech.halt()
        Thread.sleep(forTimeInterval: 0.6)
        XCTAssertTrue(sound.plays.isEmpty)
        XCTAssertTrue(phone.lines.isEmpty)
    }

    func testAStopWhileALineFailsDoesNotLetThePhoneSpeakIt() {
        let (speech, synth, _, phone) = make()
        synth.delay = 0.3
        synth.result = .failure(TinyVocaFailure.silence)
        speech.speak("A line", language: "en", speed: 1) { XCTFail("a stopped line says done") }
        wait(synth.requests.count == 1, "the line is being made")
        speech.halt()
        Thread.sleep(forTimeInterval: 0.6)
        XCTAssertTrue(phone.lines.isEmpty)
    }

    func testANewLineReplacesTheOldOneSoOnlyTheNewOneSaysDone() {
        let (speech, _, sound, _) = make()
        let first = expectation(description: "first"); first.isInverted = true
        let second = expectation(description: "second")
        speech.speak("One", language: "en", speed: 1) { first.fulfill() }
        wait(sound.plays.count == 1, "the first plays")
        speech.speak("Two", language: "en", speed: 1) { second.fulfill() }
        wait(sound.plays.count == 2, "the second plays")
        sound.endAll()
        wait(for: [second, first], timeout: 0.5)
    }
}
