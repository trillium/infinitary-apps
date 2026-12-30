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

    func makeUIView(context: Context) -> PhoneReadMark {
        let mark = PhoneReadMark()
        mark.isUserInteractionEnabled = false
        return mark
    }

    func updateUIView(_ mark: PhoneReadMark, context: Context) {
        mark.stands = { view in PhoneReadFollow.shared.lit(light, at: box ?? view.bounds, in: view, moves: moves) }
    }
}

/// The marker's own view, which says where it stands once it has a place on the screen. SwiftUI updates a view before it
/// puts it in the window, at times well before, so a place read right after the update can be none, and nothing reads it
/// again: the sentence stays off the screen.
final class PhoneReadMark: UIView {
    var stands: ((UIView) -> Void)? { didSet { setNeedsLayout() } }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil { setNeedsLayout() }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        // After the layout under way, which a scroll asked for inside it would be lost to.
        DispatchQueue.main.async { [weak self] in
            guard let self, window != nil else { return }
            stands?(self)
        }
    }
}

/// A choice's style, and its light while a reading says it: the whole button is lit by `PhoneChoiceStyle`, and its marker
/// tells `PhoneReadFollow` where it stands. The light is read here, not in the card's choice row: read there, the light
/// and its marker grew a Debug build's stack frame for each choice by about a kilobyte.
struct PhoneChoiceLight: ViewModifier {
    let kind: PhoneChoiceStyle.Kind
    let chosen: Bool
    let armed: Bool
    let programPress: Bool
    let card: PhoneCard
    let choice: PhoneJSON

    func body(content: Content) -> some View {
        // A light names a choice by its place among the choices in the order the reading said them.
        let light = CardReader.shared.light(card.id).flatMap { light -> CardReading.Light? in
            guard case .choice(let at) = light.line.place else { return nil }
            let order = PhoneSwipeDecision.footerOrder(of: card)
            return order.indices.contains(at) && order[at]["id"] == choice["id"] ? light : nil
        }
        return content.buttonStyle(PhoneChoiceStyle(kind, chosen: chosen, armed: armed, programPress: programPress, lit: light != nil))
            .background { if let light { PhoneReadMarker(light: light).accessibilityHidden(true) } }
    }
}

extension View {
    /// `PhoneChoiceLight` for a choice of the card's row. The row calls this, not `.modifier(_:)`: with that call in place
    /// of the row's `.buttonStyle(_:)`, a Debug build's frame for each choice stayed above main's.
    func phoneChoiceLight(_ kind: PhoneChoiceStyle.Kind, chosen: Bool, armed: Bool, programPress: Bool, card: PhoneCard, choice: PhoneJSON) -> some View {
        modifier(PhoneChoiceLight(kind: kind, chosen: chosen, armed: armed, programPress: programPress, card: card, choice: choice))
    }
}

/// What a scroller with a resting place of its own, such as a thread's foot, does before a reading moves it, and whether
/// it was resting there. Equal for one scroller, so handing it down redraws nothing.
struct PhoneReadMoves: Equatable {
    let scroller: String
    let leave: @MainActor () -> Bool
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
    /// The scroller of the words lit last, none for words outside one, and where in its content they stood. Each title,
    /// message and choice lights through a view of its own, which has left the screen by the time the next one is lit.
    private weak var scroller: UIScrollView?
    private var stood = CGRect.zero
    private var follows = true
    private var arrives = Date.distantPast
    private let animates: @MainActor () -> Bool

    init(animates: @escaping @MainActor () -> Bool = { !UIAccessibility.isReduceMotionEnabled }) { self.animates = animates }

    func began() { light = nil }

    func lit(_ light: CardReading.Light, at box: CGRect, in view: UIView, moves: PhoneReadMoves? = nil) {
        guard view.window != nil else { return }
        if light == self.light {
            guard view !== self.view || box != self.box else { return }
            // The lit words tell where they stand again each time their view is updated, so someone who has scrolled them
            // away since is left there too: on an iPhone, a thread dragged away from the message being read went back to it.
            follows = follows && (Date() < arrives || shows)
        } else {
            follows = self.light == nil || Date() < arrives || shows
        }
        self.light = light; self.view = view; self.box = box
        scroller = view.enclosingScroller()
        if let scroller { stood = view.convert(box, to: scroller) }
        guard follows, let room = scroller?.room() else { return }
        // A drag goes on from wherever the content stands, so a move made under the finger undoes the drag: on an iPhone,
        // a thread dragged away from the message being read went back to it while that message still showed in part.
        if room.scroller.isDragging || room.scroller.isDecelerating { return }
        let place = view.convert(box, to: nil), tall = place.height > room.foot - room.top
        // One too tall for the room needs only its first line in view.
        if place.minY >= room.top - 1, tall ? place.minY < room.foot : place.maxY <= room.foot + 1 { return }
        // The first frames of an animated scroll are still at a thread's foot, which would take the thread back there.
        let rested = moves?.leave() ?? false, animated = !rested && animates()
        if animated { arrives = Date().addingTimeInterval(Self.scroll) }
        view.reveal(box, in: room, animated: animated)
    }

    /// Whether any of the sentence lit last shows. Words outside a scroller always do, and a scroller that has left the
    /// screen, such as a thread's once its card is turned back, took with it wherever someone had scrolled it.
    private var shows: Bool {
        guard let scroller, let room = scroller.room() else { return true }
        let here = view.flatMap { $0.window == nil ? nil : $0.convert(box, to: scroller) }
        let place = scroller.convert(here ?? stood, to: nil)
        return place.maxY > room.top && place.minY < room.foot
    }
}

/// A scroller, and the top and foot, in the window, of the room it shows.
struct PhoneScrollerRoom { let scroller: UIScrollView, top: CGFloat, foot: CGFloat }

extension UIView {
    func enclosingScroller() -> UIScrollView? {
        var parent = superview
        while let view = parent { if let scroller = view as? UIScrollView { return scroller }; parent = view.superview }
        return nil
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

extension UIScrollView {
    /// The room it shows: inside its insets, such as the bar's, and above the keyboard's last frame on the screen when one
    /// is given.
    func room(keyboard: CGRect? = nil) -> PhoneScrollerRoom? {
        guard let window else { return nil }
        let frame = convert(bounds, to: window), inset = adjustedContentInset
        let top = max(frame.minY + inset.top, window.bounds.minY)
        var foot = min(frame.maxY - inset.bottom, window.bounds.maxY)
        if let keyboard {
            let keys = window.convert(keyboard, from: window.screen.coordinateSpace)
            if keys.minY < window.bounds.maxY - 1 { foot = min(foot, keys.minY) }
        }
        return foot > top ? PhoneScrollerRoom(scroller: self, top: top, foot: foot) : nil
    }
}
