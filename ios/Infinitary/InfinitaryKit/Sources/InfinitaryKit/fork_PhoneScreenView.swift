import Foundation

/// How this screen views the card Home shows in front (docs/screens.md, "How a screen views its card"): whether it is
/// maximized, and what it opened over the whole screen.
public struct PhoneCardView: Equatable, Sendable {
    public struct Open: Equatable, Sendable {
        /// One of the home's `SCREEN_MEDIA`.
        public let kind: String
        /// A picture's or diagram's number in the card's body, and how many the body has.
        public let number: Int?
        public let of: Int?
        public init(kind: String, number: Int? = nil, of: Int? = nil) {
            self.kind = kind; self.number = number; self.of = of
        }
    }
    public let maximized: Bool
    public let open: Open?
    public init(maximized: Bool, open: Open?) { self.maximized = maximized; self.open = open }

    var said: PhoneJSON {
        let opened: PhoneJSON = open.map { open in
            var fields: [String: PhoneJSON] = ["kind": .string(open.kind)]
            if let number = open.number, let of = open.of { fields["number"] = .number(Double(number)); fields["of"] = .number(Double(of)) }
            return .object(fields)
        } ?? .null
        return .object(["maximized": .bool(maximized), "open": opened])
    }
}

/// How far down the front card is, as the window reads it (`placeOf`, src/renderer/src/app/fork_screenPlace.ts): the
/// view's edges as fractions of everything the card's scroller holds, in hundredths.
public struct PhoneCardPlaceRead: Equatable, Sendable {
    public let top: Double
    public let bottom: Double
    public let atEnd: Bool

    /// `top` points down a scroller that shows `height` of `total`; a bounce past an end reads as that end.
    public init(top: Double, height: Double, total: Double) {
        let room = total - height
        guard total > 0, room > 1 else { self.top = 0; bottom = 1; atEnd = true; return }
        let at = min(room, max(0, top))
        self.top = Self.hundredths(at / total); bottom = Self.hundredths((at + height) / total)
        atEnd = room - at <= 2
    }
    private static func hundredths(_ value: Double) -> Double { (value * 100).rounded() / 100 }

    var said: PhoneJSON { .object(["top": .number(top), "bottom": .number(bottom), "at_end": .bool(atEnd)]) }
}

/// A point a program scrolls the front card to: a fraction of everything it holds, its top or its end.
public enum PhoneCardPoint: Equatable, Sendable {
    case fraction(Double), top, end

    /// How many points down the scroller the view's top edge goes, within the `room` it can scroll of its `total`.
    public func down(total: Double, room: Double) -> Double {
        switch self {
        case .top: 0
        case .end: max(0, room)
        case .fraction(let fraction): min(max(0, room), max(0, fraction * total))
        }
    }
}

/// How a program asks this screen to view the card it shows; what it left out is nil and stays as it is.
public struct PhoneCardViewAsk: Equatable, Sendable {
    public enum Picture: Equatable, Sendable { case close, open(Int) }
    /// Which ask it is, so the same words asked again are taken again.
    public let seq: Int
    public let card: String
    public let maximized: Bool?
    public let point: PhoneCardPoint?
    /// The point is gone to at once, not in a glide.
    public let instant: Bool
    public let picture: Picture?

    func met(by view: PhoneCardView) -> Bool {
        let pictured = switch picture {
        case nil: true
        case .close: view.open == nil
        case .open(let number): view.open?.number == number
        }
        return pictured && (maximized == nil || maximized == view.maximized)
    }
}

/// The size a program gave the card it names, for that visit alone.
public struct PhoneAskedSize: Equatable, Sendable {
    public let card: String
    public let maximized: Bool
    public init(card: String, maximized: Bool) { self.card = card; self.maximized = maximized }

    /// What is left of it once the message box is asked for: nothing of a maximized card, which takes the box's room.
    public var leavingMessageBox: PhoneAskedSize? { maximized ? nil : self }
}
