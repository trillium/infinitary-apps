import Foundation

/// What the phone shows the captain, as the computer's `inf:view:front` takes it (docs/devices.md, "What is in front of
/// the captain"): the entry on screen, whether the app is in front, whether someone is there, and the last touch.
public struct PhoneFrontReport: Equatable, Sendable {
    public enum Shows: Equatable, Sendable {
        case card(id: String, lifecycle: String?, offer: String?)
        case pastCard(id: String)
        case task(id: String, tab: String)
        case conversation
        case panel(id: String, card: String?)
        case nothing
    }

    public var shows: Shows
    public var inFront: Bool
    /// Nil where the phone cannot tell, as while the app is not active.
    public var here: Bool?
    /// The last touch, in milliseconds since the epoch.
    public var touchedAt: Int?

    public init(shows: Shows, inFront: Bool, here: Bool?, touchedAt: Int?) {
        self.shows = shows; self.inFront = inFront; self.here = here; self.touchedAt = touchedAt
    }

    /// The request's one argument, in the shape of `frontReportSchema` (src/shared/viewFront.ts).
    public var argument: [String: Any] {
        var shown: [String: Any]
        switch shows {
        case .card(let id, let lifecycle, let offer):
            shown = ["kind": "card", "cardId": id]
            if let lifecycle { shown["lifecycleId"] = lifecycle }
            if let offer { shown["offerId"] = offer }
        case .pastCard(let id): shown = ["kind": "past-card", "cardId": id]
        case .task(let id, let tab): shown = ["kind": "task", "taskId": id, "tab": tab]
        case .conversation: shown = ["kind": "conversation"]
        case .panel(let id, let card):
            shown = ["kind": "panel", "panel": id]
            if let card { shown["cardId"] = card }
        case .nothing: shown = ["kind": "nothing"]
        }
        return [
            "shows": shown, "inFront": inFront, "here": here.map { $0 as Any } ?? NSNull(),
            "touchedAt": touchedAt.map { $0 as Any } ?? NSNull(), "via": "window",
        ]
    }
}

/// Decides which reports go: one that changes anything but the touch at once, a touch alone at most once in
/// `touchEvery` seconds, and never the same twice, so a moving finger sends a few a minute. A connection that came back
/// sends the newest again, since the computer drops a phone's row when its last connection goes.
public struct PhoneFrontOutbox: Sendable {
    public static let touchEvery: TimeInterval = 10
    private var sent: PhoneFrontReport?
    private var sentAt: Date?
    /// Seconds from the last take until a touch it held back may go; nil when nothing waits.
    public private(set) var touchDue: TimeInterval?

    public init() {}

    /// The argument to send for `report` now, or nil when the computer already has it.
    public mutating func take(_ report: PhoneFrontReport, now: Date) -> [String: Any]? {
        touchDue = nil
        if let sent, let sentAt {
            var rest = report; rest.touchedAt = sent.touchedAt
            if rest == sent {
                guard report.touchedAt != sent.touchedAt else { return nil }
                let waited = now.timeIntervalSince(sentAt)
                guard waited >= Self.touchEvery else { touchDue = Self.touchEvery - waited; return nil }
            }
        }
        sent = report; sentAt = now
        return report.argument
    }

    /// The computer did not take the last report: the next one goes whole.
    public mutating func failed() { sent = nil; sentAt = nil; touchDue = nil }

    /// A connection came back: the computer holds no row of this phone.
    public mutating func reconnected() { failed() }
}
