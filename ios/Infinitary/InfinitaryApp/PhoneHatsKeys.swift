import InfinitaryKit
import SwiftUI
import UIKit

/// Cursorless's keys from a hardware keyboard (docs/hats.md, "On the iPhone"): ⌃⌘H starts hat mode and ⌃⌥H shows or
/// hides the hats, as on the computer. While hat mode reads keys, every key it names is a UIKit key command on the
/// window's root view controller that takes priority over typing, so the message box keeps focus for bring and none of
/// those keys types into it; the commands go again as hat mode ends.
struct PhoneHatsKeys: UIViewRepresentable {
    let hats: PhoneHats

    func makeUIView(context: Context) -> Anchor { Anchor() }
    func updateUIView(_ anchor: Anchor, context: Context) {
        anchor.hats = hats
        anchor.listen(chords: hats.row?.enabled == true, taking: hats.taking != nil)
        hats.attach(to: anchor.window)
    }

    final class Anchor: UIView {
        fileprivate static weak var shown: Anchor?
        weak var hats: PhoneHats?
        private weak var owner: UIViewController?
        private var chordsOn = false
        private var takingOn = false

        private static let chords: [UIKeyCommand] = [
            ("h", PhoneMessages.commandHatsTake(), UIKeyModifierFlags([.control, .command]), "take"),
            ("h", PhoneMessages.commandHatsToggle(), UIKeyModifierFlags([.control, .alternate]), "toggle"),
        ].map { input, title, flags, name in
            let command = UIKeyCommand(title: title, action: #selector(UIApplication.infinitaryHatKey(_:)), input: input,
                                       modifierFlags: flags, propertyList: name)
            if #available(iOS 26, *) { command.repeatBehavior = .nonRepeatable }
            return command
        }

        /// Every key hat mode names: a hat's character, ⇧ with a colour's or shape's letter, ⌃ with an action's letter,
        /// Backspace and Escape. A symbol typed with ⇧ is its own command, since a key command hands on no event.
        /// A ⇧ letter is registered as the letter and as its capital, so the press reaches hat mode whichever of the
        /// two UIKit matches it by: with the letter alone, the simulator's ⇧G never reached it.
        private static let taking: [UIKeyCommand] = {
            let letters = "abcdefghijklmnopqrstuvwxyz".map(String.init)
            let plain = letters + "0123456789".map(String.init) + "-=[];',./`\\".map(String.init)
            let shifted = "!@#$%^&*()_+{}:\"<>?~|".map(String.init)
            let none: UIKeyModifierFlags = [], shift: UIKeyModifierFlags = .shift, control: UIKeyModifierFlags = .control
            var made: [(String, UIKeyModifierFlags)] = plain.map { ($0, none) }
            made += letters.map { ($0, shift) }
            made += letters.map { ($0.uppercased(), shift) }
            made += letters.map { ($0, control) }
            made += shifted.map { ($0, shift) }
            made += [(UIKeyCommand.inputEscape, none), ("\u{8}", none)]
            return made.map { input, flags in
                let command = UIKeyCommand(input: input, modifierFlags: flags, action: #selector(UIApplication.infinitaryHatKey(_:)))
                command.wantsPriorityOverSystemBehavior = true
                return command
            }
        }()

        func listen(chords: Bool, taking: Bool) {
            guard let owner else { chordsOn = false; takingOn = false; return }
            if chords != chordsOn { Self.chords.forEach(chords ? owner.addKeyCommand : owner.removeKeyCommand); chordsOn = chords }
            if taking != takingOn { Self.taking.forEach(taking ? owner.addKeyCommand : owner.removeKeyCommand); takingOn = taking }
        }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            let chords = chordsOn, taking = takingOn
            if let owner {
                if chordsOn { Self.chords.forEach(owner.removeKeyCommand) }
                if takingOn { Self.taking.forEach(owner.removeKeyCommand) }
            }
            chordsOn = false
            takingOn = false
            owner = window?.rootViewController
            listen(chords: chords || hats?.row?.enabled == true, taking: taking || hats?.taking != nil)
            if window != nil { Self.shown = self } else if Self.shown === self { Self.shown = nil }
            hats?.attach(to: window)
        }

        fileprivate func press(_ command: UIKeyCommand) {
            guard let hats, let input = command.input else { return }
            if let name = command.propertyList as? String {
                name == "toggle" ? hats.toggle() : hats.startTaking()
                return
            }
            hats.press(Self.press(input, command.modifierFlags))
        }

        /// The press as the window's keyboard event names it, which hat mode's rules read on every screen.
        static func press(_ input: String, _ flags: UIKeyModifierFlags) -> PhoneHatPress {
            if input == UIKeyCommand.inputEscape { return PhoneHatPress(key: "Escape", code: "Escape") }
            if input == "\u{8}" { return PhoneHatPress(key: "Backspace", code: "Backspace") }
            let letter = input.count == 1 && input.first?.isLetter == true
            let shift = flags.contains(.shift) || (letter && input != input.lowercased())
            let key = shift && letter ? input.uppercased() : input
            return PhoneHatPress(key: key, code: letter ? "Key\(input.uppercased())" : "", ctrl: flags.contains(.control),
                                 shift: shift)
        }
    }
}

extension UIApplication {
    /// The hats' keys sit on the root view controller, so their action travels up the responder chain from wherever
    /// focus is; the application ends every such chain.
    @objc fileprivate func infinitaryHatKey(_ command: UIKeyCommand) { PhoneHatsKeys.Anchor.shown?.press(command) }
}

/// Where the hats join the app's scene: they follow the computer's own row, so a computer that keeps none draws none
/// here; the keys listen from the scene's root, and a test build shows what the hats read.
struct PhoneHatsHost: ViewModifier {
    let session: ReadOnlySession
    let hats: PhoneHats

    func body(content: Content) -> some View {
        content
            .onChange(of: session.homeKeepsHats ? session.hats : nil, initial: true) { _, raw in hats.follow(raw, keeps: raw != nil) }
            .onChange(of: session.wordSeparators.row, initial: true) { _, row in hats.split(by: row) }
            .background { PhoneHatsKeys(hats: hats).frame(width: 0, height: 0) }
            .overlay(alignment: .topLeading) { if PhoneHatsProbe.on { PhoneHatsProbeReading(hats: hats) } }
    }
}
