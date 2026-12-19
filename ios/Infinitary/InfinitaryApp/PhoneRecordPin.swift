import InfinitaryKit
import SwiftUI

/// The Mac record's pin (`RecordPaneChrome`) at the end of the phone record's top row: outlined on a task that is not
/// pinned, filled on one that is, on every record whatever the task's state (docs/ios.md, "The pin on a task's record").
struct PhoneRecordPin: View {
    static let shownKey = "phone-record-pin"
    static let shownAtFirst = true

    let task: PhoneTask
    let session: ReadOnlySession
    let keys: PhoneRecordPinKeys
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
            .buttonStyle(.plain)
            // Drawn around the glyph, not the 44 points, which reach over the title.
            .overlay {
                if keys.ringed {
                    RoundedRectangle(cornerRadius: PhoneTheme.controlRadius)
                        .strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(PhoneTheme.space2).allowsHitTesting(false)
                }
            }
            .onChange(of: keys.presses) { press(pinned: !pinned) }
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

/// The pin's keyboard ring and the presses made on it. The record holds both, not the pin: its lazy stack drops the pin's
/// row once that is scrolled far enough away, and Tab has to bring it back.
struct PhoneRecordPinKeys {
    fileprivate(set) var ringed = false
    fileprivate(set) var presses = 0
}

extension View {
    /// On the record's scroll view: Tab rings the pin, and Return or Space presses it only while it is ringed and in view.
    /// `boxHoldsKeys` is the record's own message box, or a photo waiting in it, with the keyboard; `showTop` scrolls the
    /// record to the pin.
    func recordPinKeys(_ keys: Binding<PhoneRecordPinKeys>, offered: Bool, boxHoldsKeys: Bool,
                       showTop: @escaping () -> Void) -> some View {
        modifier(PhoneRecordPinKeyboard(keys: keys, offered: offered, boxHoldsKeys: boxHoldsKeys, showTop: showTop))
    }
}

private struct PhoneRecordPinKeyboard: ViewModifier {
    @Binding var keys: PhoneRecordPinKeys
    let offered: Bool
    let boxHoldsKeys: Bool
    let showTop: () -> Void
    @AppStorage(PhoneRecordPin.shownKey) private var shown = PhoneRecordPin.shownAtFirst
    @State private var topAway = false
    @Environment(PhoneMessageContext.self) private var messageContext

    /// Whatever else on the screen owns the same keys goes first: on a foldable's pages the record shares it with Home.
    private var takesKeys: Bool {
        shown && offered && !boxHoldsKeys && !messageContext.crewBrowsing && !messageContext.waitingPhotosTakeKeys
            && !messageContext.bringRowsTakeKeys && !messageContext.composerFocused && !messageContext.replyFocused
            && !messageContext.panelFieldFocused && !messageContext.panelCardTyping
    }

    func body(content: Content) -> some View {
        content
            // The top row stands one padding down, so the ring is whole until the record has scrolled that far.
            .onScrollGeometryChange(for: Bool.self) { $0.contentOffset.y + $0.contentInsets.top > PhoneTheme.space4 } action: { _, away in
                topAway = away
                if away { keys.ringed = false }
            }
            // SwiftUI's own focus never reaches a button in the record by Tab. Unringed, this takes Tab alone, so Escape
            // still closes a record shown as a sheet; one in the panel's place has no Escape and goes back by Command-[.
            .background {
                PhoneBrowsingKeys(active: takesKeys, returnOpens: keys.ringed, keys: keys.ringed ? [.next, .open, .stop] : [.next],
                                  yieldsToPresentations: true, yieldsToTextInput: true) { key in
                    switch key {
                    case .next:
                        keys.ringed.toggle()
                        if keys.ringed && topAway { showTop() }
                    case .open: keys.presses += 1
                    default: keys.ringed = false
                    }
                }.frame(width: 0, height: 0).accessibilityHidden(true)
            }
            .onChange(of: takesKeys) { _, takes in if !takes { keys.ringed = false } }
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
    /// The down arrow from `last`, the row above that ends Appearance's own walk, goes on to Read cards aloud, then Highlight each sentence while that shows, then to
    /// the record pin's switch, and the up arrow comes back the same way. The page hears an arrow before its focused row
    /// does, so it leaves every arrow alone but the ones these three rows give it.
    func arrowsReachRecordPin(from last: FocusState<Bool>.Binding, read: FocusState<Bool>.Binding,
                              highlight: FocusState<Bool>.Binding? = nil, pin: FocusState<Bool>.Binding) -> some View {
        ScrollViewReader { scroller in
            onKeyPress(keys: [.upArrow, .downArrow], phases: .down) { press in
                let down = press.key == .downArrow
                // Highlight each sentence sits between Read cards aloud and the pin while that is on.
                switch (down, last.wrappedValue, read.wrappedValue, highlight?.wrappedValue ?? false, pin.wrappedValue) {
                case (true, true, _, _, _): read.wrappedValue = true
                case (true, _, true, _, _): if let highlight { highlight.wrappedValue = true } else { pin.wrappedValue = true }
                case (true, _, _, true, _): pin.wrappedValue = true
                case (false, _, _, _, true): if let highlight { highlight.wrappedValue = true } else { read.wrappedValue = true }
                case (false, _, _, true, _): read.wrappedValue = true
                case (false, _, true, _, _): last.wrappedValue = true
                default: return .ignored
                }
                return .handled
            }
            // Both rows stand past the foot of the sheet, and focus alone scrolls nothing.
            .onChange(of: read.wrappedValue || (highlight?.wrappedValue ?? false) || pin.wrappedValue) { _, reached in
                if reached { withAnimation(.easeOut(duration: PhoneTheme.fadeSeconds)) { scroller.scrollTo(PhoneRecordPin.shownKey, anchor: .center) } }
            }
        }
    }
}
