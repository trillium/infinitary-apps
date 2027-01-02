import InfinitaryKit
import SwiftUI

/// Settings' switch for lighting each sentence as it is read aloud (docs/ios.md, "The sentence being said"), this device's
/// own and on at first, shown under Read cards aloud while that is on. It is one of `PhoneDeviceSwitchRow`'s rows.
struct ReadHighlightRow: View {
    @Bindable private var reader = CardReader.shared
    let focused: FocusState<Bool>.Binding
    let above: FocusState<Bool>.Binding

    var body: some View {
        PhoneDeviceSwitchRow(title: PhoneMessages.phoneReadHighlight(), scope: PhoneMessages.phoneReadHighlightHint(),
                             place: "phone-read-highlight", on: $reader.highlights, focused: focused, above: above)
    }
}
