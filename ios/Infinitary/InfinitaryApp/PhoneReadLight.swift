import InfinitaryKit
import SwiftUI

/// The sentence being said, lit where it stands (docs/ios.md, "The sentence being said"): words the app draws itself are
/// lit here, the card's body lights its own (`CardWebHost.light`), and `PhoneReadFollow` keeps whichever is lit in view.
struct PhoneReadWords: View {
    let words: AttributedString
    let card: String
    let place: CardReadingPlan.Place

    init(_ words: String, card: String, place: CardReadingPlan.Place) { self.init(AttributedString(words), card: card, place: place) }
    init(_ words: AttributedString, card: String, place: CardReadingPlan.Place) { self.words = words; self.card = card; self.place = place }

    var body: some View {
        let light = CardReader.shared.light(card).flatMap { $0.line.place == place ? $0 : nil }
        Self.text(words, lit: light.flatMap(said))
            .overlayPreferenceValue(Text.LayoutKey.self) { layouts in
                if let light {
                    GeometryReader { proxy in
                        PhoneReadMarker(light: light, box: Self.box(layouts, in: proxy))
                    }
                    .allowsHitTesting(false).accessibilityHidden(true)
                }
            }
    }

    /// The sentence among these words. A writer's name is said with more around it ("First mate says"), so it is lit whole.
    private func said(_ light: CardReading.Light) -> Range<AttributedString.Index>? {
        if case .who = light.line.place { return words.startIndex..<words.endIndex }
        let plain = String(words.characters)
        return ReadSentences.range(of: light.sentence, in: light.line.text, shownAs: plain).flatMap { Range(NSRange($0, in: plain), in: words) }
    }

    /// The words with the sentence being said on the tint a `mark` has.
    static func text(_ words: AttributedString, lit range: Range<AttributedString.Index>?) -> Text {
        guard let range, !range.isEmpty else { return Text(words) }
        var lit = AttributedString(words[range])
        lit.swiftUI.backgroundColor = PhoneTheme.accentDim
        let before = Text(AttributedString(words[..<range.lowerBound])), after = Text(AttributedString(words[range.upperBound...]))
        return Text("\(before)\(Text(lit).customAttribute(PhoneReadLit()))\(after)")
    }

    /// Where the lit words are drawn, or the whole text when its layout is not told.
    private static func box(_ layouts: Text.LayoutKey.Value, in proxy: GeometryProxy) -> CGRect {
        var box = CGRect.null
        for layout in layouts {
            let origin = proxy[layout.origin]
            for line in layout.layout {
                for run in line where run[PhoneReadLit.self] != nil {
                    box = box.union(run.typographicBounds.rect.offsetBy(dx: origin.x, dy: origin.y))
                }
            }
        }
        return box.isNull ? CGRect(origin: .zero, size: proxy.size) : box
    }
}

/// Marks the lit run of a text, so its place can be read from the text's layout.
private struct PhoneReadLit: TextAttribute {}

/// A view the size of what is lit, or of the text that holds it, which tells `PhoneReadFollow` where it stands.
struct PhoneReadMarker: UIViewRepresentable {
    let light: CardReading.Light
    /// The lit words in this view's points; nil for the whole view.
    var box: CGRect?
    @Environment(\.phoneReadMoves) private var moves

    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        view.isUserInteractionEnabled = false
        return view
    }

    func updateUIView(_ view: UIView, context: Context) {
        // After the layout under way, which gives the view its place.
        DispatchQueue.main.async { PhoneReadFollow.shared.lit(light, at: box ?? view.bounds, in: view, moves: moves) }
    }
}

extension View {
    /// A choice being said, whole: its button is lit by `PhoneChoiceStyle`.
    func phoneReadPlace(_ light: CardReading.Light?) -> some View {
        background { if let light { PhoneReadMarker(light: light).accessibilityHidden(true) } }
    }
}

/// What a scroller with a resting place of its own, such as a thread's foot, does before a reading moves it. Equal for
/// one scroller, so handing it down redraws nothing.
struct PhoneReadMoves: Equatable {
    let scroller: String
    let leave: @MainActor () -> Void
    static func == (one: Self, other: Self) -> Bool { one.scroller == other.scroller }
}

