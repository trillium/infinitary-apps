import CoreML
import Foundation
import InfinitaryKit
import os

/// The downloaded tiny-voca voice on this device (docs/ios.md, "The tiny-voca voice"): the one file, its place on disk,
/// and the prepared engine the reader speaks with. The phone's own voice speaks until `engine` is there.
@MainActor @Observable final class TinyVocaStore {
    static let shared = TinyVocaStore()

    enum State: Equatable {
        case absent
        /// Fraction of the file received, 0 to 1.
        case downloading(Double)
        /// The file is checked and unpacked, and Core ML is compiling and loading the models.
        case preparing
        case ready
        case failed(Why)
    }
    enum Why: Equatable { case network, checksum, storage, prepare }

    /// The published file: built by `scripts/tiny-voca-package.mjs` from tiny-voca-ane's export (Apache-2.0).
    static let release = TinyVocaPackage.Release(
        url: URL(string: "https://github.com/trillium/infinitary-apps/releases/download/tiny-voca-voice-1/tiny-voca-voice-1.bin")!,
        bytes: 27_661_479, sha256: "beb897e248e16f40bd3c29b41b5a098b09151108f8600113e0ce099c00ec389a")

    private(set) var state: State
    @ObservationIgnored private var task: Task<Void, Never>?
    /// A new one for each download, load or delete, so a run that ends after a delete or a newer run publishes nothing.
    @ObservationIgnored private var run = 0
    /// The prepared engine, read from the reading's queues as well as the screen.
    private nonisolated static let prepared = OSAllocatedUnfairLock<TinyVocaEngine?>(initialState: nil)
    private let folder: URL
    private let release: TinyVocaPackage.Release
    private let script: URL?
    private let fetch: @Sendable (URL, @escaping @Sendable (Double) -> Void) async throws -> URL

    /// A made engine, or nil while there is none: the reader asks on every line.
    nonisolated static var engine: TinyVocaEngine? { prepared.withLock { $0 } }

    init(folder: URL = TinyVocaStore.defaultFolder, release: TinyVocaPackage.Release = TinyVocaStore.release,
         script: URL? = Bundle.main.url(forResource: "TinyVocaPhonemizer.generated", withExtension: "js"),
         fetch: @escaping @Sendable (URL, @escaping @Sendable (Double) -> Void) async throws -> URL = TinyVocaDownload.fetch) {
        self.folder = folder; self.release = release; self.script = script; self.fetch = fetch
        let has = { (name: String) in FileManager.default.fileExists(atPath: folder.appending(path: name).path) }
        if has(Self.marker) || has(Self.unpacked) {
            state = .ready
        } else {
            // Files with neither mark are an unfinished download: nothing of it stays on the phone.
            try? FileManager.default.removeItem(at: folder)
            state = .absent
        }
    }

    /// Written once the file is checked and unpacked, so a voice whose preparing was cut short is prepared again the next time
    /// a card is read aloud or the Voice row opens, not downloaded again.
    nonisolated static let unpacked = "unpacked"
    /// Written once Core ML has prepared the models.
    static let marker = "ready"
    static var defaultFolder: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appending(path: "TinyVoca", directoryHint: .isDirectory)
    }

    var isInstalled: Bool { state == .ready }

    // MARK: Download, prepare and delete

    func download() {
        guard task == nil, state == .absent || { if case .failed = state { true } else { false } }() else { return }
        state = .downloading(0)
        run += 1
        let mine = run
        task = Task { await self.fetchAndPrepare(mine) }
    }

    func cancel() {
        task?.cancel()
    }

    /// Loads the models in the background when the saved choice is tiny-voca and the voice is on the phone, so the first
    /// line is not made to wait for Core ML. The phone's own voice speaks until it is done.
    func warm() {
        guard isInstalled, Self.engine == nil, task == nil else { return }
        run += 1
        let mine = run
        // Without the ready mark Core ML has not yet compiled the models, which takes minutes: say so, as the first time does.
        if !FileManager.default.fileExists(atPath: folder.appending(path: Self.marker).path) { state = .preparing }
        task = Task {
            await self.load(mine, failingTo: .prepare)
            if self.run == mine { self.task = nil }
        }
    }

    func delete() {
        task?.cancel(); task = nil
        run += 1
        Self.prepared.withLock { $0 = nil }
        try? FileManager.default.removeItem(at: folder)
        state = .absent
        returnToPhone()
    }

    private func returnToPhone() {
        if CardVoiceChoice.saved() != .phone { UserDefaults.standard.set(CardVoiceChoice.phone.rawValue, forKey: CardVoiceChoice.key) }
    }

    private func fetchAndPrepare(_ mine: Int) async {
        defer { if run == mine { task = nil } }
        var downloaded: URL?
        do {
            downloaded = try await fetch(release.url) { fraction in Task { @MainActor in self.progress(fraction, mine) } }
            try Task.checkCancellation()
            state = .preparing
            let place = folder, expected = release, file = downloaded!
            try await Task.detached {
                try TinyVocaPackage.verify(file, against: expected)
                try? FileManager.default.removeItem(at: place)
                try TinyVocaPackage.extract(file, to: place)
                try Data("ok".utf8).write(to: place.appending(path: Self.unpacked))
            }.value
            downloaded.map { try? FileManager.default.removeItem(at: $0) }
            try Task.checkCancellation()
            await load(mine, failingTo: .prepare)
        } catch {
            downloaded.map { try? FileManager.default.removeItem(at: $0) }
            guard run == mine else { return }
            // A cancelled transfer arrives as the system's own cancelled error, not Swift's.
            if error is CancellationError || (error as? URLError)?.code == .cancelled {
                clear()
                state = .absent
                returnToPhone()
            } else if let error = error as? TinyVocaPackage.Failure {
                clear()
                state = .failed(error == .wrongChecksum || error == .wrongSize ? .checksum : .storage)
            } else {
                clear()
                state = .failed(.network)
            }
        }
    }

    private func progress(_ fraction: Double, _ mine: Int) {
        if run == mine, case .downloading = state { state = .downloading(min(max(fraction, 0), 1)) }
    }

    private func load(_ mine: Int, failingTo why: Why) async {
        guard let script else { fail(why, mine); return }
        if case .ready = state {} else { state = .preparing }
        do {
            let made = try await TinyVocaEngine.prepare(folder: folder, script: script)
            // Deleted or replaced while loading: the folder is gone or not this run's, so nothing is published.
            guard run == mine, !Task.isCancelled else { return }
            Self.prepared.withLock { $0 = made }
            try? "ok".write(to: folder.appending(path: Self.marker), atomically: true, encoding: .utf8)
            var keep = folder
            var values = URLResourceValues(); values.isExcludedFromBackup = true
            try? keep.setResourceValues(values)
            state = .ready
        } catch {
            fail(why, mine)
        }
    }

    private func fail(_ why: Why, _ mine: Int) {
        guard run == mine else { return }
        clear()
        state = .failed(why)
    }

    private func clear() {
        Self.prepared.withLock { $0 = nil }
        try? FileManager.default.removeItem(at: folder)
    }
}

