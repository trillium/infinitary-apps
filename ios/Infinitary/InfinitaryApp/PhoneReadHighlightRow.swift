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
