import Foundation
import Observation

/// What this phone or iPad says to its computer about the card Home shows in front, and what a program the captain
/// allowed asks of it (docs/screens.md): the computer names this screen by an id kept on this device, brings a card to
/// its front, sizes, scrolls or opens a picture of it, and has a program's press drawn on the button before the card
/// leaves. A computer whose welcome does not list `screens` hears nothing of it.
@MainActor @Observable public final class PhoneScreens {
    /// The button a program pressed on each card, drawn pressed while the card shows (design skill Button, "A program's
    /// press"); the others on that card wait until it ends.
    public private(set) var presses: [String: String] = [:]
    /// How a program asked the shown card to be viewed, until its pane takes the ask.
    public private(set) var ask: PhoneCardViewAsk?
    /// The last ask a pane finished, and whether the card had the picture it named.
    @ObservationIgnored private(set) var finished: (seq: Int, found: Bool)?
    /// This screen's own id, as the computer lists it.
    @ObservationIgnored public let screen: String
    @ObservationIgnored private var asks = 0
    @ObservationIgnored private var front: Front?
    @ObservationIgnored private var viewed: Viewed?
    /// What the computer last took from this connection; nil after a welcome, when its word went with the old one.
    @ObservationIgnored private var sent: Shown?
    @ObservationIgnored private let send: @MainActor (PhoneJSON) async throws -> Void
    @ObservationIgnored private let canSend: @MainActor () -> Bool
    @ObservationIgnored private let takes: @MainActor () -> Takes

    /// What the computer's welcome says it reads of a report beside the card: `screen-moves` and `screen-view`. It refuses
    /// a field it does not list.
    public struct Takes: Equatable, Sendable {
        public let place: Bool
        public let view: Bool
        public init(place: Bool, view: Bool) { self.place = place; self.view = view }
    }
    private struct Front: Equatable { let card: String?; let visible: Bool }
    private struct Viewed: Equatable { let card: String; let view: PhoneCardView; let place: PhoneCardPlaceRead }
    private struct Shown: Equatable { let front: Front; let takes: Takes; let view: PhoneCardView?; let place: PhoneCardPlaceRead? }

    static let screenKey = "infinitary.screenId"

    /// `send` says what the screen shows to the computer, `canSend` whether it takes it now, and `takes` what it reads of
    /// how the card is viewed.
    public init(screen: String, send: @escaping @MainActor (PhoneJSON) async throws -> Void,
                canSend: @escaping @MainActor () -> Bool, takes: @escaping @MainActor () -> Takes) {
        self.screen = screen; self.send = send; self.canSend = canSend; self.takes = takes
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
        // An ask its card left before taking never moves that card later.
        if let ask, front?.card == ask.card, card != ask.card { self.ask = nil }
        front = Front(card: card, visible: visible)
        say()
    }

    /// The open card Home shows in front now.
    var shownCard: String? { front?.card }
    /// How the front card is viewed, nil until its pane has drawn it at rest.
    var shownView: PhoneCardView? { viewed?.card == front?.card ? viewed?.view : nil }
    var shownPlace: PhoneCardPlaceRead? { viewed?.card == front?.card ? viewed?.place : nil }

    /// How the pane that shows `card` views it and how far down it is, nil until it is drawn at rest, each time that changes.
    public func view(_ view: PhoneCardView?, place: PhoneCardPlaceRead?, of card: String) {
        viewed = if let view, let place { Viewed(card: card, view: view, place: place) } else { nil }
        say()
    }

    /// Asks the pane that shows `card`, or will, to view it this way; a later ask replaces one not yet taken.
    func guide(_ card: String, maximized: Bool? = nil, point: PhoneCardPoint? = nil, instant: Bool = false,
               picture: PhoneCardViewAsk.Picture? = nil) -> PhoneCardViewAsk {
        asks += 1
        let asked = PhoneCardViewAsk(seq: asks, card: card, maximized: maximized, point: point, instant: instant, picture: picture)
        ask = asked
        return asked
    }
    /// The pane takes the ask and starts on it, or the one who asked gives it up.
    public func took(_ taken: PhoneCardViewAsk) { if ask?.seq == taken.seq { ask = nil } }
    /// The pane did what the ask said; `found` is false when the card has no picture of the number it named.
    public func finish(_ done: PhoneCardViewAsk, found: Bool) {
        if done.seq > finished?.seq ?? 0 { finished = (done.seq, found) }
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
        guard let front, canSend() else { return }
        let takes = takes()
        let shown = Shown(front: front, takes: takes, view: takes.view ? shownView : nil, place: takes.place ? shownPlace : nil)
        guard shown != sent else { return }
        sent = shown
        var payload: [String: PhoneJSON] = ["screen": .string(screen), "visible": .bool(front.visible)]
        payload["card"] = front.card.map(PhoneJSON.string) ?? .null
        if let place = shown.place { payload["place"] = place.said }
        if takes.view { payload["view"] = shown.view?.said ?? .null }
        Task { [weak self] in
            do { try await self?.send(.object(payload)) }
            // A word the computer did not take is said again at the next change or welcome.
            catch { if self?.sent == shown { self?.sent = nil } }
        }
    }
}
