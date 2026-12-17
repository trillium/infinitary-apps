@preconcurrency import AVFoundation
import Foundation

/// Plays a line's samples with the sound session in spoken-audio mode, as the phone's own voice does, on the queue the
/// phone's voice and clips share.
final class TinyVocaPlayer: TinyVocaSound, @unchecked Sendable {
    private let queue = CardSound.Output.queue
    private var engine: AVAudioEngine?
    private var player: AVAudioPlayerNode?

    func play(_ samples: [Float], sampleRate: Double, done: @escaping @Sendable () -> Void) {
        queue.async { [self] in
            teardown()
            let session = AVAudioSession.sharedInstance()
            try? session.setCategory(.playback, mode: .spokenAudio)
            try? session.setActive(true)
            guard let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: sampleRate, channels: 1, interleaved: false),
                  let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count)),
                  let channel = buffer.floatChannelData?[0] else { done(); return }
            samples.withUnsafeBufferPointer { channel.update(from: $0.baseAddress!, count: samples.count) }
            buffer.frameLength = AVAudioFrameCount(samples.count)
            let engine = AVAudioEngine(), player = AVAudioPlayerNode()
            engine.attach(player)
            engine.connect(player, to: engine.mainMixerNode, format: format)
            self.engine = engine; self.player = player
            do { try engine.start() } catch { teardown(); done(); return }
            player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { _ in done() }
            player.play()
        }
    }

    func stop() {
        queue.async { [self] in
            teardown()
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }

    private func teardown() {
        player?.stop()
        engine?.stop()
        player = nil; engine = nil
    }
}
