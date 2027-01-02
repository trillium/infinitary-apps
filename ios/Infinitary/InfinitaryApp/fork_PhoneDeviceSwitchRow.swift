import InfinitaryKit
import SwiftUI

/// The last of this device's switches under Settings → Appearance: Show a pin on each task, Keep a call going in the
/// background, then Link tasks and cards in messages, with the arrows between them.
struct PhoneLastDeviceSwitches: View {
    let device: String
    let pin: FocusState<Bool>.Binding
    @FocusState private var call: Bool
    @FocusState private var links: Bool
    @FocusState private var canvas: Bool

    var body: some View {
        PhoneRecordPinRow(device: device, focused: pin)
            .onKeyPress(.downArrow) { call = true; return .handled }
        PhoneBackgroundCallRow(device: device, focused: $call, above: pin)
            .onKeyPress(.downArrow) { links = true; return .handled }
        PhoneMessageLinksRow(device: device, focused: $links, above: $call)
            .onKeyPress(.downArrow) { canvas = true; return .handled }
        PhoneCardCanvasRow(device: device, focused: $canvas, above: $links)
    }
}

/// Open card pictures on the canvas (`PhoneCardCanvas`), on until a person turns it off: the next tap on a
/// picture of a card body opens the picture viewer instead.
struct PhoneCardCanvasRow: View {
    let device: String
    let focused: FocusState<Bool>.Binding
    let above: FocusState<Bool>.Binding
    @AppStorage(PhoneCardCanvas.key) private var on = PhoneCardCanvas.shipped

    var body: some View {
        PhoneDeviceSwitchRow(title: PhoneMessages.phoneCardCanvasSetting(), scope: PhoneMessages.phoneCardCanvasSettingScope(device: device),
                             place: "phone-card-canvas", on: $on, focused: focused, above: above)
    }
}

/// Link tasks and cards in messages (`PhoneMessageLinks`), on until a person turns it off: a message on screen follows
/// the turn at once.
struct PhoneMessageLinksRow: View {
    let device: String
    let focused: FocusState<Bool>.Binding
    let above: FocusState<Bool>.Binding
    @AppStorage(PhoneMessageLinks.key) private var on = PhoneMessageLinks.shipped

    var body: some View {
        PhoneDeviceSwitchRow(title: PhoneMessages.phoneMessageLinks(), scope: PhoneMessages.phoneMessageLinksScope(device: device),
                             place: "phone-message-links", on: $on, focused: focused, above: above)
    }
}

/// One of this device's own switches: its title and switch, then a line saying what it does and whose it is. Tab, or the
/// down arrow from the row above, reaches it; Return or Space turns it, and the up arrow goes back.
struct PhoneDeviceSwitchRow: View {
    let title: String
    let scope: String
    /// The switch's accessibility identifier, and `-scope` after it the line's.
    let place: String
    let on: Binding<Bool>
    let focused: FocusState<Bool>.Binding
    let above: FocusState<Bool>.Binding

    var body: some View {
        ScrollViewReader { scroller in
            VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                HStack(spacing: PhoneTheme.space3) {
                    Text(title).font(PhoneFont.headline)
                    Spacer(minLength: 0)
                    Toggle(title, isOn: on)
                        .labelsHidden().tint(PhoneTheme.accent)
                        .focusable().focused(focused)
                        .onKeyPress(.return) { on.wrappedValue.toggle(); return .handled }
                        .onKeyPress(.space) { on.wrappedValue.toggle(); return .handled }
                        .onKeyPress(.upArrow) { above.wrappedValue = true; return .handled }
                        .overlay { if focused.wrappedValue { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
                        .accessibilityIdentifier(place)
                }
                .padding(.top, PhoneTheme.space3)
                Text(scope)
                    .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier(place + "-scope")
            }
            .id(place)
            // The row stands past the foot of the sheet, and focus alone scrolls nothing.
            .onChange(of: focused.wrappedValue) { _, reached in
                if reached { withAnimation(.easeOut(duration: PhoneTheme.fadeSeconds)) { scroller.scrollTo(place, anchor: .center) } }
            }
        }
    }
}
