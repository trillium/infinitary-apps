import InfinitaryKit
import SwiftUI

/// The Mac record's pin (`RecordPaneChrome`) at the end of the phone record's top row: outlined on a task that is not
/// pinned, filled on one that is, on every record whatever the task's state (docs/ios.md, "The pin on a task's record").
struct PhoneRecordPin: View {
    static let shownKey = "phone-record-pin"
    static let shownAtFirst = true

    let task: PhoneTask
    let session: ReadOnlySession
    /// The record's own message box, or a photo waiting in it, has the keyboard.
    let boxHoldsKeys: Bool
    /// The computer's answer: nil once it took the change, else why it refused. The pin keeps what was asked until this
    /// returns, so the record reads itself again in here and the glyph never flips back between the two.
    let answered: @MainActor (_ refusal: String?) async -> Void

    @AppStorage(Self.shownKey) private var shown = Self.shownAtFirst
    @State private var asked: Bool?
    @State private var ringed = false
    @Environment(PhoneMessageContext.self) private var messageContext

    /// Whatever else on the screen owns the same keys goes first: on a foldable's pages the record shares it with Home.
    private var takesKeys: Bool {
        session.canChange && !boxHoldsKeys && !messageContext.crewBrowsing && !messageContext.waitingPhotosTakeKeys
            && !messageContext.bringRowsTakeKeys && !messageContext.composerFocused && !messageContext.replyFocused
            && !messageContext.panelFieldFocused && !messageContext.panelCardTyping
    }

    var body: some View {
        if shown && !task.key.isEmpty {
            let pinned = asked ?? (task.pinnedAt != nil)
            Button { press(pinned: !pinned) } label: {
                Image(systemName: pinned ? "pin.fill" : "pin").font(PhoneFont.callout)
                    .foregroundStyle(pinned ? PhoneTheme.text : PhoneTheme.muted)
                    .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            // Drawn around the glyph, not the 44 points, which reach over the title.
            .overlay {
                if ringed {
                    RoundedRectangle(cornerRadius: PhoneTheme.controlRadius)
                        .strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(PhoneTheme.space2).allowsHitTesting(false)
                }
            }
            // SwiftUI's own focus never reaches a button in the record by Tab. Unringed, the pin takes Tab alone, so
            // Escape still closes the record.
            .background {
                PhoneBrowsingKeys(active: takesKeys, returnOpens: ringed, keys: ringed ? [.next, .open, .stop] : [.next],
                                  yieldsToPresentations: true, yieldsToTextInput: true) { key in
                    switch key {
                    case .next: ringed.toggle()
                    case .open: press(pinned: !pinned)
                    default: ringed = false
                    }
                }.frame(width: 0, height: 0).accessibilityHidden(true)
            }
            .onChange(of: takesKeys) { _, takes in if !takes { ringed = false } }
            .disabled(!session.canChange)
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
    let focused: FocusState<Bool>.Binding
    @AppStorage(PhoneRecordPin.shownKey) private var shown = PhoneRecordPin.shownAtFirst

    var body: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(spacing: PhoneTheme.space3) {
                Text(PhoneMessages.phoneRecordPinSetting()).font(PhoneFont.headline)
                Spacer(minLength: 0)
                Toggle(PhoneMessages.phoneRecordPinSetting(), isOn: $shown)
                    .labelsHidden().tint(PhoneTheme.accent)
                    .focusable().focused(focused)
                    .onKeyPress(.return) { shown.toggle(); return .handled }
                    .onKeyPress(.space) { shown.toggle(); return .handled }
                    .overlay { if focused.wrappedValue { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
                    .accessibilityIdentifier("phone-record-pin")
            }
            .padding(.top, PhoneTheme.space3)
            Text(PhoneMessages.phoneRecordPinSettingScope(device: device))
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .id(PhoneRecordPin.shownKey)
    }
}

extension View {
    /// The down arrow from `last`, the row above that ends Appearance's own walk, goes on to Read cards aloud and then to
    /// the record pin's switch, and the up arrow comes back the same way. The page hears an arrow before its focused row
    /// does, so it leaves every arrow alone but the ones these three rows give it.
    func arrowsReachRecordPin(from last: FocusState<Bool>.Binding, read: FocusState<Bool>.Binding,
                              pin: FocusState<Bool>.Binding) -> some View {
        ScrollViewReader { scroller in
            onKeyPress(keys: [.upArrow, .downArrow], phases: .down) { press in
                switch (press.key == .downArrow, last.wrappedValue, read.wrappedValue, pin.wrappedValue) {
                case (true, true, _, _), (false, _, _, true): read.wrappedValue = true
                case (true, _, true, _): pin.wrappedValue = true
                case (false, _, true, _): last.wrappedValue = true
                default: return .ignored
                }
                return .handled
            }
            // Both rows stand past the foot of the sheet, and focus alone scrolls nothing.
            .onChange(of: read.wrappedValue || pin.wrappedValue) { _, reached in
                if reached { withAnimation(.easeOut(duration: PhoneTheme.fadeSeconds)) { scroller.scrollTo(PhoneRecordPin.shownKey, anchor: .center) } }
            }
        }
    }
}
