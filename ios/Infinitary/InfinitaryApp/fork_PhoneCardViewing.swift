import InfinitaryKit
import SwiftUI

/// Where the shown card's scroller stands, as a program reads it (docs/screens.md, "How a screen views its card"). The
/// scroller moves on every frame of a drag, so only the place it rests at is observed: a pane that read each one would
/// draw again with every frame.
@MainActor @Observable final class PhoneCardPlace {
    /// The sizes stand beside the place: a card that fits whole reads the same place before it is laid out as after, and
    /// only its sizes say it was.
    struct Scrolled: Equatable {
        let place: PhoneCardPlaceRead
        let total: CGFloat
        let height: CGFloat
        /// The scroller's words without the room its bars take at each end.
        init(_ geometry: ScrollGeometry) {
            let inset = geometry.contentInsets
            total = geometry.contentSize.height.rounded()
            height = (geometry.containerSize.height - inset.top - inset.bottom).rounded()
            place = PhoneCardPlaceRead(top: geometry.contentOffset.y + inset.top, height: height, total: total)
        }
    }
    /// How long the scroller must rest before its place is said: one scroll is one word, as on the window (`SCROLL_SETTLED_MS`).
    static let rest: Duration = .milliseconds(300)

    /// Nil until the scroller first rests, so a card still being laid out never reads as one that fits whole.
    private(set) var rested: PhoneCardPlaceRead?
    @ObservationIgnored private var now: PhoneCardPlaceRead?
    @ObservationIgnored private var resting: Task<Void, Never>?

    func scrolled(_ scrolled: Scrolled) {
        now = scrolled.place
        rest()
    }
    private func rest() {
        resting?.cancel()
        resting = Task { [weak self] in
            guard (try? await Task.sleep(for: Self.rest)) != nil, let self else { return }
            self.resting = nil
            if self.rested != self.now { self.rested = self.now }
        }
    }
    /// Returns once the scroller has rested from now on, and `rested` says where. It counts a rest of its own, since a size
    /// or a cut to a point reaches the scroller only frames after it was asked for.
    func settles() async {
        rest()
        while let resting { await resting.value }
    }
}

/// A program's place on a card's scroller: it glides there, or goes at once, then keeps the place while the card settles
/// at the size that came with the ask, the window's `HOLD_MS` (src/renderer/src/cards/cardMaximize.ts). The place is put
/// again on each frame, not only when SwiftUI reports a new size: on an iPad on its side, a program's restore just after
/// the person's Maximize put the place before the scroller took its restored height, and nothing put it again, so the
/// card stood at the maximized card's end.
@MainActor final class PhoneHeldPlace: NSObject {
    static let holds: CFTimeInterval = 2
    static let glide: CFTimeInterval = 0.35

    private unowned let body: CardBodyView
    private var held: (point: PhoneCardPoint, from: CGFloat, began: CFTimeInterval, glides: Bool)?
    private var ticks: CADisplayLink?
    private var arrival: CheckedContinuation<Void, Never>?

    init(_ body: CardBodyView) { self.body = body }

    /// Goes to `point` and returns once there, or once the person moved the card or the hold ended first.
    func go(to point: PhoneCardPoint, glides: Bool) async {
        arrive()
        await withCheckedContinuation { arrival in
            self.arrival = arrival
            hold(point, glides: glides)
        }
    }

    func hold(_ point: PhoneCardPoint, glides: Bool, now: CFTimeInterval = CACurrentMediaTime()) {
        held = (point, body.enclosingScroller()?.contentOffset.y ?? 0, now, glides)
        guard ticks == nil else { return }
        let ticks = CADisplayLink(target: self, selector: #selector(tick))
        ticks.add(to: .main, forMode: .common)
        self.ticks = ticks
    }
    @objc private func tick(_ ticks: CADisplayLink) { keep(now: ticks.timestamp) }

    /// One frame: the scroller on its way to the place, or back at it at the size it has now, and the hold over once it ran
    /// out. A body not yet in a scroller, such as one whose card is still turning back to its face, waits for a later frame.
    func keep(now: CFTimeInterval) {
        guard let held, now < held.began + Self.holds else { release(); return }
        guard let scroller = body.enclosingScroller() else { return }
        let inset = scroller.adjustedContentInset
        let total = scroller.contentSize.height
        let room = total + inset.top + inset.bottom - scroller.bounds.height
        let to = held.point.down(total: total, room: room) - inset.top
        let gone = held.glides ? min(1, max(0, (now - held.began) / Self.glide)) : 1
        // Smoothstep: it leaves and arrives at rest.
        let y = held.from + (to - held.from) * (gone * gone * (3 - 2 * gone))
        if abs(scroller.contentOffset.y - y) >= 0.5 {
            scroller.setContentOffset(CGPoint(x: scroller.contentOffset.x, y: y), animated: false)
        }
        if gone == 1 { arrive() }
    }

    /// Ends the hold: its time ran out, the body left the window, or the person moved the card, as a press or key ends the
    /// window's. The display link keeps its target until it stops, so the hold stops it here.
    func release() {
        held = nil
        ticks?.invalidate()
        ticks = nil
        arrive()
    }
    private func arrive() {
        let arrived = arrival
        arrival = nil
        arrived?.resume()
    }
}

extension CardWebHost {
    /// What this card opened over the whole screen, as a program reads it (docs/screens.md).
    var open: PhoneCardView.Open? {
        if expansion != nil { return .init(kind: "part") }
        guard let presentation else { return nil }
        switch presentation["type"].text {
        case "demo": return .init(kind: "recording")
        case "log": return .init(kind: "log")
        default:
            let pictures = presentation["pictures"].list
            let picture = pictures.indices.contains(pictureAt) ? pictures[pictureAt] : .null
            return .init(kind: picture["src"].text?.hasPrefix(CardDrawing.prefix) == true ? "diagram" : "picture",
                         number: picture["number"].numeric.map { Int($0) }, of: picture["count"].numeric.map { Int($0) })
        }
    }

