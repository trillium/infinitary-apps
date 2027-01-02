import Foundation

/// This device's own Cursorless row (docs/hats.md, "On the iPhone"): the phone's hats follow it and its Keyboard page
/// saves it here. It is never sent to the computer, whose row its own Settings keeps.
enum PhoneOwnHats {
    static let key = "phone-hats"

    static func saved(in defaults: UserDefaults = .standard) -> PhoneJSON? {
        defaults.data(forKey: key).flatMap { try? JSONDecoder().decode(PhoneJSON.self, from: $0) }
    }

    static func save(_ row: PhoneJSON, in defaults: UserDefaults = .standard) {
        defaults.set(try? JSONEncoder().encode(row), forKey: key)
    }
}

extension ReadOnlySession {
    /// A device with no row of its own starts from the computer's, once, so its hats stay as they were before it kept
    /// one. It reads no later change there.
    func readHats() {
        guard hats == nil, homeKeepsHats, contact == "in-reach" else { return }
        Task { [weak self] in
            guard let row = try? await self?.request(.hats, as: PhoneJSON.self), case .object = row,
                  let self, self.hats == nil else { return }
            self.keepHats(row)
        }
    }

    /// Saves this device's row whole, in or out of the computer's reach.
    public func keepHats(_ row: PhoneJSON) {
        hats = row
        PhoneOwnHats.save(row, in: hatsKept)
    }
}
