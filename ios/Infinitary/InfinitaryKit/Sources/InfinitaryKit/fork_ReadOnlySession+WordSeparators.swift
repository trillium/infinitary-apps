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
    /// What Settings → Keyboard is drawn from, nil until the hats row is read. A computer that keeps no such row gives
    /// null for it; the separators are left out until they are read (fork_phoneSeparators.ts).
    public var keyboardInput: [String: PhoneJSON]? {
        if homeKeepsHats, hats == nil { return nil }
        var input: [String: PhoneJSON] = ["hats": hats ?? .null, "home": .string(mac.name)]
        input["engine"] = wordSeparators.kept ? wordSeparators.row : PhoneJSON.null
        return input
    }

    func readWordSeparators() {
        guard wordSeparators.kept, contact == "in-reach" else { return }
        Task { [weak self] in
            guard let row = try? await self?.request(.cursorlessEngine, as: PhoneJSON.self), let self, self.wordSeparators.kept else { return }
            self.wordSeparators.row = row
        }
    }

    func heardWordSeparators(_ row: PhoneJSON) {
        if wordSeparators.kept { wordSeparators.row = row }
    }

    /// The phone's Keyboard page saves the whole row, as the computer's own Settings does, and every screen follows it.
    func setWordSeparators(_ row: PhoneJSON) async throws {
        wordSeparators.row = try await request(.cursorlessEngineSet, args: [try row.foundation], as: PhoneJSON.self)
    }
}

extension PhoneSettings {
    /// Saves what was typed in the Word separators row, read by the computer's own rule for its field. False when it did
    /// not go through, as while the computer is out of reach.
    public func setSeparators(_ typed: String) async -> Bool {
        guard let row = keyboard?.separators?.row else { return false }
        return await saveKeyboard("hats:separators") { session, words in
            let next = try words?.page("typedSeparators", ["typed": .string(typed), "row": row], as: PhoneJSON.self)
            if let next, next != row { try await session.setWordSeparators(next) }
        }
    }
}

extension PhoneKeyboardPage {
    /// The Word separators row, saved apart from the hats row.
    public struct Separators: Decodable, Sendable, Equatable {
        public let title: String
        public let description: String
        /// The separators with a space between them, as the field shows them.
        public let text: String
        /// The row as the script read it, which a change hands back whole; nil while there is none to change.
        public let row: PhoneJSON?
        /// The words saying to update Infinitary on a computer that keeps no such row.
        public let update: String?
    }
}
