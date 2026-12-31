import InfinitaryKit
import SwiftUI

/// Read cards aloud in Settings → Appearance: this device's own switch, on until a person turns it off (docs/ios.md,
/// "Reading a card aloud"). While it is off the card shows no speaker button, ⌥⌘S does nothing, no message offers Read
/// aloud, and the Siri phrase says reading is off. Return or Space turns it. The sheet keeps the row's focus, which
/// its arrow walk moves.
struct PhoneReadCardsAloudRow: View {
    let focused: FocusState<Bool>.Binding
    @AppStorage(CardReader.enabledKey) private var readCardsAloud = true

    var body: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(spacing: PhoneTheme.space3) {
                Text(PhoneMessages.phoneReadSetting()).font(PhoneFont.headline)
                Spacer(minLength: 0)
                Toggle(PhoneMessages.phoneReadSetting(), isOn: $readCardsAloud)
                    .labelsHidden().tint(PhoneTheme.accent)
                    .focusable().focused(focused)
                    .onKeyPress(.return) { readCardsAloud.toggle(); return .handled }
                    .onKeyPress(.space) { readCardsAloud.toggle(); return .handled }
                    .overlay { if focused.wrappedValue { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
                    .accessibilityIdentifier("phone-read-cards-aloud")
                    // The switch's one writer stops a reading itself: a reply or thread message read with no card pane mounted has no pane to hear it go off.
                    .onChange(of: readCardsAloud) { _, on in if !on { CardReader.shared.handle(.switchedOff) } }
            }
            .padding(.top, PhoneTheme.space3)
            Text(PhoneMessages.phoneReadSettingHint())
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }
}
