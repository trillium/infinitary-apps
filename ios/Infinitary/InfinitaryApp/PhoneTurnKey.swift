import SwiftUI
import UIKit

/// Command-backslash turns the shown card over, as the latest line and Card at the back's head do. It is a UIKit key
/// command on the root view controller, like the pager's chords, because a SwiftUI shortcut there drops out of the
/// window's published key commands once a reading starts from ⌥⌘S and the app comes back from another app.
struct PhoneTurnKey: UIViewRepresentable {
    let turn: (() -> Void)?

    func makeUIView(context: Context) -> Anchor { Anchor() }
    func updateUIView(_ anchor: Anchor, context: Context) { anchor.turn = turn; anchor.sync() }

    final class Anchor: UIView {
        fileprivate static weak var active: Anchor?
        var turn: (() -> Void)?
        private weak var owner: UIViewController?
        private var registered = false
        private let command: UIKeyCommand = {
            let command = UIKeyCommand(title: PhoneCardWords.threadCard, action: #selector(UIApplication.infinitaryTurnCard(_:)),
                                       input: "\\", modifierFlags: [.command])
            if #available(iOS 26, *) { command.repeatBehavior = .nonRepeatable }
            return command
        }()
        func sync() {
            let want = turn != nil && owner != nil
            if want { Self.active = self } else if Self.active === self { Self.active = nil }
            guard want != registered, let owner else { return }
            if want { owner.addKeyCommand(command) } else { owner.removeKeyCommand(command) }
            registered = want
        }
        override func didMoveToWindow() {
            super.didMoveToWindow()
            if registered { owner?.removeKeyCommand(command); registered = false }
            owner = window?.rootViewController
            sync()
        }
        fileprivate func press() {
            // A sheet keeps the card's chord from the stage behind it.
            guard owner?.presentedViewController == nil else { return }
            turn?()
        }
    }
}

extension UIApplication {
    @objc fileprivate func infinitaryTurnCard(_ command: UIKeyCommand) { PhoneTurnKey.Anchor.active?.press() }
}
