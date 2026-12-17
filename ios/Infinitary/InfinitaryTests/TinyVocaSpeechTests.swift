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
        private var finish: [@Sendable (Bool) -> Void] = []
        private var stops: [Bool] = []
        var failsToPlay = false
        var plays: [Int] { lock.withLock { played } }
        /// Each stop, true when it also gave the sound session back.
        var stopped: [Bool] { lock.withLock { stops } }
        func play(_ samples: [Float], sampleRate: Double, done: @escaping @Sendable (Bool) -> Void) {
            if lock.withLock({ failsToPlay }) { done(false); return }
            lock.withLock { played.append(samples.count); finish.append(done) }
        }
        func stop(releasingSession: Bool) { lock.withLock { stops.append(releasingSession) } }
        func endAll() { let all = lock.withLock { let all = finish; finish = []; return all }; all.forEach { $0(true) } }
    }

    /// Stands in for the phone's own voice.
    final class Phone: CardSpeech, @unchecked Sendable {
        let lock = NSLock()
        private var spoken: [String] = []
        var lines: [String] { lock.withLock { spoken } }
        func speak(_ line: String, language: String?, speed: Double, done: @escaping @Sendable () -> Void) {
            lock.withLock { spoken.append(line) }
            if !lock.withLock({ speaksUntilHalted }) { done() }
        }
        /// A line that goes on speaking, so the next one finds it still there.
        var speaksUntilHalted = false
        private var halts = 0
        var haltCount: Int { lock.withLock { halts } }
        func halt() { lock.withLock { halts += 1 } }
    }

    private func wait(_ ok: @autoclosure () -> Bool, _ what: String) {
        let until = Date().addingTimeInterval(3)
        while !ok(), Date() < until { Thread.sleep(forTimeInterval: 0.01) }
        XCTAssertTrue(ok(), what)
    }

    private func make() -> (TinyVocaSpeech, Synth, Sound, Phone) {
        let synth = Synth(), sound = Sound(), phone = Phone()
        return (TinyVocaSpeech(sound: sound, fallback: phone), synth, sound, phone)
    }

    private func say(_ speech: TinyVocaSpeech, _ synth: Synth, _ line: String, speaker: Int = 1, speed: Double = 1,
                     done: @escaping @Sendable () -> Void) {
        speech.speak(line, speaker: speaker, synthesizer: synth, language: "en", speed: speed, done: done)
    }

    func testALineIsMadeInTheChosenVoiceAtTheStripsSpeedAndSaysDoneWhenPlayed() {
        let (speech, synth, sound, phone) = make()
        let done = expectation(description: "done")
        say(speech, synth, "Infinitary α", speaker: 1, speed: 1.5) { done.fulfill() }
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
        say(speech, synth, "A line") { done.fulfill() }
        wait(for: [done], timeout: 3)
        XCTAssertEqual(phone.lines, ["A line"])
        XCTAssertTrue(sound.plays.isEmpty)
    }

    func testSilenceFromTheModelFallsBackToo() {
        let (speech, synth, _, phone) = make()
        synth.result = .success([])
        let done = expectation(description: "done")
        say(speech, synth, "A line") { done.fulfill() }
        wait(for: [done], timeout: 3)
        XCTAssertEqual(phone.lines, ["A line"])
    }

    func testAStopWhileALineIsBeingMadeLetsItGoSilently() {
        let (speech, synth, sound, phone) = make()
        synth.delay = 0.3
        say(speech, synth, "A line") { XCTFail("a stopped line says done") }
        wait(synth.requests.count == 1, "the line is being made")
        speech.halt(releasingSession: true)
        Thread.sleep(forTimeInterval: 0.6)
        XCTAssertTrue(sound.plays.isEmpty)
        XCTAssertTrue(phone.lines.isEmpty)
    }

    func testAStopWhileALineFailsDoesNotLetThePhoneSpeakIt() {
        let (speech, synth, _, phone) = make()
        synth.delay = 0.3
        synth.result = .failure(TinyVocaFailure.silence)
        say(speech, synth, "A line") { XCTFail("a stopped line says done") }
        wait(synth.requests.count == 1, "the line is being made")
        speech.halt(releasingSession: true)
        Thread.sleep(forTimeInterval: 0.6)
        XCTAssertTrue(phone.lines.isEmpty)
    }

    func testANewLineReplacesTheOldOneSoOnlyTheNewOneSaysDone() {
        let (speech, synth, sound, _) = make()
        let first = expectation(description: "first"); first.isInverted = true
        let second = expectation(description: "second")
        say(speech, synth, "One") { first.fulfill() }
        wait(sound.plays.count == 1, "the first plays")
        say(speech, synth, "Two") { second.fulfill() }
        wait(sound.plays.count == 2, "the second plays")
        sound.endAll()
        wait(for: [second, first], timeout: 0.5)
    }

    func testALineIsFollowedByNoGivingBackOfTheSoundSession() {
        let (speech, synth, sound, _) = make()
        say(speech, synth, "One") {}
        wait(sound.plays.count == 1, "the first plays")
        say(speech, synth, "Two") {}
        wait(sound.plays.count == 2, "the second plays")
        XCTAssertFalse(sound.stopped.contains(true), "a line replaced by the next keeps the sound session")
        speech.halt(releasingSession: true)
        XCTAssertEqual(sound.stopped.last, true)
    }

    func testALineThePhoneCannotPlayIsSpokenByThePhonesOwnVoiceInstead() {
        let (speech, synth, sound, phone) = make()
        sound.failsToPlay = true
        let done = expectation(description: "done")
        say(speech, synth, "A line") { done.fulfill() }
        wait(for: [done], timeout: 3)
        XCTAssertEqual(phone.lines, ["A line"])
    }

    func testTheOtherSpeakersLineAfterAStopOrNewLineNeverPlaysTheOldOne() {
        let (speech, synth, sound, _) = make()
        synth.delay = 0.3
        speech.speak("Old", speaker: 0, synthesizer: synth, language: "en", speed: 1) { XCTFail("an old line says done") }
        wait(synth.requests.count == 1, "the old line is being made")
        synth.delay = 0
        speech.speak("New", speaker: 1, synthesizer: synth, language: "en", speed: 1) {}
        wait(sound.plays.count >= 1, "the new line plays")
        Thread.sleep(forTimeInterval: 0.5)
        XCTAssertEqual(sound.plays.count, 1)
    }

    func testANewLineEndsTheFallbacksLineStillSpeaking() {
        let (speech, synth, sound, phone) = make()
        synth.result = .failure(TinyVocaFailure.silence)
        phone.speaksUntilHalted = true
        say(speech, synth, "One") {}
        wait(phone.lines == ["One"], "the phone speaks the first")
        synth.result = .success([0.1])
        say(speech, synth, "Two") {}
        wait(sound.plays.count == 1, "the second plays")
        XCTAssertEqual(phone.haltCount, 1)
    }
}
