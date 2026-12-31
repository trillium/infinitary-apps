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

/// Keep a call going in the background (`PhoneBackgroundCall`): this device's own switch, on until a person turns it
/// off, and this row is its one writer. The app reads it each time it leaves the screen, so a turn of the switch counts
/// from the next time it does.
struct PhoneBackgroundCallRow: View {
    let device: String
    let focused: FocusState<Bool>.Binding
    /// The record pin's switch, the row the up arrow goes back to.
    let above: FocusState<Bool>.Binding
    @State private var on = PhoneBackgroundCall.saved()

    var body: some View {
        PhoneDeviceSwitchRow(title: PhoneMessages.phoneBackgroundCall(), scope: PhoneMessages.phoneBackgroundCallScope(device: device),
                             place: "phone-background-call", on: $on, focused: focused, above: above)
            .onChange(of: on) { _, on in PhoneBackgroundCall.save(on) }
    }
}