extension EnvironmentValues {
    @Entry var phoneReadMoves: PhoneReadMoves?
}

/// Keeps the sentence being said in view: the reading's first is brought in, and each next one is while the one before it
/// still shows. Someone who scrolls the sentence being said out of view is left where they are, until it shows again.
@MainActor final class PhoneReadFollow {
    static let shared = PhoneReadFollow()
    /// How long the system's own animated scroll takes. A sentence still on its way there counts as in view.
    private static let scroll: TimeInterval = 0.4

    private var light: CardReading.Light?
    private weak var view: UIView?
    private var box = CGRect.zero
    private var follows = true
    private var arrives = Date.distantPast
    private let animates: @MainActor () -> Bool

    init(animates: @escaping @MainActor () -> Bool = { !UIAccessibility.isReduceMotionEnabled }) { self.animates = animates }

    func began() { light = nil }

    func lit(_ light: CardReading.Light, at box: CGRect, in view: UIView, moves: PhoneReadMoves? = nil) {
        if light == self.light {
            guard view !== self.view || box != self.box else { return }
        } else {
            follows = self.light == nil || Date() < arrives || shows
        }
        self.light = light; self.view = view; self.box = box
        guard follows, let room = view.scrollerRoom() else { return }
        let place = view.convert(box, to: nil), tall = place.height > room.foot - room.top
        // One too tall for the room needs only its first line in view.
        if place.minY >= room.top - 1, tall ? place.minY < room.foot : place.maxY <= room.foot + 1 { return }
        moves?.leave()
        let animated = animates()
        if animated { arrives = Date().addingTimeInterval(Self.scroll) }
        view.reveal(box, in: room, animated: animated)
    }

    /// Whether any of the sentence lit last shows. Words in no scroller always do.
    private var shows: Bool {
        guard let view, view.window != nil else { return false }
        guard let room = view.scrollerRoom() else { return true }
        let place = view.convert(box, to: nil)
        return place.maxY > room.top && place.minY < room.foot
    }
}

/// The scroller a view sits in, and the top and foot, in the window, of the room it shows.
struct PhoneScrollerRoom { let scroller: UIScrollView, top: CGFloat, foot: CGFloat }

extension UIView {
    func enclosingScroller() -> UIScrollView? {
        var parent = superview
        while let view = parent { if let scroller = view as? UIScrollView { return scroller }; parent = view.superview }
        return nil
    }

    /// The room the enclosing scroller shows: inside its insets, such as the bar's, and above the keyboard's last frame on
    /// the screen when one is given.
    func scrollerRoom(keyboard: CGRect? = nil) -> PhoneScrollerRoom? {
        guard let window, let scroller = enclosingScroller() else { return nil }
        let frame = scroller.convert(scroller.bounds, to: window), inset = scroller.adjustedContentInset
        let top = max(frame.minY + inset.top, window.bounds.minY)
        var foot = min(frame.maxY - inset.bottom, window.bounds.maxY)
        if let keyboard {
            let keys = window.convert(keyboard, from: window.screen.coordinateSpace)
            if keys.minY < window.bounds.maxY - 1 { foot = min(foot, keys.minY) }
        }
        return foot > top ? PhoneScrollerRoom(scroller: scroller, top: top, foot: foot) : nil
    }

    /// A place in this view comes to the middle of the room, or to its top when it is taller than the room, within the
    /// content the scroller really holds.
    func reveal(_ place: CGRect, in room: PhoneScrollerRoom, animated: Bool) {
        let box = convert(place, to: nil), scroller = room.scroller, inset = scroller.adjustedContentInset
        let move = box.height <= room.foot - room.top ? box.midY - (room.top + room.foot) / 2 : box.minY - room.top
        let lowest = max(-inset.top, scroller.contentSize.height + inset.bottom - scroller.bounds.height)
        let y = min(max(scroller.contentOffset.y + move, -inset.top), lowest)
        guard abs(y - scroller.contentOffset.y) > 0.5 else { return }
        scroller.setContentOffset(CGPoint(x: scroller.contentOffset.x, y: y), animated: animated)
    }
}