    /// A program's picture by its number in the body; false when the body has none of that number. It replaces what stands
    /// open over the card, `closeOver` closing what was opened from outside the body. SwiftUI presents nothing while
    /// something else is up or still leaving, so the picture waits for that to have left; one that something the program
    /// does not close still covers, such as the camera open for a reply, opens nothing, then or later.
    func openPicture(_ number: Int, closeOver: () -> Void) async -> Bool {
        pictureAsks += 1
        let asked = pictureAsks
        guard drawn, failure == nil, let view else { return false }
        let result = try? await view.callAsyncJavaScript("return await window.phoneCard.picture(number)", arguments: ["number": number],
                                                         in: nil, contentWorld: .page)
        guard case .object(var picture)? = try? PhoneJSON.read(result as Any) else { return false }
        guard asked == pictureAsks else { return true }
        picture["type"] = .string("image"); picture["asked"] = .number(Double(asked))
        if expansion == nil, presentation?["type"].text == "image" { presentation = .object(picture); return true }
        closeOpen(); closeOver()
        let turn = pictureAsks
        if await view.uncovered(within: .seconds(2)), turn == pictureAsks { presentation = .object(picture) }
        return true
    }
    /// The card left the front, so a picture still on its way opens over no other card.
    func dropPicture() { pictureAsks += 1 }
    /// Closes what the card has open over the screen, for a program.
    func closeOpen() {
        pictureAsks += 1
        presentation = nil
        closes += 1
    }

    func go(to point: PhoneCardPoint, glides: Bool) async { await (view as? CardBodyView)?.heldPlace.go(to: point, glides: glides) }
    /// The person moved the card, by a finger or by a step the card scrolls for, so its place is theirs again.
    func releasePlace() { (view as? CardBodyView)?.heldPlace.release() }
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
    /// Lets go of a place the pane still owes the card, such as where its last version was read, which would undo a program's.
    let takesPlace: () -> Void
    @Environment(PhoneMessageContext.self) private var messageContext
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private struct Viewed: Equatable { let view: PhoneCardView; let place: PhoneCardPlaceRead }
    private var viewed: Viewed? {
        guard front, host.drawn || host.failure != nil, let rested = place.rested else { return nil }
        return Viewed(view: PhoneCardView(maximized: messageContext.cardMaximized,
                                          open: host.open ?? messageContext.over.values.first.map { .init(kind: $0) }), place: rested)
    }
    private var ask: PhoneCardViewAsk? { viewed != nil && screens.ask?.card == card ? screens.ask : nil }

    func body(content: Content) -> some View {
        content
            .onChange(of: viewed, initial: true) { _, viewed in if front { say(viewed) } }
            .onChange(of: ask, initial: true) { _, ask in
                guard let ask else { return }
                screens.took(ask)
                Task { await follow(ask) }
            }
            .onChange(of: front) { _, front in if !front { host.dropPicture() } }
    }
    private func say(_ viewed: Viewed?) { screens.view(viewed?.view, place: viewed?.place, of: card) }

    private func follow(_ ask: PhoneCardViewAsk) async {
        let closeOver = { messageContext.overCloses += 1 }
        if ask.picture == .close { host.closeOpen(); closeOver() }
        if let maximized = ask.maximized, maximized != messageContext.cardMaximized {
            messageContext.askedSize = PhoneAskedSize(card: card, maximized: maximized)
        }
        if ask.point != nil || ask.picture != nil { showsFace() }
        if let point = ask.point {
            takesPlace()
            await host.go(to: point, glides: !ask.instant && !reduceMotion)
        }
        if ask.maximized != nil || ask.point != nil { await place.settles() }
        var found = true
        if case .open(let number) = ask.picture { found = await host.openPicture(number, closeOver: closeOver) }
        // Said before the ask ends, so its answer carries where the card rests, not where it stood.
        if let viewed { say(viewed) }
        screens.finish(ask, found: found)
    }
}

extension View {
    /// Counts a viewer opened from outside the card's body, such as a picture sent with a reply or a card's file, as open
    /// over the card while `shows`, and closes it as a program asks (the window's `useOpenOver`).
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
