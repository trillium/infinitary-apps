import Foundation

/// FORK-734, the captain: on an iPhone, scrolling a card down "should take away the top bar" and the arrows and message
/// box under the card, and "scrolling up should ... swipe everything back", so the card uses as much of the screen as it
/// can. This reads the shown card's scroller and says whether those bars stand back.
///
/// Only the person's own drag or its fling moves the bars. Taking the bars away gives the scroller their room, which moves
/// its offset as it grows, and bringing them back shrinks it again; so any reading whose scroller, room or extent differs
/// from the last one only starts the count again, which keeps the bars from flickering as the room they leave changes.
public struct PhoneBarsRecede: Equatable, Sendable {
    public struct Reading: Equatable, Sendable {
        /// Which scroller read this, such as the face's body or the thread on the card's back.
        public var scroller: String
        /// How far the content is scrolled from its top, 0 at rest, below 0 while pulled past the top.
        public var offset: Double
        /// The furthest the content scrolls: its height, insets included, less the scroller's own.
        public var limit: Double
        /// The scroller's own height.
        public var room: Double
        /// The person's finger moves the content, or the fling it left does.
        public var byPerson: Bool

        public init(scroller: String, offset: Double, limit: Double, room: Double, byPerson: Bool) {
            self.scroller = scroller
            self.offset = offset
            self.limit = limit
            self.room = room
            self.byPerson = byPerson
        }
    }

    /// How far the person scrolls one way before the bars go or come back, so a finger resting on the card never moves
    /// them.
    public static let travelPt: Double = 24
    /// How far past the card's top a pull brings the bars back, for a card scrolled to its top or one that fits whole.
    public static let pullPt: Double = 8

    public private(set) var receded = false
    /// The newest reading was the person pulling the card down past its top or reading back up the travel: what shows
    /// Home's top bar while it starts hidden (`PhoneTopBar`). It holds for that reading only.
    public private(set) var returned = false
    private var last: Reading?
    /// The content's travel since the person last changed direction: above 0 reading further down, below 0 back up.
    private var travel: Double = 0

    public init() {}

    /// Takes the scroller's newest reading and returns whether the bars stand back.
    @discardableResult
    public mutating func read(_ reading: Reading) -> Bool {
        defer { last = reading }
        returned = false
        if reading.byPerson && reading.offset < -Self.pullPt {
            receded = false
            returned = true
            travel = 0
            return receded
        }
        guard reading.byPerson, let last, last.scroller == reading.scroller, last.limit == reading.limit,
              last.room == reading.room else {
            travel = 0
            return receded
        }
        // A bounce past either end springs back by itself, so it counts only as far as the content's own ends.
        let moved = Self.within(reading) - Self.within(last)
        guard moved != 0 else { return receded }
        travel = (moved > 0) == (travel > 0) || travel == 0 ? travel + moved : moved
        if travel >= Self.travelPt { receded = true } else if travel <= -Self.travelPt { receded = false; returned = true }
        return receded
    }

    /// Brings the bars back and starts the count again, such as when another card shows or the person starts typing.
    public mutating func bringBack() {
        receded = false
        travel = 0
        last = nil
    }

    private static func within(_ reading: Reading) -> Double {
        min(max(reading.offset, 0), max(reading.limit, 0))
    }
}

/// FORK-734 under the fork's rule that a feature the captain asks for sits behind a setting that ships on: More room
/// for cards, this device's own switch under Settings → Appearance, on until the person turns it off, saved beside Theme
/// and never sent to the computer. On, the bars recede (`PhoneBarsRecede`) and Swipe to decide's deck shows no card edge
/// above the shown card; off, the bars stay and the deck's two edges peek above it again, `peekPt` apart.
public enum PhoneCardsRoom {
    static let key = "phone-cards-room"

    public static func saved(in defaults: UserDefaults = .standard) -> Bool {
        defaults.object(forKey: key) as? Bool ?? true
    }

    public static func save(_ on: Bool, in defaults: UserDefaults = .standard) {
        defaults.set(on, forKey: key)
    }
}
