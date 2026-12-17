@preconcurrency import AVFoundation
import Foundation
import InfinitaryKit
import os

/// Plays samples. Stopping one that plays never calls its `done`.
protocol TinyVocaSound: AnyObject, Sendable {
    func play(_ samples: [Float], sampleRate: Double, done: @escaping @Sendable () -> Void)
    func stop()
}

/// The tiny-voca voice behind `CardSpeech` (docs/ios.md, "The tiny-voca voice"). A line that cannot be made, for any
/// reason, is spoken by `fallback` instead, so a reading never stalls on this voice. `halt` ends only this voice's own
/// line; the router halts the fallback with it.
final class TinyVocaSpeech: CardSpeech, @unchecked Sendable {
    static let sampleRate = 24_000.0

    private let synthesizer: TinyVocaSynthesizing
    private let sound: TinyVocaSound
    private let fallback: CardSpeech
    private let speaker: Int
    /// The work queue: phonemes and Core ML take a moment, and the screen keeps answering meanwhile.
    /// One for both speakers: the phonemizer's script engine takes one caller at a time.
    private static let queue = DispatchQueue(label: "infinitary.tiny-voca", qos: .userInitiated)
    private var queue: DispatchQueue { Self.queue }
    /// A new one for each line spoken or stop, so a line made or played late after either is let go. Written on the
    /// caller's thread, so a stop takes effect while the queue is still busy making the line it ends.
    private let turn = OSAllocatedUnfairLock(initialState: 0)

    init(speaker: Int, synthesizer: TinyVocaSynthesizing, sound: TinyVocaSound, fallback: CardSpeech) {
        self.speaker = speaker; self.synthesizer = synthesizer; self.sound = sound; self.fallback = fallback
    }

    func speak(_ line: String, language: String?, speed: Double, done: @escaping @Sendable () -> Void) {
        let mine = turn.withLock { $0 += 1; return $0 }
        sound.stop()
        queue.async { [self] in
            let turn = self.turn
            let current: @Sendable () -> Bool = { turn.withLock { $0 } == mine }
            guard current() else { return }
            let samples: [Float]
            do {
                samples = try synthesizer.samples(for: CardSpokenText.forTinyVoca(line), speaker: speaker, speed: Float(speed))
                guard !samples.isEmpty else { throw TinyVocaFailure.silence }
            } catch {
                if current() { fallback.speak(line, language: language, speed: speed, done: done) }
                return
            }
            guard current() else { return }
            sound.play(samples, sampleRate: Self.sampleRate) { if current() { done() } }
        }
    }

    func halt() {
        turn.withLock { $0 += 1 }
        sound.stop()
    }
}
