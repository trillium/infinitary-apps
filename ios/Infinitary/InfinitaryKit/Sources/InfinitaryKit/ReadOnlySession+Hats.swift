import Foundation

/// The computer's Cursorless row (`hats-settings`, docs/hats.md "On the iPhone"): the phone's hats follow it and its
/// Keyboard page saves it. The phone reads it at each welcome, and the computer pushes it whole after every write on
/// any of its screens.
extension ReadOnlySession {
    func readHats() {
        readWordSeparators()
        guard homeKeepsHats, contact == "in-reach" else { return }
        Task { [weak self] in
            guard let value = try? await self?.request(.hats, as: PhoneJSON.self), let self, self.homeKeepsHats else { return }
            self.hats = value
        }
    }

    func heardHats(_ payload: Any?) {
        if let payload, let row = try? PhoneJSON.read(payload) { hats = row }
    }

    /// The phone's Keyboard page saves the whole row, as the computer's own Settings does, and every screen follows it.
    public func setHats(_ row: PhoneJSON) async throws {
        hats = try await request(.hatsSet, args: [try row.foundation], as: PhoneJSON.self)
    }
}
