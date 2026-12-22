import UIKit
import UIKit.UIGestureRecognizerSubclass

/// When the frame changes, so the hats are read again over what is in frame (docs/hats.md, "On the iPhone"): a finger
/// lifting once every scroller has come to rest, the keyboard or a text box changing, the app coming back, and a
/// look every moment at a small picture of the window, which catches a new card, a tab, a sheet or a list that
/// changed on its own. The keyboard says it is about to move before the frame moves (`moving`), so no hat outlives
/// the place its word left.
@MainActor final class PhoneHatsWatch {
    /// How often the small picture is compared with the one the last reading saw.
    static let lookEvery: Duration = .milliseconds(1500)
    private(set) var touching = false
    private weak var window: UIWindow?
    private let changed: () -> Void
    private let touched: () -> Void
    private let moving: () -> Void
    private let settled: () -> Void
    private var recognizer: Touches?
    private var watches: [NSObjectProtocol] = []
    private var looking: Task<Void, Never>?
    private var resting: Task<Void, Never>?

    init(window: UIWindow, changed: @escaping () -> Void, touched: @escaping () -> Void, moving: @escaping () -> Void,
         settled: @escaping () -> Void) {
        self.window = window
        self.changed = changed
        self.touched = touched
        self.moving = moving
        self.settled = settled
        let touches = Touches { [weak self] down in self?.finger(down) }
        window.addGestureRecognizer(touches)
        recognizer = touches
        let soon: @Sendable (Notification) -> Void = { [weak self] _ in MainActor.assumeIsolated { self?.settleSoon() } }
        for name in [UIResponder.keyboardDidShowNotification, UIResponder.keyboardDidHideNotification,
                     UITextView.textDidChangeNotification, UITextField.textDidChangeNotification,
                     UIApplication.didBecomeActiveNotification] {
            watches.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main, using: soon))
        }
        // A hardware key can put the on-screen keyboard away between two keys of a hat, and the frame then moves before
        // its did-hide or the next look; the will-change comes first, before the frame moves. UIKit also sends it with
        // the keyboard staying where it is, which moves nothing, so only a notice whose start and end differ counts.
        watches.append(NotificationCenter.default.addObserver(forName: UIResponder.keyboardWillChangeFrameNotification,
                                                              object: nil, queue: .main) { [weak self] notice in
            let from = notice.userInfo?[UIResponder.keyboardFrameBeginUserInfoKey] as? CGRect
            let to = notice.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect
            guard from != to else { return }
            MainActor.assumeIsolated {
                self?.moving()
                self?.settleSoon()
            }
        })
        looking = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: Self.lookEvery)
                guard let self, !Task.isCancelled else { return }
                // A scroller still gliding is read once it rests (`settleSoon`), never while it moves.
                if !self.touching, !(self.window?.phoneHatsScrolling() ?? false),
                   UIApplication.shared.applicationState == .active { self.changed() }
            }
        }
    }

    func stop() {
        if let recognizer { window?.removeGestureRecognizer(recognizer) }
        recognizer = nil
        watches.forEach(NotificationCenter.default.removeObserver)
        watches = []
        looking?.cancel()
        resting?.cancel()
    }

    private func finger(_ down: Bool) {
        touching = down
        if down {
            resting?.cancel()
            touched()
        } else {
            settleSoon()
        }
    }

    /// Reads the frame once every scroller in the window has come to rest, a short moment after the change.
    private func settleSoon() {
        resting?.cancel()
        resting = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(250))
            while !Task.isCancelled {
                guard let self, let window = self.window else { return }
                if !self.touching, !window.phoneHatsScrolling() { self.settled(); return }
                try? await Task.sleep(for: .milliseconds(200))
            }
        }
    }

    /// A recognizer that only listens: it never recognizes, cancels or delays a touch, so every view keeps its own.
    private final class Touches: UIGestureRecognizer, UIGestureRecognizerDelegate {
        private let finger: (Bool) -> Void
        private var down = 0

        init(finger: @escaping (Bool) -> Void) {
            self.finger = finger
            super.init(target: nil, action: nil)
            cancelsTouchesInView = false
            delaysTouchesBegan = false
            delaysTouchesEnded = false
            delegate = self
        }

        override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
            if down == 0 { finger(true) }
            down += touches.count
        }
        override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) { lift(touches) }
        override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) { lift(touches) }
        override func reset() {
            if down > 0 { finger(false) }
            down = 0
        }

        private func lift(_ touches: Set<UITouch>) {
            down = max(down - touches.count, 0)
            if down == 0 {
                finger(false)
                state = .failed
            }
        }

        func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                               shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
    }
}

