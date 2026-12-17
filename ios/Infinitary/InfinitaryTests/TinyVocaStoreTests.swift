import CryptoKit
import XCTest
@testable import Infinitary
@testable import InfinitaryKit

/// FORK-718's spec for the downloaded voice: the file is checked against its published checksum before use, a bad or
/// dropped download leaves nothing half-installed, a voice that cannot be prepared is removed so the phone's own voice
/// keeps speaking, and Delete returns the choice to the phone's voice. Preparing the real models is the phone check's.
@MainActor final class TinyVocaStoreTests: XCTestCase {
    private var folder: URL!

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appending(path: "tiny-voca-store-\(UUID().uuidString)", directoryHint: .isDirectory)
        UserDefaults.standard.removeObject(forKey: CardVoiceChoice.key)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: folder)
        UserDefaults.standard.removeObject(forKey: CardVoiceChoice.key)
    }

    /// The archive `scripts/tiny-voca-package.mjs` writes, with one file.
    private func archive() -> Data {
        let index = try! JSONSerialization.data(withJSONObject: [["path": "phonemizer.bin", "size": 4]])
        var length = UInt32(index.count).littleEndian
        var out = Data("INFTVOC1".utf8)
        out.append(Data(bytes: &length, count: 4)); out.append(index); out.append(Data("TVPH".utf8))
        return out
    }

    private func release(for data: Data) -> TinyVocaPackage.Release {
        .init(url: URL(string: "https://example.invalid/v.bin")!, bytes: Int64(data.count),
              sha256: SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined())
    }

    private func download(_ data: Data, as release: TinyVocaPackage.Release) -> TinyVocaStore {
        TinyVocaStore(folder: folder, release: release, script: nil, fetch: { _, _ in
            let file = FileManager.default.temporaryDirectory.appending(path: "download-\(UUID().uuidString).bin")
            try data.write(to: file)
            return file
        })
    }

    private func settle(_ store: TinyVocaStore, until done: (TinyVocaStore.State) -> Bool) async {
        let until = Date().addingTimeInterval(5)
        while !done(store.state), Date() < until { try? await Task.sleep(for: .milliseconds(10)) }
    }

    func testAFileThatIsNotTheOnePublishedIsDiscardedAndLeavesNothingOnThePhone() async {
        let good = archive()
        let store = download(Data(good.reversed()), as: release(for: good))
        store.download()
        await settle(store) { $0 != .downloading(0) && $0 != .preparing }
        XCTAssertEqual(store.state, .failed(.checksum))
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.path))
        XCTAssertNil(TinyVocaStore.engine)
    }

    func testADroppedConnectionIsAFailedDownloadWithNothingLeftBehind() async {
        let store = TinyVocaStore(folder: folder, release: release(for: archive()), script: nil, fetch: { _, _ in throw URLError(.networkConnectionLost) })
        store.download()
        await settle(store) { $0 != .downloading(0) }
        XCTAssertEqual(store.state, .failed(.network))
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.path))
    }

    func testAVoiceThatCannotBePreparedIsRemovedSoThePhonesOwnVoiceKeepsSpeaking() async {
        let good = archive()
        let store = download(good, as: release(for: good))
        store.download()
        await settle(store) { if case .failed = $0 { true } else { false } }
        XCTAssertEqual(store.state, .failed(.prepare))
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.path))
        XCTAssertNil(TinyVocaStore.engine)
    }

    func testTheDownloadsProgressIsShownWhileItRuns() async {
        let good = archive()
        let gate = AsyncStream<Void>.makeStream()
        let store = TinyVocaStore(folder: folder, release: release(for: good), script: nil, fetch: { _, progress in
            progress(0.4)
            for await _ in gate.stream { break }
            throw URLError(.cancelled)
        })
        store.download()
        await settle(store) { $0 == .downloading(0.4) }
        XCTAssertEqual(store.state, .downloading(0.4))
        gate.continuation.yield()
    }

    func testDeleteRemovesTheVoiceAndReturnsTheChoiceToThePhonesOwnVoice() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: folder.appending(path: TinyVocaStore.marker).path, contents: Data("ok".utf8))
        UserDefaults.standard.set(CardVoiceChoice.tinyVocaF2.rawValue, forKey: CardVoiceChoice.key)
        let store = TinyVocaStore(folder: folder, release: release(for: archive()), script: nil)
        XCTAssertEqual(store.state, .ready)
        store.delete()
        XCTAssertEqual(store.state, .absent)
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.path))
        XCTAssertEqual(CardVoiceChoice.saved(), .phone)
    }

    func testAVoiceInstalledOnAnEarlierRunIsReadyWithoutDownloadingAgain() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: folder.appending(path: TinyVocaStore.marker).path, contents: Data("ok".utf8))
        XCTAssertEqual(TinyVocaStore(folder: folder, release: release(for: archive()), script: nil).state, .ready)
        XCTAssertEqual(TinyVocaStore(folder: folder.appending(path: "none"), release: release(for: archive()), script: nil).state, .absent)
    }

    func testCancelEndsTheDownloadWithTheChoiceBackOnThePhonesOwnVoiceSoItDoesNotStartAgain() async {
        let gate = AsyncStream<Void>.makeStream()
        let store = TinyVocaStore(folder: folder, release: release(for: archive()), script: nil, fetch: { _, progress in
            progress(0.2)
            for await _ in gate.stream { break }
            throw URLError(.cancelled)
        })
        UserDefaults.standard.set(CardVoiceChoice.tinyVocaF2.rawValue, forKey: CardVoiceChoice.key)
        store.download()
        await settle(store) { $0 == .downloading(0.2) }
        store.cancel()
        gate.continuation.yield()
        await settle(store) { $0 == .absent }
        XCTAssertEqual(store.state, .absent)
        XCTAssertEqual(CardVoiceChoice.saved(), .phone)
    }

    func testAFailedLoadLeavesDownloadWorkingAgain() async throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: folder.appending(path: TinyVocaStore.marker).path, contents: Data("ok".utf8))
        let good = archive()
        let store = TinyVocaStore(folder: folder, release: release(for: good), script: nil, fetch: { _, _ in
            let file = FileManager.default.temporaryDirectory.appending(path: "download-\(UUID().uuidString).bin")
            try good.write(to: file)
            return file
        })
        store.warm()
        await settle(store) { if case .failed = $0 { true } else { false } }
        XCTAssertEqual(store.state, .failed(.prepare))
        store.download()
        XCTAssertEqual(store.state, .downloading(0), "Download starts after a failed load")
    }

    func testDeleteWhileTheVoiceLoadsLeavesItDeletedNotFailed() async throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: folder.appending(path: TinyVocaStore.marker).path, contents: Data("ok".utf8))
        let store = TinyVocaStore(folder: folder, release: release(for: archive()), script: nil)
        store.warm()
        store.delete()
        try await Task.sleep(for: .milliseconds(200))
        XCTAssertEqual(store.state, .absent)
    }

    func testAVoiceUnpackedButNotYetPreparedIsKeptToPrepareAtTheNextLaunch() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: folder.appending(path: TinyVocaStore.unpacked).path, contents: Data("ok".utf8))
        XCTAssertEqual(TinyVocaStore(folder: folder, release: release(for: archive()), script: nil).state, .ready)
    }

    func testAVoiceNotYetPreparedShowsGettingReadyNotInstalledWhileItLoads() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: folder.appending(path: TinyVocaStore.unpacked).path, contents: Data("ok".utf8))
        let store = TinyVocaStore(folder: folder, release: release(for: archive()), script: nil)
        store.warm()
        XCTAssertEqual(store.state, .preparing)
    }

    func testAPreparedVoiceStaysInstalledWhileItLoadsAgain() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: folder.appending(path: TinyVocaStore.marker).path, contents: Data("ok".utf8))
        let store = TinyVocaStore(folder: folder, release: release(for: archive()), script: nil)
        store.warm()
        XCTAssertEqual(store.state, .ready)
    }

    func testFilesOfAnUnfinishedDownloadAreRemovedAtTheNextLaunch() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: folder.appending(path: "phonemizer.bin").path, contents: Data("x".utf8))
        XCTAssertEqual(TinyVocaStore(folder: folder, release: release(for: archive()), script: nil).state, .absent)
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.path))
    }
}
