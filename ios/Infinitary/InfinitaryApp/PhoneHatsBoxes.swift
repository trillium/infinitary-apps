import SwiftUI
import UIKit

/// The text a hat action reads and writes (docs/hats.md, "On the iPhone"). A text box under a hat takes a selection,
/// and only a message box takes chuck, change and bring: the message box, a card's reply and a task's steer box,
/// the boxes that also take a pasted picture (`PhonePicturePaste`).
@MainActor enum PhoneHatsBoxes {
    /// Where each message box sits, by the view drawn behind it.
    static let markers = NSHashTable<UIView>.weakObjects()

    /// The screen on top of the window: the last sheet or cover presented, or the window's own screen. A sheet leaves the
    /// screen under it in the window, neither hidden nor transparent, so the boxes and buttons a hat can reach are the top
    /// screen's alone.
    static func topScreen(of window: UIWindow) -> UIView {
        var top = window.rootViewController
        while let next = top?.presentedViewController, !next.isBeingDismissed { top = next }
        return top?.view ?? window
    }

    /// The text box whose frame holds the point, if any, on the top screen; never a secret one, which no action reads or
    /// writes.
    static func field(at point: CGPoint, in window: UIWindow) -> (UIView & UITextInput)? {
        var found: (UIView & UITextInput)?
        func walk(_ view: UIView) {
            guard !view.isHidden, view.alpha > 0.01, view.isUserInteractionEnabled else { return }
            if let input = view as? (UIView & UITextInput), view is UITextView || view is UITextField, !holdsSecret(view),
               view.convert(view.bounds, to: window).contains(point) {
                found = input
            }
            view.subviews.forEach(walk)
        }
        walk(topScreen(of: window))
        return found
    }

    /// The card body a press at the point would reach, whose own page takes and follows its words (`CardWebHost.hat`).
    static func cardBody(at point: CGPoint, in window: UIWindow) -> CardBodyView? {
        var view = window.hitTest(point, with: nil)
        while let at = view, !(at is CardBodyView) { view = at.superview }
        return view as? CardBodyView
    }

    /// The screen's lines with each text box's words taken from the box itself. A box holds its words exactly and
    /// where each letter sits, which a reading of the screen can run together, as it once read "harbour rope" as one
    /// word, so a box the picture shows words in gives its own lines in place of the read ones. A box the picture shows
    /// no words in is covered, scrolled away or blank and gives none, so no hat lands on a sheet over it. The words drawn
    /// in an empty box are its placeholder, which the box does not hold, so they get no hat, as the desktop puts none
    /// on a placeholder. A box that holds a secret gives no words either, so no hat, copy or bring can reach its text. A box
    /// on a screen under a sheet leaves the read lines alone, which are the sheet's words over it.
    static func lines(_ read: [PhoneHatsReading.Line], in window: UIWindow) -> [PhoneHatsReading.Line] {
        var lines = read
        func walk(_ view: UIView) {
            guard !view.isHidden, view.alpha > 0.01 else { return }
            if let field = view as? (UIView & UITextInput), view is UITextView || view is UITextField {
                let frame = view.convert(view.bounds, to: window)
                let inside = { (line: PhoneHatsReading.Line) in frame.contains(CGPoint(x: line.frame.midX, y: line.frame.midY)) }
                let held = text(of: view) ?? ""
                if held.isEmpty || holdsSecret(view) {
                    lines.removeAll(where: inside)
                } else if lines.contains(where: inside), let own = ownLines(of: field, text: held, in: window, visible: frame) {
                    lines.removeAll(where: inside)
                    lines += own
                }
            }
            view.subviews.forEach(walk)
        }
        walk(topScreen(of: window))
        return lines.sorted { ($0.frame.minY, $0.frame.minX) < ($1.frame.minY, $1.frame.minX) }
    }

    /// The box's text as it lays it out, one line per row it draws, in window points; nil when the box gives no place
    /// for a letter, as a field not being edited can, so the screen's reading stands.
    private static func ownLines(of field: UIView & UITextInput, text: String, in window: UIWindow,
                                 visible: CGRect) -> [PhoneHatsReading.Line]? {
        let units = text.utf16.count
        // A box past a screen of text is read from the screen; placing every letter would hold up the frame.
        guard units <= 1_000 else { return nil }
        let size = ((field as? UITextView)?.font ?? (field as? UITextField)?.font)?.pointSize
        let shown = visible.intersection(window.bounds)
        var rects: [CGRect] = []
        rects.reserveCapacity(units)
        var lines: [PhoneHatsReading.Line] = []
        var start = 0
        var row: CGFloat?
        func close(at end: Int) {
            defer { start = end; row = nil }
            guard end > start, let line = line(text, rects, start..<end, size: size), shown.contains(CGPoint(x: line.frame.midX, y: line.frame.midY))
            else { return }
            lines.append(line)
        }
        var offset = 0
        for character in text {
            let length = String(character).utf16.count
            defer { offset += length }
            guard let from = field.position(from: field.beginningOfDocument, offset: offset),
                  let to = field.position(from: from, offset: length), let range = field.textRange(from: from, to: to) else { return nil }
            let rect = field.convert(field.firstRect(for: range), to: window)
            guard !rect.isNull, rect.minX.isFinite, rect.minY.isFinite, rect.height > 0 else { return nil }
            if character.isNewline {
                rects += Array(repeating: rect, count: length)
                close(at: offset)
                start = offset + length
                continue
            }
            // A wrapped line starts where a letter sits a row lower than the line's first.
            if let row, abs(rect.midY - row) > rect.height / 2 { close(at: offset) }
            if row == nil { row = rect.midY }
            rects += Array(repeating: rect, count: length)
        }
        close(at: units)
        return lines
    }

