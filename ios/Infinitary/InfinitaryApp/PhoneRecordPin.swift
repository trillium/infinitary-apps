import InfinitaryKit
import SwiftUI

/// The Mac record's pin (`RecordPaneChrome`) at the end of the phone record's top row: outlined on a task that is not
/// pinned, filled on one that is, on every record whatever the task's state (docs/ios.md, "The pin on a task's record").
struct PhoneRecordPin: View {
    static let shownKey = "phone-record-pin"
    static let shownAtFirst = true

    let task: PhoneTask
    let session: ReadOnlySession
    /// The computer's answer: nil once it took the change, else why it refused. The pin keeps what was asked until this
    /// returns, so the record reads itself again in here and the glyph never flips back between the two.
    let answered: @MainActor (_ refusal: String?) async -> Void

    @AppStorage(Self.shownKey) private var shown = Self.shownAtFirst
    @State private var asked: Bool?

    var body: some View {
        if shown && !task.key.isEmpty {
            let pinned = asked ?? (task.pinnedAt != nil)
            Button { press(pinned: !pinned) } label: {
                Image(systemName: pinned ? "pin.fill" : "pin").font(PhoneFont.callout)
                    .foregroundStyle(pinned ? PhoneTheme.text : PhoneTheme.muted)
                    .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain).disabled(!session.canChange)
            .accessibilityLabel("\(pinned ? PhoneRowMoveWords.unpin : PhoneRowMoveWords.pin) \(task.key)")
            .accessibilityAddTraits(pinned ? .isSelected : [])
            .accessibilityIdentifier("record-pin")
            // The finger's 44 points reach past the row's own height and the column's edge, so the row stays as tall as
            // its pill, the title keeps its place and the glyph ends where the title's lines do.
            .padding(.vertical, -12).padding(.trailing, -13)
        }
    }

    private func press(pinned: Bool) {
        guard asked == nil, session.canChange else { return }
        asked = pinned
        Task {
            var refusal: String?
            do {
                let answer: PhoneAnswer = try await session.request(.pin, args: [task.id, pinned])
                if !answer.ok { refusal = answer.text ?? PhoneMessages.phoneTaskChangeRefused(computer: session.mac.name) }
            } catch { refusal = error.localizedDescription }
            if refusal != nil { asked = nil }
            await answered(refusal)
            asked = nil
        }
    }
}

/// The record pin's own switch under Settings, Appearance: this device's alone, on until a person turns it off. Off takes
/// the pin off the record and leaves Pin in a Tasks row's long press. Return or Space turns it.
struct PhoneRecordPinRow: View {
    let device: String
    @AppStorage(PhoneRecordPin.shownKey) private var shown = PhoneRecordPin.shownAtFirst
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(spacing: PhoneTheme.space3) {
                Text(PhoneMessages.phoneRecordPinSetting()).font(PhoneFont.headline)
                Spacer(minLength: 0)
                Toggle(PhoneMessages.phoneRecordPinSetting(), isOn: $shown)
                    .labelsHidden().tint(PhoneTheme.accent)
                    .focusable().focused($focused)
                    .onKeyPress(.return) { shown.toggle(); return .handled }
                    .onKeyPress(.space) { shown.toggle(); return .handled }
                    .overlay { if focused { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
                    .accessibilityIdentifier("phone-record-pin")
            }
            .padding(.top, PhoneTheme.space3)
            Text(PhoneMessages.phoneRecordPinSettingScope(device: device))
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }
}
