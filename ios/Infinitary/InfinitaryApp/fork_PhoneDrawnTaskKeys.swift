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