/// A small picture of the window, which tells whether the frame changed since the last reading without reading it.
/// Views drawn by Metal, such as the crew, move on their own, so their places are left out of the comparison.
@MainActor struct PhoneHatsThumb {
    private static let scale: CGFloat = 0.125
    private let pixels: [UInt8]
    private let width: Int
    private let height: Int

    init?(_ window: UIWindow) {
        let bounds = window.bounds
        let width = Int((bounds.width * Self.scale).rounded(.up)), height = Int((bounds.height * Self.scale).rounded(.up))
        guard width > 0, height > 0 else { return nil }
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        let drawn = pixels.withUnsafeMutableBytes { bytes -> Bool in
            guard let context = CGContext(data: bytes.baseAddress, width: width, height: height, bitsPerComponent: 8,
                                          bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            context.translateBy(x: 0, y: CGFloat(height))
            context.scaleBy(x: Self.scale, y: -Self.scale)
            UIGraphicsPushContext(context)
            window.drawHierarchy(in: bounds, afterScreenUpdates: false)
            UIGraphicsPopContext()
            context.setFillColor(UIColor.black.cgColor)
            for moving in window.phoneHatsMovingFrames() { context.fill(moving) }
            return true
        }
        guard drawn else { return nil }
        self.pixels = pixels
        self.width = width
        self.height = height
    }

    /// Whether more than a few of the picture's pixels changed by more than a little.
    func differs(from other: PhoneHatsThumb) -> Bool {
        guard other.width == width, other.height == height else { return true }
        var changed = 0
        let allowed = max(width * height / 400, 2)
        for at in stride(from: 0, to: pixels.count, by: 4) {
            let delta = abs(Int(pixels[at]) - Int(other.pixels[at])) + abs(Int(pixels[at + 1]) - Int(other.pixels[at + 1]))
                + abs(Int(pixels[at + 2]) - Int(other.pixels[at + 2]))
            if delta > 24 { changed += 1; if changed > allowed { return true } }
        }
        return false
    }
}

extension UIView {
    /// Whether a scroller in this view is being dragged or still gliding.
    @MainActor func phoneHatsScrolling() -> Bool {
        if let scroller = self as? UIScrollView, scroller.isDragging || scroller.isDecelerating || scroller.isTracking { return true }
        return subviews.contains { !$0.isHidden && $0.phoneHatsScrolling() }
    }

    /// Where views drawn by Metal sit, in this view's points.
    @MainActor func phoneHatsMovingFrames() -> [CGRect] {
        var found: [CGRect] = []
        func walk(_ view: UIView) {
            guard !view.isHidden, view.alpha > 0 else { return }
            if view.layer is CAMetalLayer { found.append(view.convert(view.bounds, to: self)); return }
            view.subviews.forEach(walk)
        }
        walk(self)
        return found
    }

    /// Where UIKit draws a symbol or template picture, such as the top bar's gear or a tab's mark, in this view's points.
    @MainActor func phoneHatsIconFrames() -> [CGRect] {
        var found: [CGRect] = []
        func walk(_ view: UIView) {
            guard !view.isHidden, view.alpha > 0 else { return }
            if let picture = view as? UIImageView, let image = picture.image,
               image.isSymbolImage || image.renderingMode == .alwaysTemplate {
                found.append(picture.convert(picture.bounds, to: self))
            }
            view.subviews.forEach(walk)
        }
        walk(self)
        return found
    }
}
