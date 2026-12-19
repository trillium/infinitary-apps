@preconcurrency import AVFoundation
import Foundation
import InfinitaryKit

/// Plays a line's samples through `AVAudioPlayer`, as clips are, with the sound session in spoken-audio mode as the
/// phone's own voice has it, on the queue the phone's voice and clips share. The system carries a player across a change
/// of headphones or speaker; a sound engine of our own would stop and need restarting.
final class TinyVocaPlayer: TinyVocaSound, @unchecked Sendable {
    private let queue = CardSound.Output.queue
    private var player: AVAudioPlayer?
    private var finish: (@Sendable (Bool) -> Void)?
    private lazy var listener = Listener(self)

    func play(_ line: TinyVocaLine, sampleRate: Double, reached: @escaping @Sendable (Int) -> Void, done: @escaping @Sendable (Bool) -> Void) {
        queue.async { [self] in
            teardown()
            let session = AVAudioSession.sharedInstance()
            try? session.setCategory(.playback, mode: .spokenAudio)
            try? session.setActive(true)
            guard let made = try? AVAudioPlayer(data: TinyVocaWave.data(line.samples, sampleRate: Int(sampleRate))), made.play() else {
                done(false); return
            }
            made.delegate = listener
            player = made; finish = done
            follow(made, from: 0, of: line.starts.map { Double($0) / sampleRate }, reached)
        }
    }

    /// Calls `reached` for each sentence once the player's own clock is at its start, so sound that starts late or stalls
    /// carries the sentences with it. On the queue.
    private func follow(_ playing: AVAudioPlayer, from first: Int, of starts: [TimeInterval], _ reached: @escaping @Sendable (Int) -> Void) {
        guard player === playing else { return }
        var next = first
        while next < starts.count, starts[next] <= playing.currentTime { reached(next); next += 1 }
        guard next < starts.count else { return }
        let sentence = next
        queue.asyncAfter(deadline: .now() + max(starts[next] - playing.currentTime, 0.02)) { [self] in
            follow(playing, from: sentence, of: starts, reached)
        }
    }

    func stop(releasingSession: Bool) {
        queue.async { [self] in
            teardown()
            if releasingSession { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
        }
    }

    private func teardown() {
        player?.stop()
        player = nil; finish = nil
    }

    private func end(_ ended: AVAudioPlayer, _ played: Bool) {
        nonisolated(unsafe) let ended = ended
        queue.async { [self] in
            guard player === ended, let done = finish else { return }
            player = nil; finish = nil
            done(played)
        }
    }

    /// The player's delegate, apart from the player so the system's calls are not tied to the main actor.
    private final class Listener: NSObject, AVAudioPlayerDelegate, @unchecked Sendable {
        private unowned let owner: TinyVocaPlayer
        nonisolated init(_ owner: TinyVocaPlayer) { self.owner = owner; super.init() }
        nonisolated func audioPlayerDidFinishPlaying(_ ended: AVAudioPlayer, successfully flag: Bool) { owner.end(ended, flag) }
        nonisolated func audioPlayerDecodeErrorDidOccur(_ ended: AVAudioPlayer, error: Error?) { owner.end(ended, false) }
    }
}