    /// One drawn row of the box: each word's box at the font's size, centred on the row, as the screen reading boxes a
    /// word, so a hat sits the same height over a box's words as over the rest.
    private static func line(_ text: String, _ rects: [CGRect], _ units: Range<Int>, size: CGFloat?) -> PhoneHatsReading.Line? {
        let string = (text as NSString).substring(with: NSRange(location: units.lowerBound, length: units.count))
        guard string.contains(where: { !$0.isWhitespace }) else { return nil }
        let utf16 = Array(string.utf16)
        let own = Array(rects[units])
        let centers = own.map(\.midX)
        var boxes = own
        var frame: CGRect?
        var index = 0
        while index < utf16.count {
            guard !isSpace(utf16[index]) else { index += 1; continue }
            var end = index
            while end < utf16.count, !isSpace(utf16[end]) { end += 1 }
            let union = own[index..<end].reduce(CGRect.null) { $0.union($1) }
            let height = size ?? union.height
            let box = CGRect(x: union.minX, y: union.midY - height / 2, width: union.width, height: height)
            for unit in index..<end { boxes[unit] = box }
            frame = frame?.union(box) ?? box
            index = end
        }
        guard let frame else { return nil }
        return PhoneHatsReading.Line(text: string, frame: frame, centers: centers, boxes: boxes)
    }

    private static func isSpace(_ unit: UInt16) -> Bool {
        unit == 0x20 || unit == 0x09 || unit == 0x0A || unit == 0x0D || unit == 0xA0
    }

    static func isMessageBox(_ field: UITextView) -> Bool {
        guard field.isEditable, let window = field.window, field.isDescendant(of: topScreen(of: window)) else { return false }
        let center = field.convert(CGPoint(x: field.bounds.midX, y: field.bounds.midY), to: window)
        return markers.allObjects.contains { $0.window === window && $0.convert($0.bounds, to: window).contains(center) }
    }

    /// The message box that holds focus, which bring writes into.
    static func box(focusedIn window: UIWindow?) -> UITextView? {
        guard let field = window?.phoneFirstResponder() as? UITextView, isMessageBox(field) else { return nil }
        return field
    }

    /// The word as the box holds it nearest where its hat was drawn; nil when it is no longer there.
    static func range(of word: String, near point: CGPoint, in field: UIView & UITextInput) -> NSRange? {
        guard !word.isEmpty, let window = field.window,
              let position = field.closestPosition(to: field.convert(point, from: window)) else { return nil }
        let at = field.offset(from: field.beginningOfDocument, to: position)
        let text = (text(of: field) ?? "") as NSString
        var best: NSRange?
        var from = 0
        while from < text.length {
            let found = text.range(of: word, options: [], range: NSRange(location: from, length: text.length - from))
            guard found.location != NSNotFound else { break }
            if best.map({ distance($0, at) > distance(found, at) }) ?? true { best = found }
            from = found.location + 1
        }
        guard let best, distance(best, at) <= max(word.utf16.count, 3) else { return nil }
        return best
    }

    static func select(_ range: NSRange, in field: UIView & UITextInput) {
        _ = field.becomeFirstResponder()
        guard let start = field.position(from: field.beginningOfDocument, offset: range.location),
              let end = field.position(from: start, offset: range.length) else { return }
        field.selectedTextRange = field.textRange(from: start, to: end)
    }

    /// A password, one-time code or card number box, as the desktop's hats leave such a box alone (docs/hats.md).
    private static func holdsSecret(_ view: UIView) -> Bool {
        let field = view as? UITextField, area = view as? UITextView
        if field?.isSecureTextEntry == true || area?.isSecureTextEntry == true { return true }
        guard let kind = field?.textContentType ?? area?.textContentType else { return false }
        return [.password, .newPassword, .oneTimeCode, .creditCardNumber, .creditCardSecurityCode].contains(kind)
    }

