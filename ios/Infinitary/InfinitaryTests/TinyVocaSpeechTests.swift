import XCTest
@testable import Infinitary
@testable import InfinitaryKit

/// FORK-718's spec for tiny-voca as an optional read-aloud voice: the phone's own voice speaks any line tiny-voca cannot
/// make, a stop or a newer line lets an old line go, and only the finished line calls `done`. The voice choice's own
/// rules are `TinyVocaVoiceTests`' (InfinitaryKit); the real model is the phone check's. A line also tells the place of each
/// sentence as it is heard, for the captain's ask, "The read aloud should highlight the section being read, sentence per
/// sentence".
final class TinyVocaSpeechTests: XCTestCase {
    /// Stands in for the model: the same samples for each sentence it was asked for, or a failure.
    final class Synth: TinyVocaSynthesizing, @unchecked Sendable {
        let lock = NSLock()
        private var asked: [(sentences: [String], speaker: Int, speed: Float)] = []
        var result: Result<[Float], Error> = .success([0.1, 0.2, 0.3])
        var delay: TimeInterval = 0
        var requests: [(sentences: [String], speaker: Int, speed: Float)] { lock.withLock { asked } }
        func line(of sentences: [String], speaker: Int, speed: Float) throws -> TinyVocaLine {
            lock.withLock { asked.append((sentences, speaker, speed)) }
            if delay > 0 { Thread.sleep(forTimeInterval: delay) }
            let samples = try result.get()
            return TinyVocaLine(samples: sentences.flatMap { _ in samples }, starts: sentences.indices.map { $0 * samples.count })
        }
    }

    /// Stands in for the speaker: records what plays, and comes to a sentence or finishes only when told.
    final class Sound: TinyVocaSound, @unchecked Sendable {
        let lock = NSLock()
        private var played: [Int] = []
        private var finish: [@Sendable (Bool) -> Void] = []
        private var begin: [@Sendable (Int) -> Void] = []
        private var stops: [Bool] = []
        var failsToPlay = false
        var plays: [Int] { lock.withLock { played } }
        /// Each stop, true when it also gave the sound session back.
        var stopped: [Bool] { lock.withLock { stops } }
        func play(_ line: TinyVocaLine, sampleRate: Double, reached: @escaping @Sendable (Int) -> Void, done: @escaping @Sendable (Bool) -> Void) {
            if lock.withLock({ failsToPlay }) { done(false); return }
            lock.withLock { played.append(line.samples.count); finish.append(done); begin.append(reached) }
        }
        /// The line played at this place in the order comes to one of its sentences.
        func line(_ line: Int, comesTo sentence: Int) { lock.withLock { begin[line] }(sentence) }
        func stop(releasingSession: Bool) { lock.withLock { stops.append(releasingSession) } }
        func endAll() { let all = lock.withLock { let all = finish; finish = []; return all }; all.forEach { $0(true) } }
    }

    /// Stands in for the phone's own voice.
    final class Phone: CardSpeech, @unchecked Sendable {
        let lock = NSLock()
        private var spoken: [String] = []
        var lines: [String] { lock.withLock { spoken } }
        private var begin: (@Sendable (Int) -> Void)?
        func comes(to place: Int) { lock.withLock { begin }?(place) }
        func speak(_ line: String, language: String?, speed: Double, reached: @escaping @Sendable (Int) -> Void,
                   done: @escaping @Sendable () -> Void) {
            lock.withLock { spoken.append(line); begin = reached }
            if !lock.withLock({ speaksUntilHalted }) { done() }
        }
        /// A line that goes on speaking, so the next one finds it still there.
        var speaksUntilHalted = false
        private var halts = 0
        var haltCount: Int { lock.withLock { halts } }
        func halt() { lock.withLock { halts += 1 } }
    }

    /// The places a line told, in the order it told them.
    final class Places: @unchecked Sendable {
        private let lock = NSLock()
        private var told: [Int] = []
        var all: [Int] { lock.withLock { told } }
        func tell(_ place: Int) { lock.withLock { told.append(place) } }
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
                     reached: @escaping @Sendable (Int) -> Void = { _ in }, done: @escaping @Sendable () -> Void) {
        speech.speak(line, speaker: speaker, synthesizer: synth, language: "en", speed: speed, reached: reached, done: done)
    }

    func testALineIsMadeInTheChosenVoiceAtTheStripsSpeedAndSaysDoneWhenPlayed() {
        let (speech, synth, sound, phone) = make()
        let done = expectation(description: "done")
        say(speech, synth, "Infinitary α", speaker: 1, speed: 1.5) { done.fulfill() }
        wait(sound.plays == [3], "the made samples play")
        XCTAssertEqual(synth.requests.map(\.sentences), [["Infinitary alpha"]])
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
        say(speech, synth, "Old", speaker: 0) { XCTFail("an old line says done") }
        wait(synth.requests.count == 1, "the old line is being made")
        synth.delay = 0
        say(speech, synth, "New", speaker: 1) {}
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

    // MARK: Each sentence's place in the line

    /// "α" is said as "alpha", so a sentence's place must be the line's own, not the said words'.
    private let moved = "The α footer moved. Nothing else did."

    func testEachSentenceTellsItsPlaceInTheLineAsItIsHeard() {
        let (speech, synth, sound, _) = make()
        let places = Places()
        say(speech, synth, moved, reached: places.tell) {}
        wait(sound.plays == [6], "both sentences play as one line")
        XCTAssertEqual(synth.requests.map(\.sentences), [["The alpha footer moved.", "Nothing else did."]])
        XCTAssertEqual(places.all, [], "nothing is told before it is heard")
        sound.line(0, comesTo: 0)
        XCTAssertEqual(places.all, [0])
        sound.line(0, comesTo: 1)
        XCTAssertEqual(places.all, [0, 20])
    }

    func testALineThePhonesOwnVoiceTakesOverTellsItsPlacesToo() {
        let (speech, synth, _, phone) = make()
        synth.result = .failure(TinyVocaFailure.silence)
        phone.speaksUntilHalted = true
        let places = Places()
        say(speech, synth, moved, reached: places.tell) {}
        wait(phone.lines == [moved], "the phone speaks the line")
        phone.comes(to: 20)
        XCTAssertEqual(places.all, [20])
    }

    func testASentenceOfALineAlreadyReplacedOrStoppedIsNotTold() {
        let (speech, synth, sound, _) = make()
        let places = Places()
        say(speech, synth, moved, reached: places.tell) {}
        wait(sound.plays.count == 1, "the first plays")
        say(speech, synth, "Merge it?", reached: places.tell) {}
        wait(sound.plays.count == 2, "the second plays")
        sound.line(0, comesTo: 1)
        XCTAssertEqual(places.all, [])
        speech.halt(releasingSession: true)
        sound.line(1, comesTo: 0)
        XCTAssertEqual(places.all, [])
    }
}
