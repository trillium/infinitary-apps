import InfinitaryKit
import SwiftUI
import UIKit

extension PhoneModel {
    /// The app's scene went to the background. Telling the model so (`active(false)`) ends the call that is on and
    /// closes the connection once iOS's background time is over. A call that Keep a call going in the background holds
    /// needs both for as long as it is on, so the model hears that the app left only once that call is over
    /// (`PhoneCallAway`), and never when the app came back to the screen first.
    func leftScreen() {
        PhoneCallAway.shared.left(connection?.call, stillAway: { UIApplication.shared.applicationState == .background }) { [weak self] in
            self?.active(false)
        }
    }

    /// Tells the one reader of cards aloud how to ask whether a call is on, which it does before it touches the phone's
    /// sound session (`CardReader.onCall`): a call's sound is what keeps the app running off screen.
    func readingsHearCalls() {
        CardReader.shared.onCall = { [weak self] in self?.connection?.call.on ?? false }
    }
}

/// The last two of this device's switches under Settings → Appearance: Show a pin on each task, then Keep a call going
/// in the background, with the arrows between them.
struct PhonePinAndBackgroundCallRows: View {
    let device: String
    let pin: FocusState<Bool>.Binding
    @FocusState private var call: Bool

    var body: some View {
        PhoneRecordPinRow(device: device, focused: pin)
            .onKeyPress(.downArrow) { call = true; return .handled }
        PhoneBackgroundCallRow(device: device, focused: $call, above: pin)
    }
}

/// Keep a call going in the background (`PhoneBackgroundCall`): this device's own switch, on until a person turns it
/// off, and this row is its one writer. The app reads it each time it leaves the screen, so a turn of the switch counts
/// from the next time it does. Tab, or the down arrow from Show a pin on each task, reaches it; Return or Space turns
/// it, and the up arrow goes back to the pin's switch.
struct PhoneBackgroundCallRow: View {
    let device: String
    let focused: FocusState<Bool>.Binding
    /// The record pin's switch, the row the up arrow goes back to.
    let above: FocusState<Bool>.Binding
    @State private var on = PhoneBackgroundCall.saved()

    private static let place = "phone-background-call"

    var body: some View {
        ScrollViewReader { scroller in
            VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                HStack(spacing: PhoneTheme.space3) {
                    Text(PhoneMessages.phoneBackgroundCall()).font(PhoneFont.headline)
                    Spacer(minLength: 0)
                    Toggle(PhoneMessages.phoneBackgroundCall(), isOn: $on)
                        .labelsHidden().tint(PhoneTheme.accent)
                        .focusable().focused(focused)
                        .onKeyPress(.return) { on.toggle(); return .handled }
                        .onKeyPress(.space) { on.toggle(); return .handled }
                        .onKeyPress(.upArrow) { above.wrappedValue = true; return .handled }
                        .overlay { if focused.wrappedValue { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
                        .accessibilityIdentifier(Self.place)
                        .onChange(of: on) { _, on in PhoneBackgroundCall.save(on) }
                }
                .padding(.top, PhoneTheme.space3)
                Text(PhoneMessages.phoneBackgroundCallScope(device: device))
                    .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("phone-background-call-scope")
            }
            .id(Self.place)
            // The row stands past the foot of the sheet, and focus alone scrolls nothing.
            .onChange(of: focused.wrappedValue) { _, reached in
                if reached { withAnimation(.easeOut(duration: PhoneTheme.fadeSeconds)) { scroller.scrollTo(Self.place, anchor: .center) } }
            }
        }
    }
}