    private static func text(of field: UIView) -> String? {
        (field as? UITextView)?.text ?? (field as? UITextField)?.text
    }

    private static func distance(_ range: NSRange, _ offset: Int) -> Int {
        offset < range.location ? range.location - offset : max(offset - NSMaxRange(range), 0)
    }
}

/// The buttons follow presses (docs/hats.md, "On the iPhone"). iOS lets an app press none of its own buttons by place,
/// so a button that follow may press says so with `phoneHatFollows`, which keeps where it is drawn and what it does.
@MainActor enum PhoneHatTargets {
    static let markers = NSHashTable<PhoneHatFollowMarker.Marker>.weakObjects()

    /// Presses the button drawn at the point on the top screen, as a tap would, so a button that is off takes nothing;
    /// false when none is.
    static func press(at point: CGPoint, in window: UIWindow) -> Bool {
        let screen = PhoneHatsBoxes.topScreen(of: window)
        guard let marker = markers.allObjects.last(where: {
            $0.window === window && $0.isDescendant(of: screen) && !$0.isHiddenOnScreen && $0.convert($0.bounds, to: window).contains(point)
        }) else { return false }
        if marker.enabled { marker.press?() }
        return true
    }
}

/// The icons a view marks with `phoneHatIcon`, which reading can take for characters (docs/hats.md, "On the iPhone").
@MainActor enum PhoneHatIcons {
    static let markers = NSHashTable<PhoneHatFollowMarker.Marker>.weakObjects()

    /// Where the marked icons shown in the window sit, in its points.
    static func frames(in window: UIWindow) -> [CGRect] {
        markers.allObjects.filter { $0.window === window && !$0.isHiddenOnScreen }.map { $0.convert($0.bounds, to: window) }
    }
}

extension View {
    /// Marks an icon, so a word reading takes it for gets no hat (`PhoneHatIcons`).
    func phoneHatIcon() -> some View {
        background(PhoneHatIconMarker().allowsHitTesting(false))
    }

    /// Lets hat mode's follow press this button (`PhoneHatTargets`) while it is on.
    func phoneHatFollows(when enabled: Bool = true, _ press: @escaping () -> Void) -> some View {
        background(PhoneHatFollowMarker(enabled: enabled, press: press).allowsHitTesting(false))
    }

    /// Lets follow press each segment of a segmented control (`PhoneHatTargets`), whose segments the control draws the
    /// same width side by side, in `items`' order.
    func phoneHatFollowsSegments<Item: Hashable>(_ items: [Item], _ press: @escaping (Item) -> Void) -> some View {
        background {
            HStack(spacing: 0) {
                ForEach(items, id: \.self) { item in
                    Color.clear.frame(maxWidth: .infinity, maxHeight: .infinity).phoneHatFollows { press(item) }
                }
            }
            .allowsHitTesting(false)
        }
    }

    /// Marks a message box, which hat mode's chuck, change and bring write into (`PhoneHatsBoxes`).
    func phoneHatMessageBox() -> some View {
        background(PhoneHatBoxMarker().allowsHitTesting(false))
    }
}

struct PhoneHatFollowMarker: UIViewRepresentable {
    let enabled: Bool
    let press: () -> Void

    func makeUIView(context: Context) -> Marker {
        let marker = Marker()
        PhoneHatTargets.markers.add(marker)
        return marker
    }
    func updateUIView(_ marker: Marker, context: Context) {
        marker.press = press
        marker.enabled = enabled
    }

    final class Marker: UIView {
        var press: (() -> Void)?
        var enabled = true
        /// A card's other side or a page off screen keeps its buttons in the window, hidden or turned away.
        var isHiddenOnScreen: Bool {
            var view: UIView? = self
            while let next = view {
                if next.isHidden || next.alpha < 0.01 { return true }
                view = next.superview
            }
            return false
        }
        override init(frame: CGRect) {
            super.init(frame: frame)
            isUserInteractionEnabled = false
        }
        @available(*, unavailable) required init?(coder: NSCoder) { nil }
    }
}

private struct PhoneHatIconMarker: UIViewRepresentable {
    func makeUIView(context: Context) -> PhoneHatFollowMarker.Marker {
        let marker = PhoneHatFollowMarker.Marker()
        PhoneHatIcons.markers.add(marker)
        return marker
    }
    func updateUIView(_ marker: PhoneHatFollowMarker.Marker, context: Context) {}
}

private struct PhoneHatBoxMarker: UIViewRepresentable {
    func makeUIView(context: Context) -> UIView {
        let marker = UIView()
        marker.isUserInteractionEnabled = false
        PhoneHatsBoxes.markers.add(marker)
        return marker
    }
    func updateUIView(_ marker: UIView, context: Context) {}
}