/// The download: one file, to a temporary place, with its progress.
enum TinyVocaDownload {
    static let fetch: @Sendable (URL, @escaping @Sendable (Double) -> Void) async throws -> URL = { url, progress in
        let session = Session(progress: progress)
        return try await session.download(url)
    }

    private final class Session: NSObject, URLSessionDownloadDelegate, @unchecked Sendable {
        private let progress: @Sendable (Double) -> Void
        private var continuation: CheckedContinuation<URL, Error>?

        init(progress: @escaping @Sendable (Double) -> Void) { self.progress = progress }

        func download(_ url: URL) async throws -> URL {
            let session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)
            defer { session.finishTasksAndInvalidate() }
            return try await withTaskCancellationHandler {
                try await withCheckedThrowingContinuation { continuation in
                    self.continuation = continuation
                    session.downloadTask(with: url).resume()
                }
            } onCancel: { session.invalidateAndCancel() }
        }

        func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64,
                        totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
            if totalBytesExpectedToWrite > 0 { progress(Double(totalBytesWritten) / Double(totalBytesExpectedToWrite)) }
        }

        func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
            // The system deletes `location` when this returns, so the file moves first.
            let kept = FileManager.default.temporaryDirectory.appending(path: "tiny-voca-\(UUID().uuidString).bin")
            let status = (downloadTask.response as? HTTPURLResponse)?.statusCode ?? 0
            do {
                guard status == 200 else { throw URLError(.badServerResponse) }
                try FileManager.default.moveItem(at: location, to: kept)
                finish(.success(kept))
            } catch { finish(.failure(error)) }
        }

        func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
            if let error { finish(.failure(error)) }
        }

        private func finish(_ result: Result<URL, Error>) {
            let waiting = continuation
            continuation = nil
            waiting?.resume(with: result)
        }
    }
}

/// Speech for every reading: the phone's own voice or tiny-voca, by the saved choice, the card's language and whether the
/// voice is ready.
final class CardSpeechRouter: CardSpeech, @unchecked Sendable {
    private let phone: CardSpeech
    private let tiny: TinyVocaSpeech
    private let lock = NSLock()
    private var phoneSpoke = false

    init(phone: CardSpeech) {
        self.phone = phone
        tiny = TinyVocaSpeech(sound: TinyVocaPlayer(), fallback: phone)
    }

    func speak(_ line: String, language: String?, speed: Double, reached: @escaping @Sendable (Int) -> Void,
               done: @escaping @Sendable () -> Void) {
        let choice = CardVoiceChoice.saved()
        let engine = TinyVocaStore.engine
        if choice != .phone, engine == nil { Task { @MainActor in TinyVocaStore.shared.warm() } }
        switch choice.engine(language: language, ready: engine != nil) {
        case .phone:
            lock.withLock { phoneSpoke = true }
            // The sound session stays with the reading between lines: only the line's own sound ends.
            tiny.halt(releasingSession: false)
            phone.speak(line, language: language, speed: speed, reached: reached, done: done)
        case .tinyVoca(let speaker):
            if lock.withLock({ let was = phoneSpoke; phoneSpoke = false; return was }) { phone.halt() }
            tiny.speak(line, speaker: speaker, synthesizer: engine!, language: language, speed: speed, reached: reached, done: done)
        }
    }

    func halt() {
        lock.withLock { phoneSpoke = false }
        tiny.halt(releasingSession: true)
        phone.halt()
    }
}
