import CryptoKit
import Foundation
import Testing
@testable import InfinitaryKit

/// The captain's choice for reading a card aloud with an optional tiny-voca voice: "Phone default with optional model
/// swap in", English only with Apple's voice for other languages, the phone's voice until ready and on any failure
/// (FORK-718's spec). The speech engines themselves are `TinyVocaSpeechTests`' and the journey's.
struct TinyVocaVoiceTests {
    // MARK: Which voice speaks

    @Test func theSavedChoiceIsThePhonesOwnVoiceUntilOneIsPicked() {
        let defaults = UserDefaults(suiteName: "tiny-voca-voice-\(UUID().uuidString)")!
        #expect(CardVoiceChoice.saved(defaults) == .phone)
        defaults.set("tinyVocaM2", forKey: CardVoiceChoice.key)
        #expect(CardVoiceChoice.saved(defaults) == .tinyVocaM2)
        defaults.set("something a later build wrote", forKey: CardVoiceChoice.key)
        #expect(CardVoiceChoice.saved(defaults) == .phone)
    }

    @Test func theFemaleAndMaleVoicesAreTheModelsFirstAndSecondSpeaker() {
        #expect(CardVoiceChoice.tinyVocaF2.speaker == 0)
        #expect(CardVoiceChoice.tinyVocaM2.speaker == 1)
        #expect(CardVoiceChoice.phone.speaker == nil)
    }

    @Test func tinyVocaSpeaksAnEnglishLineOnceReady() {
        #expect(CardVoiceChoice.tinyVocaF2.engine(language: "en", ready: true) == .tinyVoca(speaker: 0))
        #expect(CardVoiceChoice.tinyVocaM2.engine(language: "en-GB", ready: true) == .tinyVoca(speaker: 1))
        #expect(CardVoiceChoice.tinyVocaM2.engine(language: "en_AU", ready: true) == .tinyVoca(speaker: 1))
    }

    @Test func thePhonesVoiceSpeaksWhateverTinyVocaCannot() {
        #expect(CardVoiceChoice.phone.engine(language: "en", ready: true) == .phone)
        #expect(CardVoiceChoice.tinyVocaF2.engine(language: "en", ready: false) == .phone)
        #expect(CardVoiceChoice.tinyVocaF2.engine(language: "fr", ready: true) == .phone)
        #expect(CardVoiceChoice.tinyVocaF2.engine(language: "zh-Hans", ready: true) == .phone)
        #expect(CardVoiceChoice.tinyVocaF2.engine(language: nil, ready: true) == .phone)
        // "enm" is Middle English, not English.
        #expect(CardVoiceChoice.tinyVocaF2.engine(language: "enm", ready: true) == .phone)
    }

    // MARK: What tiny-voca is given to say

    @Test func aGreekLetterIsSpokenAsItsName() {
        #expect(CardSpokenText.forTinyVoca("Infinitary α build") == "Infinitary alpha build")
        #expect(CardSpokenText.forTinyVoca("α and β") == "alpha and beta")
        #expect(CardSpokenText.forTinyVoca("Infinitary α") == "Infinitary alpha")
    }

    @Test func readAloudIsSpelledSoItIsSaidInThePresentTense() {
        #expect(CardSpokenText.forTinyVoca("Resume iPhone read-aloud") == "Resume iPhone reed aloud")
        #expect(CardSpokenText.forTinyVoca("Read aloud on") == "Reed aloud on")
    }

    @Test func otherWordsAreLeftAlone() {
        let line = "I read a card aloud, and the thread said Hello, world."
        #expect(CardSpokenText.forTinyVoca(line) == line)
        #expect(CardSpokenText.forTinyVoca("  two   spaces\nand a break ") == "two spaces and a break")
    }

    // MARK: The downloaded file

