import Foundation
import Observation

/// How this screen views the card Home shows in front (docs/screens.md, "How a screen views its card"): whether it is
/// maximized, how far down it is, from 0 at its top to 1 at its end and nil when it fits whole, and what it opened over
/// the whole screen.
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
    public let scroll: Double?
    public let open: Open?
    public init(maximized: Bool, scroll: Double?, open: Open?) {
        self.maximized = maximized; self.scroll = scroll; self.open = open
    }

    /// The Mac's `scrollPlace`: `top` points down of the `room` a scroller has, in hundredths.
    public static func place(top: Double, room: Double) -> Double? {
        guard room >= 1 else { return nil }
        return (min(1, max(0, top / room)) * 100).rounded() / 100
    }

    var said: PhoneJSON {
        let opened: PhoneJSON = open.map { open in
            var fields: [String: PhoneJSON] = ["kind": .string(open.kind)]
            if let number = open.number, let of = open.of { fields["number"] = .number(Double(number)); fields["of"] = .number(Double(of)) }
            return .object(fields)
        } ?? .null
        return .object(["maximized": .bool(maximized), "scroll": scroll.map(PhoneJSON.number) ?? .null, "open": opened])
    }
}

/// How a program asks this screen to view the card it names; what it left out is nil and stays as it is.
public struct PhoneCardViewAsk: Equatable, Sendable {
    public enum Picture: Equatable, Sendable { case close, open(Int) }
    /// Which ask it is, so the same words asked again are taken again.
    public let seq: Int
    public let card: String
    public let maximized: Bool?
    public let scroll: Double?
    public let picture: Picture?

    init?(seq: Int, card: String, view: PhoneJSON) {
        guard case .object(let fields) = view else { return nil }
        self.seq = seq; self.card = card
        if case .bool(let maximized)? = fields["maximized"] { self.maximized = maximized } else { maximized = nil }
        scroll = fields["scroll"]?.numeric.map { min(1, max(0, $0)) }
        picture = fields["picture"].flatMap { value in
            value == .null ? .close : value.numeric.flatMap(Int.init(exactly:)).map(Picture.open)
        }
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

/// What this phone or iPad says to its computer about the card Home shows in front, and what a program the captain
/// allowed asks of it (docs/screens.md): the computer names this screen by an id kept on this device, brings a card to
/// its front, sizes, scrolls or opens a picture of it, and has a program's press drawn on the button before the card leaves. A computer whose welcome does not
/// list `screens` hears nothing of it.
@MainActor @Observable public final class PhoneScreens {
    /// The button a program pressed on each card, drawn pressed while the card shows (design skill Button, "A program's
    /// press"); the others on that card wait until it ends.
    public private(set) var presses: [String: String] = [:]
    /// This screen's own id, as the computer lists it.
    @ObservationIgnored public let screen: String
    /// How a program asked the shown card to be viewed, until its pane takes the ask; one no pane took in `askPatience`,
    /// the computer's own wait for the answer, is let go, so a card shown later never moves on an old ask.
    public private(set) var ask: PhoneCardViewAsk?
    public static let askPatience: Duration = .seconds(5)
    @ObservationIgnored private var asks = 0
    @ObservationIgnored private var front: Front?
    @ObservationIgnored private var viewed: (card: String, view: PhoneCardView?)?
    /// What the computer last took from this connection; nil after a welcome, when its word went with the old one.
    @ObservationIgnored private var sent: Shown?
    @ObservationIgnored private let send: @MainActor (PhoneJSON) async throws -> Void
    @ObservationIgnored private let canSend: @MainActor () -> Bool
    @ObservationIgnored private let keepsViews: @MainActor () -> Bool

    private struct Front: Equatable { let card: String?; let visible: Bool }
    /// `view` stays nil for a computer that does not list `screen-view`, which refuses the field.
    private struct Shown: Equatable { let front: Front; let view: PhoneCardView? }

    static let screenKey = "infinitary.screenId"

    /// `send` says what the screen shows to the computer, `canSend` whether it takes it now, and `keepsViews` whether it
    /// lists `screen-view` too.
    public init(screen: String, send: @escaping @MainActor (PhoneJSON) async throws -> Void,
                canSend: @escaping @MainActor () -> Bool, keepsViews: @escaping @MainActor () -> Bool) {
        self.screen = screen; self.send = send; self.canSend = canSend; self.keepsViews = keepsViews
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
        if let ask, front?.card == ask.card, card != ask.card { self.ask = nil }
        front = Front(card: card, visible: visible)
        say()
    }

    /// How the pane that shows `card` views it, nil until it is drawn at rest, each time that changes.
    public func view(_ view: PhoneCardView?, of card: String) {
        viewed = (card, view)
        say()
    }

    public func took(_ taken: PhoneCardViewAsk) {
        if ask?.seq == taken.seq { ask = nil }
    }

    /// The connection reached a computer, or it now takes changes: it hears what the screen shows again. A press's
    /// release sent while the link was down is never sent again, so no press stays drawn past a welcome.
    public func welcome() {
        presses = [:]
        sent = nil
        say()
    }

    /// A program's `inf:screens:show` frame: a press or its end is drawn on every screen that shows the card, and the
    /// card to bring to the front is returned when the frame names this screen, its view kept as `ask`.
    public func heard(_ frame: PhoneJSON) -> String? {
        guard let card = frame["card"].text else { return nil }
        if let press = frame["press"].text { presses[card] = press }
        if let release = frame["release"].text, presses[card] == release { presses[card] = nil }
        guard frame["screen"].text == screen else { return nil }
        asks += 1
        ask = PhoneCardViewAsk(seq: asks, card: card, view: frame["view"])
        if let ask {
            Task { [weak self] in
                try? await Task.sleep(for: Self.askPatience)
                self?.took(ask)
            }
        }
        return card
    }

    /// The computer's open cards: a press on a card that left goes with it.
    public func cards(_ open: Set<String>) {
        for card in presses.keys where !open.contains(card) { presses[card] = nil }
    }

    private func say() {
        guard let front, canSend() else { return }
        let views = keepsViews()
        let shown = Shown(front: front, view: views && viewed?.card == front.card ? viewed?.view : nil)
        guard shown != sent else { return }
        sent = shown
        var payload: [String: PhoneJSON] = ["screen": .string(screen), "visible": .bool(front.visible)]
        payload["card"] = front.card.map(PhoneJSON.string) ?? .null
        if views { payload["view"] = shown.view?.said ?? .null }
        Task { [weak self] in
            do { try await self?.send(.object(payload)) }
            // A word the computer did not take is said again at the next change or welcome.
            catch { if self?.sent == shown { self?.sent = nil } }
        }
    }
}
