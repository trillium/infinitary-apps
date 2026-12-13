import Foundation
import Observation

/// What this phone or iPad says to its computer about the card Home shows in front, and what a program the captain
/// allowed asks of it (docs/screens.md): the computer names this screen by an id kept on this device, brings a card to
/// its front, and has a program's press drawn on the button before the card leaves. A computer whose welcome does not
/// list `screens` hears nothing of it.
@MainActor @Observable public final class PhoneScreens {
    /// The button a program pressed on each card, drawn pressed while the card shows (design skill Button, "A program's
    /// press"); the others on that card wait until it ends.
    public private(set) var presses: [String: String] = [:]
    /// This screen's own id, as the computer lists it.
    @ObservationIgnored public let screen: String
    @ObservationIgnored private var shown: Shown?
    /// What the computer last took from this connection; nil after a welcome, when its word went with the old one.
    @ObservationIgnored private var sent: Shown?
    @ObservationIgnored private let send: @MainActor (PhoneJSON) async throws -> Void
    @ObservationIgnored private let canSend: @MainActor () -> Bool

    private struct Shown: Equatable { let card: String?; let visible: Bool }

    static let screenKey = "infinitary.screenId"

    /// `send` says what the screen shows to the computer, and `canSend` says whether it takes it now.
    public init(screen: String, send: @escaping @MainActor (PhoneJSON) async throws -> Void,
                canSend: @escaping @MainActor () -> Bool) {
        self.screen = screen; self.send = send; self.canSend = canSend
    }

    /// The id this device's screen keeps from its first start, so a program that named it reaches it again after the
    /// app restarts.
    public static func savedScreen(_ defaults: UserDefaults = .standard) -> String {
        if let kept = defaults.string(forKey: screenKey), !kept.isEmpty, kept.count <= 64 { return kept }
        let made = "phone-\(UUID().uuidString.lowercased())"
        defaults.set(made, forKey: screenKey)
        return made
    }

    /// The open card Home shows in front, nil when it shows none, and whether the app is in the foreground, each time
    /// either changes.
    public func show(card: String?, visible: Bool) {
        shown = Shown(card: card, visible: visible)
        say()
    }

    /// The connection reached a computer, or it now takes changes: it hears what the screen shows again. A press's
    /// release sent while the link was down is never sent again, so no press stays drawn past a welcome.
    public func welcome() {
        presses = [:]
        sent = nil
        say()
    }

    /// A program's `inf:screens:show` frame: a press or its end is drawn on every screen that shows the card, and the
    /// card to bring to the front is returned when the frame names this screen.
    public func heard(_ frame: PhoneJSON) -> String? {
        guard let card = frame["card"].text else { return nil }
        if let press = frame["press"].text { presses[card] = press }
        if let release = frame["release"].text, presses[card] == release { presses[card] = nil }
        return frame["screen"].text == screen ? card : nil
    }

    /// The computer's open cards: a press on a card that left goes with it.
    public func cards(_ open: Set<String>) {
        for card in presses.keys where !open.contains(card) { presses[card] = nil }
    }

    private func say() {
        guard let shown, shown != sent, canSend() else { return }
        sent = shown
        var payload: [String: PhoneJSON] = ["screen": .string(screen), "visible": .bool(shown.visible)]
        payload["card"] = shown.card.map(PhoneJSON.string) ?? .null
        Task { [weak self] in
            do { try await self?.send(.object(payload)) }
            // A word the computer did not take is said again at the next change or welcome.
            catch { if self?.sent == shown { self?.sent = nil } }
        }
    }
}