    private func scratch() throws -> URL {
        let folder = FileManager.default.temporaryDirectory.appending(path: "tiny-voca-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    /// The archive `scripts/tiny-voca-package.mjs` writes: the magic, the index's length, the index, the bytes.
    private func archive(_ files: [(String, String)]) -> Data {
        let index = try! JSONSerialization.data(withJSONObject: files.map { ["path": $0.0, "size": $0.1.utf8.count] as [String: Any] })
        var length = UInt32(index.count).littleEndian
        var out = Data("INFTVOC1".utf8)
        out.append(Data(bytes: &length, count: 4))
        out.append(index)
        for (_, contents) in files { out.append(Data(contents.utf8)) }
        return out
    }

    @Test func anArchiveUnpacksToItsFilesAndFolders() throws {
        let folder = try scratch(), file = folder.appending(path: "in.bin"), out = folder.appending(path: "out")
        defer { try? FileManager.default.removeItem(at: folder) }
        try archive([("phonemizer.bin", "TVPH data"), ("Encoder.mlpackage/Data/model.mlmodel", "weights")]).write(to: file)
        try TinyVocaPackage.extract(file, to: out)
        #expect(try String(contentsOf: out.appending(path: "phonemizer.bin"), encoding: .utf8) == "TVPH data")
        #expect(try String(contentsOf: out.appending(path: "Encoder.mlpackage/Data/model.mlmodel"), encoding: .utf8) == "weights")
    }

    @Test func aPathThatLeavesTheFolderIsRefusedBeforeAnythingIsWritten() throws {
        let folder = try scratch(), file = folder.appending(path: "in.bin"), out = folder.appending(path: "out")
        defer { try? FileManager.default.removeItem(at: folder) }
        try archive([("fine.txt", "ok"), ("../escaped.txt", "bad")]).write(to: file)
        #expect(throws: TinyVocaPackage.Failure.unsafePath("../escaped.txt")) { try TinyVocaPackage.extract(file, to: out) }
        #expect(!FileManager.default.fileExists(atPath: folder.appending(path: "escaped.txt").path))
        #expect(!FileManager.default.fileExists(atPath: out.appending(path: "fine.txt").path))
    }

    @Test func aFileThatIsNotAnArchiveOrIsCutShortIsRefused() throws {
        let folder = try scratch()
        defer { try? FileManager.default.removeItem(at: folder) }
        let notOne = folder.appending(path: "a.bin"), cut = folder.appending(path: "b.bin")
        try Data("<html>Not Found</html>".utf8).write(to: notOne)
        #expect(throws: TinyVocaPackage.Failure.notAnArchive) { try TinyVocaPackage.extract(notOne, to: folder.appending(path: "x")) }
        try archive([("a.txt", "twelve bytes")]).dropLast(5).write(to: cut)
        #expect(throws: TinyVocaPackage.Failure.truncated) { try TinyVocaPackage.extract(cut, to: folder.appending(path: "y")) }
    }

    @Test func aDownloadMustMatchTheSizeAndChecksumPublished() throws {
        let folder = try scratch(), file = folder.appending(path: "d.bin")
        defer { try? FileManager.default.removeItem(at: folder) }
        let bytes = Data("the published file".utf8)
        try bytes.write(to: file)
        let sha = SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
        let url = URL(string: "https://example.invalid/v.bin")!
        try TinyVocaPackage.verify(file, against: .init(url: url, bytes: Int64(bytes.count), sha256: sha))
        #expect(throws: TinyVocaPackage.Failure.wrongSize) { try TinyVocaPackage.verify(file, against: .init(url: url, bytes: 3, sha256: sha)) }
        #expect(throws: TinyVocaPackage.Failure.wrongChecksum) {
            try TinyVocaPackage.verify(file, against: .init(url: url, bytes: Int64(bytes.count), sha256: String(repeating: "0", count: 64)))
        }
    }

    // MARK: The sound AVAudioPlayer plays

    @Test func aLinesSamplesAreA16BitMonoWaveFileAtTheModelsRate() {
        let wave = TinyVocaWave.data([0, 1, -1, 2], sampleRate: 24_000)
        #expect(String(decoding: wave.prefix(4), as: UTF8.self) == "RIFF")
        #expect(wave.count == 44 + 8)
        let samples = wave.dropFirst(44).withUnsafeBytes { Array($0.bindMemory(to: Int16.self)) }
        #expect(samples == [0, 32767, -32767, 32767], "full scale, and anything past it clipped")
        #expect(wave.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: 24, as: UInt32.self) } == 24_000)
    }
}
