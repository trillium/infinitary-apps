import InfinitaryKit
import SwiftUI

/// Settings' voice for reading a card aloud (docs/ios.md, "The tiny-voca voice"): the phone's own voice, or tiny-voca's
/// female or male voice, which is downloaded once and then runs on the phone. Shown under Read cards aloud while it is on.
/// Choosing a tiny-voca voice starts its download; the phone's own voice speaks until the voice is prepared.
struct ReadVoiceRow: View {
    @AppStorage(CardVoiceChoice.key) private var saved = CardVoiceChoice.phone.rawValue
    private let store = TinyVocaStore.shared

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

    private func action(_ title: String, _ id: String, _ run: @escaping () -> Void) -> some View {
        Button(title, action: run)
            .font(PhoneFont.callout).tint(PhoneTheme.accent)
            .frame(minHeight: 44, alignment: .leading)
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
