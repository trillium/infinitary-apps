import SwiftUI
import UIKit

/// The text a hat action reads and writes (docs/hats.md, "On the iPhone"). A text box under a hat takes a selection,
/// and only a message box takes chuck, change and bring: the message box, a card's reply and a task's steer box,
/// the boxes that also take a pasted picture (`PhonePicturePaste`).
@MainActor enum PhoneHatsBoxes {
    /// Where each message box sits, by the view drawn behind it.
    static let markers = NSHashTable<UIView>.weakObjects()

    /// The text box whose frame holds the point, if any.
    static func field(at point: CGPoint, in window: UIWindow) -> (UIView & UITextInput)? {
        var found: (UIView & UITextInput)?
        func walk(_ view: UIView) {
            guard !view.isHidden, view.alpha > 0.01, view.isUserInteractionEnabled else { return }
            if let input = view as? (UIView & UITextInput), view is UITextView || view is UITextField,
               view.convert(view.bounds, to: window).contains(point) {
                found = input
            }
            view.subviews.forEach(walk)
        }
        walk(window)
        return found
    }

    /// Where the empty text boxes sit. The words drawn in one are its placeholder, which the box does not hold, so they
    /// get no hat, as the desktop puts none on a placeholder.
    static func emptyFrames(in window: UIWindow) -> [CGRect] {
        var found: [CGRect] = []
        func walk(_ view: UIView) {
            guard !view.isHidden, view.alpha > 0.01 else { return }
            if view is UITextView || view is UITextField, text(of: view)?.isEmpty ?? true {
                found.append(view.convert(view.bounds, to: window))
            }
            view.subviews.forEach(walk)
        }
        walk(window)
        return found
    }

    static func isMessageBox(_ field: UITextView) -> Bool {
        guard field.isEditable, let window = field.window else { return false }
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

    /// Presses the button drawn at the point, as a tap would, so a button that is off takes nothing; false when none is.
    static func press(at point: CGPoint, in window: UIWindow) -> Bool {
        guard let marker = markers.allObjects.last(where: {
            $0.window === window && !$0.isHiddenOnScreen && $0.convert($0.bounds, to: window).contains(point)
        }) else { return false }
        if marker.enabled { marker.press?() }
        return true
    }
}

extension View {
    /// Lets hat mode's follow press this button (`PhoneHatTargets`) while it is on.
    func phoneHatFollows(when enabled: Bool = true, _ press: @escaping () -> Void) -> some View {
        background(PhoneHatFollowMarker(enabled: enabled, press: press).allowsHitTesting(false))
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

private struct PhoneHatBoxMarker: UIViewRepresentable {
    func makeUIView(context: Context) -> UIView {
        let marker = UIView()
        marker.isUserInteractionEnabled = false
        PhoneHatsBoxes.markers.add(marker)
        return marker
    }
    func updateUIView(_ marker: UIView, context: Context) {}
}
