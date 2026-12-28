import Foundation

/// FORK-1503, the captain: "i want the areas in red to have their size reduced to give more room for the cards. The area
/// in yellow i want it to default to hidden until we swipe up". Under the fork's rule that a feature the captain asks for
/// sits behind a setting that ships on, each half has its own device switch under Settings → Appearance, after More room
/// for cards (`PhoneCardsRoom`): Full-width cards and Top bar hidden on Home. Each is saved on this device only, and off
/// restores the card and the bar as they were. The numbers are the captain's roomier-cards v2 settings.
public enum PhoneRoomier {
    static let fullWidthKey = "phone-full-width-cards"
    static let topBarKey = "phone-top-bar-hidden"

    /// How far a card's text stands in from the screen's edge once the card has no side margin or padding of its own.
    public static let insetPt: Double = 8
    /// The card's buttons, one glass group: its height, the touch area each button keeps, and its distance from the
    /// screen's right edge and from the card's top.
    public static let controlsHeightPt: Double = 33
    public static let touchPt: Double = 44
    public static let controlsInsetPt: Double = 8
    public static let controlsTopPt: Double = 6
    /// The count's pill floats this far above the message box, and is the room the card's content keeps at its foot.
    public static let pillGapPt: Double = 6
    /// The last turn floats above the message box for this long after a reply arrives, as the Mac's reading clock counts.
    public static let lastTurnSeconds: Double = 15

    /// On until a choice is saved. A launch argument such as `-phone-full-width-cards NO` reads back as a string, so the
    /// reading goes through `bool(forKey:)`, which takes it as the journeys mean it.
    private static func saved(_ key: String, in defaults: UserDefaults) -> Bool {
        defaults.object(forKey: key) == nil ? true : defaults.bool(forKey: key)
    }

    public static func fullWidthSaved(in defaults: UserDefaults = .standard) -> Bool {
        saved(fullWidthKey, in: defaults)
    }

    public static func saveFullWidth(_ on: Bool, in defaults: UserDefaults = .standard) {
        defaults.set(on, forKey: fullWidthKey)
    }

    public static func topBarHiddenSaved(in defaults: UserDefaults = .standard) -> Bool {
        saved(topBarKey, in: defaults)
    }

    public static func saveTopBarHidden(_ on: Bool, in defaults: UserDefaults = .standard) {
        defaults.set(on, forKey: topBarKey)
    }

    /// Whether the last turn floats above the message box: while the person types, and for the reading clock after a
    /// reply that arrived while Home was open. Otherwise it is hidden and holds no room.
    public static func lastTurnFloats(typing: Bool, arrived: Bool, faded: Bool) -> Bool {
        typing || (arrived && !faded)
    }
}

/// Home's top bar while Top bar hidden on Home is on: hidden from the start, shown by a pull (the card pulled 8 points
/// past its top, or read back up 24 points: `PhoneBarsRecede.returned`), by a swipe up of 24 points on the count's pill
/// or the message box, or by a key; hidden again by reading down, another card, another tab or the keyboard. With the
/// switch off the bar follows the scroll alone, as FORK-734 made it.
public struct PhoneTopBar: Equatable, Sendable {
    /// How far up a finger sweeps the pill or the message box to show the bar.
    public static let swipePt: Double = 24

    public private(set) var revealed = false

    public init() {}

    public mutating func show() { revealed = true }
    public mutating func hide() { revealed = false }
    public mutating func toggle() { revealed.toggle() }

    /// A drag on the pill or the message box ended `translation` points down the screen from where it began, so up is
    /// below 0. Returns whether it showed the bar.
    @discardableResult
    public mutating func swiped(by translation: Double) -> Bool {
        guard translation <= -Self.swipePt else { return false }
        revealed = true
        return true
    }

    /// The card's scroll after `bars` took its newest reading: reading down hides the bar, a pull shows it.
    public mutating func follow(_ bars: PhoneBarsRecede) {
        if bars.receded { revealed = false } else if bars.returned { revealed = true }
    }

    /// Whether Home's top bar is away. With the switch on it is away until shown; with it off it goes with the scroll.
    public func away(hiddenOnHome: Bool, scrolledAway: Bool) -> Bool {
        hiddenOnHome ? !revealed : scrolledAway
    }
}
