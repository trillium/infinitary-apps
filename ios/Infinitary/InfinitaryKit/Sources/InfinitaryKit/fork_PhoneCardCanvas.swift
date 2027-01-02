import Foundation

/// The fork's rule, the captain: a feature they ask for ships behind a setting that is on in every instance. Open card
/// pictures on the canvas is this device's own switch under Settings → Appearance: on until a person turns it off, saved
/// beside Theme and never sent to the computer. Off, a tap on a picture in a card opens the picture alone.
public enum PhoneCardCanvas {
    public static let key = "phone-card-canvas"
    public static let shipped = true

    public static func saved(in defaults: UserDefaults = .standard) -> Bool {
        defaults.object(forKey: key) as? Bool ?? shipped
    }

    public static func save(_ on: Bool, in defaults: UserDefaults = .standard) {
        defaults.set(on, forKey: key)
    }
}
