import Foundation

/// A file the person chose for an ask to keep a secret (docs/secrets.md, "Answering with a file"): read where it
/// lies, sent once with the card's pass, and removed only after the computer answers that it holds its values.
/// Nothing here keeps, shows or logs the bytes.
public enum PhoneSecretFile {
    public enum Outcome: Equatable, Sendable {
        /// The computer holds the values. `removed` says whether the original went; a removed iCloud Drive file
        /// stays in its Recently Deleted for 30 days.
        case taken(removed: Bool, fromICloud: Bool)
        case refused(String)
    }

    /// Asked before the removal: a file that is gone no longer answers.
    public static func isInICloud(_ url: URL) -> Bool {
        (try? url.resourceValues(forKeys: [.isUbiquitousItemKey]))?.isUbiquitousItem == true
    }

    struct TooLarge: Error {}

    /// A coordinated read off the main thread: a file another provider holds, as iCloud Drive's, is brought down
    /// first, which can take a while.
    static func read(_ url: URL) async throws -> Data {
        try await Task.detached {
            var failure: NSError?
            var result: Result<Data, Error> = .failure(CocoaError(.fileReadUnknown))
            NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &failure) { at in
                result = Result {
                    let size = try at.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                    guard size <= PhoneContract.secretFileMaxBytes else { throw TooLarge() }
                    return try Data(contentsOf: at)
                }
            }
            if let failure { throw failure }
            return try result.get()
        }.value
    }

    static func remove(_ url: URL) async -> Bool {
        await Task.detached {
            var failure: NSError?
            var removed = false
            NSFileCoordinator().coordinate(writingItemAt: url, options: .forDeleting, error: &failure) { at in
                removed = (try? FileManager.default.removeItem(at: at)) != nil
            }
            return removed
        }.value
    }
}

/// The computer's answer to a file (`inf:secrets:keep-file`): taken, or the words saying why not.
struct PhoneSecretFileTaken: Decodable, Sendable { let taken: Bool; let words: String? }

extension PhoneSecretAsk {
    /// Sends the chosen file's bytes with the pass, then removes the original once the computer holds its values.
    /// Any other answer, or none, leaves the file where it is.
    @MainActor public func send(_ url: URL, home: some SecretsKeeping,
                                isInICloud: (URL) -> Bool = PhoneSecretFile.isInICloud) async throws -> PhoneSecretFile.Outcome {
        // The picker lends the file where it lies; access ends once it is read and removed.
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let fromICloud = isInICloud(url)
        let bytes: Data
        do { bytes = try await PhoneSecretFile.read(url) }
        catch is PhoneSecretFile.TooLarge { return .refused(PhoneMessages.secretsAskDropTooLarge()) }
        catch { return .refused(PhoneMessages.phoneSecretsAskFileUnread()) }
        let answer = try await home.request(.secretKeepFile, args: [[
            "pass": pass, "name": url.lastPathComponent, "bytes": bytes.base64EncodedString(),
        ]], as: PhoneSecretFileTaken.self)
        guard answer.taken else {
            return .refused(answer.words ?? PhoneMessages.phoneSecretsRefusedUnknown(computer: home.computerName))
        }
        return .taken(removed: await PhoneSecretFile.remove(url), fromICloud: fromICloud)
    }
}
