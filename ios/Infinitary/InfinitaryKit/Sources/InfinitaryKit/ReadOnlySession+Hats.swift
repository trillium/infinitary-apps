import Foundation

/// The computer's Cursorless row (`hats-settings`, docs/hats.md "On the iPhone"): the phone's hats follow it and its
/// Keyboard page saves it. The phone reads it at each welcome, and the computer pushes it whole after every write on
/// any of its screens.
extension ReadOnlySession {
    /// What the computer listed in its welcome: a computer that keeps no row leaves nothing of the one before it.
    func welcomeHats(_ changes: [String]) {
        homeKeepsHats = changes.contains(PhoneContract.hatsSettings)
        if !homeKeepsHats { hats = nil }
        wordSeparators.welcomed(by: changes)
    }

    func readHats() {
        readWordSeparators()
        guard homeKeepsHats, contact == "in-reach" else { return }
        Task { [weak self] in
            guard let value = try? await self?.request(.hats, as: PhoneJSON.self), let self, self.homeKeepsHats else { return }
            self.hats = value
        }
    }

    /// Every push the computer sends passes here; only the two Cursorless rows' own are taken.
    func heardHats(_ channel: String?, _ payload: Any?) {
        guard let payload, channel == "inf:settings:hats" || channel == "inf:settings:cursorless-engine",
              let row = try? PhoneJSON.read(payload) else { return }
        if channel == "inf:settings:cursorless-engine" { heardWordSeparators(row) } else if homeKeepsHats { hats = row }
    }

    /// The phone's Keyboard page saves the whole row, as the computer's own Settings does, and every screen follows it.
    public func setHats(_ row: PhoneJSON) async throws {
        hats = try await request(.hatsSet, args: [try row.foundation], as: PhoneJSON.self)
    }
}
