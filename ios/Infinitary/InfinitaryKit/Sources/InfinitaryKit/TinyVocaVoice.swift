import CryptoKit
import Foundation

/// The voice a card is read in (docs/ios.md, "The tiny-voca voice"): the phone's own, or a downloaded tiny-voca voice.
/// This device's own choice, the phone's own at first.
public enum CardVoiceChoice: String, CaseIterable, Sendable {
    case phone, tinyVocaF2, tinyVocaM2

    /// The `UserDefaults` key Settings writes and the reader reads.
    public static let key = "phone.readVoice"

    public static func saved(_ defaults: UserDefaults = .standard) -> CardVoiceChoice {
        defaults.string(forKey: key).flatMap(CardVoiceChoice.init(rawValue:)) ?? .phone
    }

    /// The model's speaker index (tiny-voca's `Config.speakers`: F2, M2), nil for the phone's own voice.
    public var speaker: Int? {
        switch self {
        case .phone: nil
        case .tinyVocaF2: 0
        case .tinyVocaM2: 1
        }
    }

    public enum Engine: Equatable, Sendable { case phone, tinyVoca(speaker: Int) }

    /// Which engine speaks a line. tiny-voca speaks only English, only once its models are prepared, and a line whose
    /// language the recognizer cannot tell is not taken for English: every other case is the phone's own voice.
    public func engine(language: String?, ready: Bool) -> Engine {
        guard let speaker, ready, let language, Self.isEnglish(language) else { return .phone }
        return .tinyVoca(speaker: speaker)
    }

    static func isEnglish(_ tag: String) -> Bool {
        tag.split(whereSeparator: { $0 == "-" || $0 == "_" }).first?.lowercased() == "en"
    }
}

/// Words a line is rewritten to before tiny-voca says it: its phonemizer reads a Greek letter as nothing and the hyphenated
/// read-aloud in the past tense ("red aloud"); it already says an arrow between words as "to". The phone's own voice needs
/// none of it.
public enum CardSpokenText {
    private static let letters: [Character: String] = [
        "α": "alpha", "β": "beta", "γ": "gamma", "δ": "delta", "ε": "epsilon", "λ": "lambda", "μ": "mu", "π": "pi",
        "σ": "sigma", "τ": "tau", "φ": "phi", "ω": "omega", "Δ": "delta", "Σ": "sigma", "Ω": "omega",
    ]

    public static func forTinyVoca(_ line: String) -> String {
        var spoken = ""
        for character in line {
            if let word = letters[character] {
                spoken += (spoken.last.map { !$0.isWhitespace } ?? false ? " " : "") + word + " "
            } else {
                spoken.append(character)
            }
        }
        // The phonemizer takes "read" before "aloud" for the past tense, so the present tense is spelled as it sounds.
        // i18n-exempt: a regular-expression template, not words
        let present = spoken.replacingOccurrences(of: #"\b([Rr])ead[- ]aloud\b"#, with: "$1eed aloud", options: .regularExpression)
        return present.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }
}

/// The one file a person downloads for the tiny-voca voice: what it is, where it comes from, and how it is unpacked.
public enum TinyVocaPackage {
    /// What `scripts/tiny-voca-package.mjs` prints for the published file; a download that differs is thrown away.
    public struct Release: Equatable, Sendable {
        public let url: URL
        public let bytes: Int64
        public let sha256: String
        public init(url: URL, bytes: Int64, sha256: String) { self.url = url; self.bytes = bytes; self.sha256 = sha256 }
    }

    public enum Failure: Error, Equatable, Sendable {
        case wrongSize, wrongChecksum, notAnArchive, unsafePath(String), truncated
    }

    /// The file's SHA-256 as lowercase hex, read in pieces so the 28 MB file is never held whole.
    public static func sha256(of file: URL) throws -> String {
        let handle = try FileHandle(forReadingFrom: file)
        defer { try? handle.close() }
        var hash = SHA256()
        while let piece = try handle.read(upToCount: 1 << 20), !piece.isEmpty { hash.update(data: piece) }
        return hash.finalize().map { String(format: "%02x", $0) }.joined()
    }

    public static func verify(_ file: URL, against release: Release) throws {
        let size = (try FileManager.default.attributesOfItem(atPath: file.path)[.size] as? NSNumber)?.int64Value
        guard size == release.bytes else { throw Failure.wrongSize }
        guard try sha256(of: file) == release.sha256 else { throw Failure.wrongChecksum }
    }

    private static let magic = Data("INFTVOC1".utf8)

    /// Unpacks the archive into `folder`, which must not hold anything yet. A path that leaves the folder is refused
    /// before anything is written.
    public static func extract(_ archive: URL, to folder: URL) throws {
        let handle = try FileHandle(forReadingFrom: archive)
        defer { try? handle.close() }
        guard try handle.read(upToCount: magic.count) == magic, let sizeBytes = try handle.read(upToCount: 4), sizeBytes.count == 4
        else { throw Failure.notAnArchive }
        let indexSize = Int(sizeBytes.withUnsafeBytes { $0.loadUnaligned(as: UInt32.self).littleEndian })
        guard let json = try handle.read(upToCount: indexSize), json.count == indexSize,
              let entries = try? JSONDecoder().decode([Entry].self, from: json)
        else { throw Failure.notAnArchive }
        let root = folder.standardizedFileURL.path + "/"
        let targets = try entries.map { entry -> URL in
            let target = folder.appending(path: entry.path).standardizedFileURL
            guard entry.size >= 0, !entry.path.isEmpty, !entry.path.hasPrefix("/"), target.path.hasPrefix(root) else { throw Failure.unsafePath(entry.path) }
            return target
        }
        let files = FileManager.default
        try files.createDirectory(at: folder, withIntermediateDirectories: true)
        for (entry, target) in zip(entries, targets) {
            try files.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            files.createFile(atPath: target.path, contents: nil)
            let out = try FileHandle(forWritingTo: target)
            defer { try? out.close() }
            var left = entry.size
            while left > 0 {
                guard let piece = try handle.read(upToCount: min(left, 1 << 20)), !piece.isEmpty else { throw Failure.truncated }
                try out.write(contentsOf: piece)
                left -= piece.count
            }
        }
    }

    private struct Entry: Decodable { let path: String; let size: Int }
}

/// A line's samples as a 16-bit mono WAV file, which `AVAudioPlayer` plays.
public enum TinyVocaWave {
    public static func data(_ samples: [Float], sampleRate: Int) -> Data {
        var out = Data()
        func put<T: FixedWidthInteger>(_ value: T) { withUnsafeBytes(of: value.littleEndian) { out.append(contentsOf: $0) } }
        let bytes = samples.count * 2
        out.append(Data("RIFF".utf8)); put(UInt32(36 + bytes)); out.append(Data("WAVEfmt ".utf8))
        put(UInt32(16)); put(UInt16(1)); put(UInt16(1)); put(UInt32(sampleRate)); put(UInt32(sampleRate * 2)); put(UInt16(2)); put(UInt16(16))
        out.append(Data("data".utf8)); put(UInt32(bytes))
        for sample in samples { put(Int16((max(-1, min(1, sample)) * 32767).rounded())) }
        return out
    }
}
