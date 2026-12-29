import Foundation

/// FORK-734 under the fork's rule that a feature the captain asks for sits behind a setting that ships on: More room
/// for cards, this device's own switch under Settings → Appearance, on until the person turns it off, saved beside Theme
/// and never sent to the computer. On, a card on Home's one column puts the pager beside the message box and reading it
/// steps the bars aside (`PhoneMessageContext.besideRow`, `PhoneChrome`), and Swipe to decide's deck shows no card edge
/// above the shown card; off, the pager stays under the card above a whole-width message box, the bars stay while a card
/// is read, and the deck's two edges peek above it again, `peekPt` apart.
public enum PhoneCardsRoom {
    static let key = "phone-cards-room"

    public static func saved(in defaults: UserDefaults = .standard) -> Bool {
        defaults.object(forKey: key) as? Bool ?? true
    }

    public static func save(_ on: Bool, in defaults: UserDefaults = .standard) {
        defaults.set(on, forKey: key)
    }
}
