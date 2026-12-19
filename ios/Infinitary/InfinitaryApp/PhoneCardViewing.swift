import InfinitaryKit
import SwiftUI

/// Where the shown card's scroller stands, as a program reads and sets it (docs/screens.md, "How a screen views its
/// card"). The scroller moves on every frame of a drag, so only the place it rests at is observed: a pane that read each
/// one would draw again with every frame.
@MainActor @Observable final class PhoneCardPlace {
    struct Scrolled: Equatable {
        let place: Double?
        let room: CGFloat
        init(_ geometry: ScrollGeometry) {
            let inset = geometry.contentInsets
            room = (geometry.contentSize.height + inset.top + inset.bottom - geometry.containerSize.height).rounded()
            place = PhoneCardView.place(top: geometry.contentOffset.y + inset.top, room: room)
        }
    }
    /// How long the scroller must rest before its place is said: one scroll is one word.
    static let rest: Duration = .milliseconds(250)
    /// How long a change of size may still move the card's content under a place a program asked for.
    static let hold: Duration = .seconds(2)

    /// Nil until the scroller first rests, so a card still being laid out never reads as one that fits whole.
    private(set) var rested: Scrolled?
    @ObservationIgnored private var now: Scrolled?
    @ObservationIgnored private var resting: Task<Void, Never>?
    @ObservationIgnored private var held: (place: Double, until: ContinuousClock.Instant)?

    func scrolled(_ scrolled: Scrolled, host: CardWebHost) {
        if scrolled.room != now?.room, let held, ContinuousClock.now < held.until { host.scroll(to: held.place) }
        now = scrolled
        resting?.cancel()
        resting = Task { [weak self] in
            try? await Task.sleep(for: Self.rest)
            guard !Task.isCancelled, let self, self.rested != self.now else { return }
            self.rested = self.now
        }
    }

    /// Puts the card at a program's place and keeps it there while the card's content settles, until a finger scrolls it.
    func hold(_ place: Double, host: CardWebHost) {
        held = (place, .now + Self.hold)
        host.scroll(to: place)
    }
    func release() { held = nil }
}

/// The shown card's side of the screens: it says how the card is viewed each time that comes to rest somewhere else, and
/// views it as a program asks, its size first, then its place, then the picture over it.
struct PhoneCardViewed: ViewModifier {
    let card: String
    /// This pane is the computer's open card Home shows, at rest and on screen.
    let front: Bool
    let host: CardWebHost
    let place: PhoneCardPlace
    let screens: PhoneScreens
    /// Turns a card that shows its thread back to its face, which a place and a picture are on.
    let showsFace: () -> Void
    @Environment(PhoneMessageContext.self) private var messageContext

    private var view: PhoneCardView? {
        guard front, host.drawn || host.failure != nil, let rested = place.rested else { return nil }
        return PhoneCardView(maximized: messageContext.cardMaximized, scroll: rested.place,
                             open: host.open ?? messageContext.over.values.first.map { .init(kind: $0) })
    }
    private var ask: PhoneCardViewAsk? { view != nil && screens.ask?.card == card ? screens.ask : nil }

    func body(content: Content) -> some View {
        content
            .onChange(of: view, initial: true) { _, view in if front { screens.view(view, of: card) } }
            .onChange(of: ask, initial: true) { _, ask in if let ask { follow(ask) } }
            .onChange(of: front) { _, front in if !front { host.dropPicture() } }
    }

    private func follow(_ ask: PhoneCardViewAsk) {
        screens.took(ask)
        let closeOver = { messageContext.overCloses += 1 }
        if ask.picture == .close { host.closeOpen(); closeOver() }
        if let maximized = ask.maximized, maximized != messageContext.cardMaximized {
            messageContext.askedSize = PhoneAskedSize(card: card, maximized: maximized)
        }
        if ask.scroll != nil || ask.picture != nil { showsFace() }
        if let scroll = ask.scroll { place.hold(scroll, host: host) }
        if case .open(let number) = ask.picture { Task { await host.openPicture(number, closeOver: closeOver) } }
    }
}

extension View {
    /// Counts a viewer opened from outside the card's body, such as a picture sent with a reply or a card's file, as open
    /// over the card while `shows`, and closes it as a program asks (the Mac's `useOpenOver`).
    func phoneOverCard(_ kind: String, shows: Bool, close: @escaping () -> Void) -> some View {
        modifier(PhoneOverCard(kind: kind, shows: shows, close: close))
    }
}

private struct PhoneOverCard: ViewModifier {
    let kind: String
    let shows: Bool
    let close: () -> Void
    @Environment(PhoneMessageContext.self) private var messageContext: PhoneMessageContext?
    @State private var viewer = UUID()

    func body(content: Content) -> some View {
        content
            // From its first drawing too: a viewer already open then never changes to open.
            .onChange(of: shows, initial: true) { _, shows in messageContext?.over[viewer] = shows ? kind : nil }
            .onChange(of: messageContext?.overCloses) { close() }
            .onDisappear { messageContext?.over[viewer] = nil }
    }
}

extension UIViewController {
    /// A sheet, a cover or a system viewer stands over this screen, presented here or by a child, or is still leaving it.
    var isCovered: Bool { presentedViewController != nil || children.contains { $0.isCovered } }
}

extension UIView {
    /// How often a covered view looks again: UIKit tells a viewer's leaving to its presenter alone, and SwiftUI's Quick
    /// Look passes it to no one.
    private static let looking: Duration = .milliseconds(50)

    /// In a window with nothing over it. A full-screen viewer takes the views under it out of the window altogether.
    private var standsClear: Bool { window?.rootViewController.map { !$0.isCovered } ?? false }

    /// Waits until nothing covers this view; false when something still does after `patience`.
    func uncovered(within patience: Duration) async -> Bool {
        let until = ContinuousClock.now + patience
        while !standsClear {
            guard ContinuousClock.now < until, (try? await Task.sleep(for: Self.looking)) != nil else { return false }
        }
        return true
    }
}
