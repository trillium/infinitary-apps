import Foundation

/// The computer's daily lock (docs/daily-lock.md): the phone shows its cover while `locked`.
public struct PhoneDailyLock: Decodable, Sendable, Equatable {
    public var locked: Bool
    public var confirmed: Bool
    public let day: String
    /// When the next day starts, in milliseconds since 1970: the phone reads again then.
    public let nextChangeAt: Double

    public init(locked: Bool, confirmed: Bool, day: String, nextChangeAt: Double) {
        self.locked = locked; self.confirmed = confirmed; self.day = day; self.nextChangeAt = nextChangeAt
    }
}
