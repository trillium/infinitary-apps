import SwiftUI
import InfinitaryKit

extension PhoneLineEnderWait {
    /// The field's text, whose setter runs only for an edit the person makes in it (typed, pasted or dictated): the
    /// restored, recalled or put-back drafts the box takes from code go around it and never start a wait.
    func typed(_ text: Binding<String>) -> Binding<String> {
        Binding(get: { text.wrappedValue }, set: { value in
            let old = text.wrappedValue
            text.wrappedValue = value
            self.edited(value, from: old)
        })
    }
}

private struct PhoneLineEnderTint: ViewModifier {
    let wait: PhoneLineEnderWait
    let text: String
    let session: ReadOnlySession
    let blocked: () -> Bool
    /// Takes the text without the line ender; the box sends it as its Send button does.
    let send: (String) -> Void

    func body(content: Content) -> some View {
        content
            // The tint sits behind the words and takes no room, so nothing in the row moves.
            .background(wait.waiting ? PhoneTheme.accentDim : Color.clear, in: RoundedRectangle(cornerRadius: 8))
            .onKeyPress(.escape) { wait.escape() ? .handled : .ignored }
            // The wait's closures are made again with every text, so the one that runs after the second reads and sends
            // the box as it then stands, not as it stood when the box appeared.
            .onChange(of: text, initial: true) { _, text in
                wait.send = send
                wait.reading = { [unowned wait] in .init(text: text, settings: session.lineEnders, blocked: wait.blocked) }
                // A text set from outside (sent, restored, recalled, put in by a card) ends a wait on the old one.
                wait.replaced(text)
            }
            // Switching it off, or changing its words, or the box becoming busy, ends a wait too.
            .onChange(of: session.lineEnders) { wait.cancel() }
            .onChange(of: blocked(), initial: true) { _, blocked in
                wait.blocked = blocked
                if blocked { wait.cancel() }
            }
            .onDisappear { wait.cancel(); wait.send = { _ in } }
    }
}

extension View {
    /// Docs/composer.md, "Line enders", on the phone: a box whose last word is one of the computer's line enders, or
    /// whose words came with a line break, tints for a second, then drops the word or the break and sends the rest as its
    /// Send button would. Pair it with `wait.typed($text)` as the field's text, which is how only the person's own edits
    /// start a wait.
    func lineEnder(_ wait: PhoneLineEnderWait, text: String, session: ReadOnlySession, blocked: @escaping () -> Bool,
                   send: @escaping (String) -> Void) -> some View {
        modifier(PhoneLineEnderTint(wait: wait, text: text, session: session, blocked: blocked, send: send))
    }
}
