import Foundation

/// The computer's Word separators row (`cursorless-engine-settings`, docs/hats.md "On the iPhone"), a row of its own
/// beside the hats row, as this phone knows it.
public struct PhoneWordSeparators: Sendable, Equatable {
    /// Whether the computer keeps the row, and so answers for it.
    public internal(set) var kept = false
    /// The row as it came; nil until it is read and while the computer keeps none, where words split as VS Code's do.
    public internal(set) var row: PhoneJSON?

    /// What the computer listed in its welcome: a computer that keeps no row leaves nothing of the one before it.
    mutating func welcomed(by changes: [String]) {
        kept = changes.contains(PhoneContract.cursorlessEngineSettings)
        if !kept { row = nil }
    }
}

extension ReadOnlySession {
    func readWordSeparators() {
        guard wordSeparators.kept, contact == "in-reach" else { return }
        Task { [weak self] in
            guard let row = try? await self?.request(.cursorlessEngine, as: PhoneJSON.self), let self, self.wordSeparators.kept else { return }
            self.wordSeparators.row = row
        }
    }

    func heardWordSeparators(_ payload: Any?) {
        if wordSeparators.kept, let payload, let row = try? PhoneJSON.read(payload) { wordSeparators.row = row }
    }

    /// The phone's Keyboard page saves the whole row, as the computer's own Settings does, and every screen follows it.
    func setWordSeparators(_ row: PhoneJSON) async throws {
        wordSeparators.row = try await request(.cursorlessEngineSet, args: [try row.foundation], as: PhoneJSON.self)
    }
}
