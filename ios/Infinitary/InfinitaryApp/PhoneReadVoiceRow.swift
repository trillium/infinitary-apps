import InfinitaryKit
import SwiftUI

/// Settings' switch for lighting each sentence as it is read aloud (docs/ios.md, "The sentence being said"), this device's
/// own and on at first, shown under Read cards aloud while that is on. Tab, or the down arrow from that row, reaches it;
/// Return or Space turns it, and the up arrow goes back to that row.
struct ReadHighlightRow: View {
    @Bindable private var reader = CardReader.shared
    private let focus: FocusState<Bool>.Binding
    private let up: () -> Void

    init(focused: FocusState<Bool>.Binding, up: @escaping () -> Void) { focus = focused; self.up = up }

    var body: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(spacing: PhoneTheme.space3) {
                Text(PhoneMessages.phoneReadHighlight()).font(PhoneFont.headline)
                Spacer(minLength: 0)
                Toggle(PhoneMessages.phoneReadHighlight(), isOn: $reader.highlights)
                    .labelsHidden().tint(PhoneTheme.accent)
                    .focusable().focused(focus)
                    .onKeyPress(.return) { reader.highlights.toggle(); return .handled }
                    .onKeyPress(.space) { reader.highlights.toggle(); return .handled }
                    .onKeyPress(.upArrow) { up(); return .handled }
                    .overlay { if focus.wrappedValue { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
                    .accessibilityIdentifier("phone-read-highlight")
            }
            .padding(.top, PhoneTheme.space3)
            Text(PhoneMessages.phoneReadHighlightHint())
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// Settings' voice for reading a card aloud (docs/ios.md, "The tiny-voca voice"): the phone's own voice, or tiny-voca's
/// female or male voice, which is downloaded once and then runs on the phone. Shown under Read cards aloud while it is on.
/// Choosing a tiny-voca voice starts its download; the phone's own voice speaks until the voice is prepared.
struct ReadVoiceRow: View {
    @AppStorage(CardVoiceChoice.key) private var saved = CardVoiceChoice.phone.rawValue
    private let store = TinyVocaStore.shared
    private enum Focus: Hashable { case picker, action }
    @FocusState private var focus: Focus?

    private var choice: Binding<CardVoiceChoice> {
        Binding(get: { CardVoiceChoice(rawValue: saved) ?? .phone }, set: { saved = $0.rawValue })
    }

    var body: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(spacing: PhoneTheme.space3) {
                Text(PhoneMessages.phoneReadVoice()).font(PhoneFont.headline)
                Spacer(minLength: 0)
                Picker(PhoneMessages.phoneReadVoice(), selection: choice) {
                    ForEach(CardVoiceChoice.allCases, id: \.self) { Text(Self.name($0)).tag($0) }
                }
                .pickerStyle(.menu).tint(PhoneTheme.accent)
                .accessibilityIdentifier("phone-read-voice")
                // Tab reaches it and the arrows step the choice, as they do the theme tiles.
                .focusable().focused($focus, equals: .picker)
                .onKeyPress(.upArrow) { step(-1) }
                .onKeyPress(.leftArrow) { step(-1) }
                .onKeyPress(.downArrow) { step(1) }
                .onKeyPress(.rightArrow) { step(1) }
                .overlay { if focus == .picker { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
                .onChange(of: saved) { _, _ in chose() }
            }
            .padding(.top, PhoneTheme.space3)
            status
            Text(PhoneMessages.phoneReadVoiceHint())
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .onAppear { chose() }
    }

    /// A tiny-voca choice with no voice on the phone starts the download; one with it prepares it.
    private func chose() {
        guard choice.wrappedValue != .phone else { return }
        if store.isInstalled { store.warm() } else if store.state == .absent { store.download() }
    }

    @ViewBuilder private var status: some View {
        switch store.state {
        case .absent:
            action(PhoneMessages.phoneReadVoiceDownload(size: Self.size), "phone-read-voice-download") { store.download() }
        case .downloading(let fraction):
            HStack(spacing: PhoneTheme.space3) {
                Text(PhoneMessages.phoneReadVoiceDownloading(percent: PhoneFormats.percent(fraction)))
                    .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
                    .accessibilityIdentifier("phone-read-voice-progress")
                Spacer(minLength: 0)
                action(PhoneMessages.phoneReadVoiceCancel(), "phone-read-voice-cancel") { store.cancel() }
            }
        case .preparing:
            Text(PhoneMessages.phoneReadVoicePreparing()).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
                .accessibilityIdentifier("phone-read-voice-preparing")
        case .ready:
            action(PhoneMessages.phoneReadVoiceDelete(), "phone-read-voice-delete") { store.delete() }
        case .failed(let why):
            VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                Text(why == .prepare ? PhoneMessages.phoneReadVoiceFailedSetup() : PhoneMessages.phoneReadVoiceFailedDownload())
                    .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("phone-read-voice-failed")
                action(PhoneMessages.phoneReadVoiceDownload(size: Self.size), "phone-read-voice-download") { store.download() }
            }
        }
    }

    private func step(_ by: Int) -> KeyPress.Result {
        let all = CardVoiceChoice.allCases, at = all.firstIndex(of: choice.wrappedValue) ?? 0
        saved = all[min(max(at + by, 0), all.count - 1)].rawValue
        return .handled
    }

    /// Tab reaches the button and Return or Space presses it.
    private func action(_ title: String, _ id: String, _ run: @escaping () -> Void) -> some View {
        Button(title, action: run)
            .font(PhoneFont.callout).tint(PhoneTheme.accent)
            .frame(minHeight: 44, alignment: .leading)
            .focusable().focused($focus, equals: .action)
            .onKeyPress(.return) { run(); return .handled }
            .onKeyPress(.space) { run(); return .handled }
            .overlay { if focus == .action { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
            .accessibilityIdentifier(id)
    }

    static func name(_ choice: CardVoiceChoice) -> String {
        switch choice {
        case .phone: PhoneMessages.phoneReadVoicePhone()
        case .tinyVocaF2: PhoneMessages.phoneReadVoiceFemale()
        case .tinyVocaM2: PhoneMessages.phoneReadVoiceMale()
        }
    }

    private static var size: String {
        ByteCountFormatter.string(fromByteCount: TinyVocaStore.release.bytes, countStyle: .file)
    }
}
