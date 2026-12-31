import InfinitaryKit
import SwiftUI

/// Settings → Keyboard's Word separators row (docs/hats.md, "On the iPhone"): the characters that join words into one
/// identifier under one hat. What is typed is saved when the field lets go of the keyboard, by Return, Tab or a tap
/// elsewhere, as the computer's field saves it; Esc leaves it as it was.
struct PhoneSeparatorsRow: View {
    let row: PhoneKeyboardPage.Separators
    let enabled: Bool
    @FocusState.Binding var editing: Bool
    let save: (String) -> Void
    /// What is typed and not saved yet; nil while the field shows the computer's row.
    @State private var typed: String?

    var body: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(alignment: .center, spacing: PhoneTheme.space3) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(row.title).font(PhoneFont.body).foregroundStyle(PhoneTheme.text)
                    Text(row.description).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                field
            }
            if let update = row.update {
                Text(update).font(PhoneFont.caption).foregroundStyle(PhoneTheme.warning)
                    .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("hats-separators-update")
            }
        }
        .padding(.horizontal, PhoneTheme.space4).padding(.vertical, PhoneTheme.space3)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
    }

    private var field: some View {
        // The empty prompt keeps the row's title out of a field that holds no separator.
        TextField(text: Binding(get: { typed ?? row.text }, set: { typed = $0 }), prompt: Text(verbatim: "")) { Text(row.title) }
            .textFieldStyle(.phone).font(PhoneFont.data).multilineTextAlignment(.center).frame(width: 96)
            // The ASCII keyboard also keeps iOS from curling a typed quote into another character.
            .keyboardType(.asciiCapable).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.done)
            .focused($editing).disabled(!enabled).opacity(row.row == nil ? 0.5 : 1)
            .onSubmit { editing = false }
            .onKeyPress(.escape) {
                typed = nil
                editing = false
                return .handled
            }
            // Tab leaves the field for the page's stops, which take the keys again.
            .onKeyPress(.tab) { editing = false; return .handled }
            .onChange(of: editing) { _, editing in if !editing { commit() } }
            .onDisappear(perform: commit)
            .accessibilityIdentifier("hats-separators")
    }

    private func commit() {
        guard let typed else { return }
        self.typed = nil
        save(typed)
    }
}
