import Foundation
import InfinitaryKit

/// Plays a line. One stopped or replaced never calls its `done`, nor `reached` again.
protocol TinyVocaSound: AnyObject, Sendable {
    /// Plays the line and calls `done(true)` when it has played whole; `done(false)` when it could not be played. On the
    /// way it calls `reached` with each sentence's place in the line's order as that sentence begins.
    func play(_ line: TinyVocaLine, sampleRate: Double, reached: @escaping @Sendable (Int) -> Void, done: @escaping @Sendable (Bool) -> Void)
    /// Ends what plays. `releasingSession` also gives the sound session back, which only a real stop does: a line
    /// replaced by the next keeps it, so music the reading interrupted is not told to resume between lines.
    func stop(releasingSession: Bool)
}

/// The tiny-voca voice for `CardSpeechRouter` (docs/ios.md, "The tiny-voca voice"). A line that cannot be made or played,
/// for any reason, is spoken by `fallback` instead, so a reading never stalls on this voice. One turn for both speakers
/// and every engine: a new line or a stop lets any older line go, and the turn is checked in the same step that hands a
/// line to the sound or the fallback, so a stop cannot land between the check and the hand-off.
final class TinyVocaSpeech: @unchecked Sendable {
    static let sampleRate = 24_000.0

    private let sound: TinyVocaSound
    private let fallback: CardSpeech
    /// The work queue: phonemes and Core ML take a moment, and the screen keeps answering meanwhile.
    /// One for both speakers: the phonemizer's script engine takes one caller at a time.
    private static let queue = DispatchQueue(label: "infinitary.tiny-voca", qos: .userInitiated)
    /// Recursive because the fallback may call `done` on the caller's own thread, and `done` speaks the next line.
    private let lock = NSRecursiveLock()
    private var turn = 0
    private var fallbackSpeaking = false

    init(sound: TinyVocaSound, fallback: CardSpeech) {
        self.sound = sound; self.fallback = fallback
    }

    func speak(_ line: String, speaker: Int, synthesizer: TinyVocaSynthesizing, language: String?, speed: Double,
               reached: @escaping @Sendable (Int) -> Void, done: @escaping @Sendable () -> Void) {
        let (mine, fellBack) = lock.withLock { turn += 1; let was = fallbackSpeaking; fallbackSpeaking = false; return (turn, was) }
        if fellBack { fallback.halt() }
        sound.stop(releasingSession: false)
        Self.queue.async { [self] in
            guard lock.withLock({ turn == mine }) else { return }
            let sentences = ReadSentences.ranges(in: line), units = Array(line.utf16)
            let made: TinyVocaLine
            do {
                // Each sentence is made on its own, so where it begins in the sound is known, not guessed.
                made = try synthesizer.line(of: sentences.map { CardSpokenText.forTinyVoca(String(decoding: units[$0], as: UTF16.self)) },
                                            speaker: speaker, speed: Float(speed))
                guard !made.samples.isEmpty else { throw TinyVocaFailure.silence }
            } catch {
                speakByFallback(line, language, speed, mine, reached, done)
                return
            }
            lock.withLock {
                guard turn == mine else { return }
                sound.play(made, sampleRate: Self.sampleRate) { [self] sentence in
                    if sentences.indices.contains(sentence), lock.withLock({ turn == mine }) { reached(sentences[sentence].lowerBound) }
                } done: { [self] played in
                    if played { if lock.withLock({ turn == mine }) { done() } } else { speakByFallback(line, language, speed, mine, reached, done) }
                }
            }
        }
    }

    /// Ends this voice's own sound and forgets a fallback line; the router's `halt` ends the fallback's own line. The sound
    /// session is given back when asked.
    func halt(releasingSession: Bool) {
        lock.withLock { turn += 1; fallbackSpeaking = false }
        sound.stop(releasingSession: releasingSession)
    }

    private func speakByFallback(_ line: String, _ language: String?, _ speed: Double, _ mine: Int,
                                 _ reached: @escaping @Sendable (Int) -> Void, _ done: @escaping @Sendable () -> Void) {
        lock.withLock {
            guard turn == mine else { return }
            fallbackSpeaking = true
            fallback.speak(line, language: language, speed: speed, reached: reached) { [self] in
                lock.withLock { if turn == mine { fallbackSpeaking = false } }
                done()
            }
        }
    }
}
