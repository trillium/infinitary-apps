import InfinitaryKit
import SwiftUI

extension ReadOnlySession {
    /// `key` as this device draws it: with its project's name while Write task keys with project names is on
    /// (`PhoneTaskKeyNames`), so the card head and the record tell the project apart without a press.
    func drawnTaskKey(_ key: String, named: Bool) -> String {
        named ? PhoneTaskKeyNames.drawn(key, parts: taskKeyProjects.parts) : key
    }

    /// `text` with each key in it drawn as `drawnTaskKey` draws one, for words written around keys, such as the record's
    /// Waiting on banner.
    func drawnTaskKeys(in text: String, named: Bool) -> String {
        named ? PhoneTaskKeyNames.drawn(in: text, parts: taskKeyProjects.parts) : text
    }
}

/// The captain's choice for a long project name the card bar cuts, such as `firstmate-sh…`: while the switch is on,
/// the card's head names its task's project in full on a line of its own under the bar, which wraps instead.
struct PhoneCardProjectLine: View {
    let session: ReadOnlySession
    let key: String?
    let named: Bool

    var body: some View {
        if named, let key, let name = session.taskKeyProjects.name(ofKey: key) {
            Text(name).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
                .accessibilityLabel(PhoneMessages.phoneRecordProject()).accessibilityValue(name)
                .accessibilityIdentifier("card-project")
        }
    }
}

/// Settings → Appearance's Write task keys with project names: this device's own switch, on until a person turns it
/// off, saved beside Theme and never sent to the computer, whose own switch stays as it is. Tab reaches it; Return or
/// Space turns it.
struct PhoneTaskKeyNamesRow: View {
    @Bindable var appearance: PhoneAppearance
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(spacing: PhoneTheme.space3) {
                Text(PhoneMessages.settingsAppearanceTaskKeyNames()).font(PhoneFont.headline)
                Spacer(minLength: 0)
                Toggle(PhoneMessages.settingsAppearanceTaskKeyNames(), isOn: $appearance.taskKeyNames)
                    .labelsHidden().tint(PhoneTheme.accent)
                    .focusable().focused($focused)
                    .onKeyPress(.return) { appearance.taskKeyNames.toggle(); return .handled }
                    .onKeyPress(.space) { appearance.taskKeyNames.toggle(); return .handled }
                    .overlay { if focused { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
                    .accessibilityIdentifier("phone-task-key-names")
            }
            .padding(.top, PhoneTheme.space3)
            Text(PhoneMessages.settingsAppearanceTaskKeyNamesDescription())
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }
}
