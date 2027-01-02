import InfinitaryKit
import SwiftUI
import UIKit

/// The Notifications page of the fork's own iPhone builds (`PhoneOwnPush`): this device's own switch, on until a person
/// turns it off, over one line that says whether cards arrive while Infinitary is closed and, where they do not, what is
/// missing. iOS's own question and setting stay the button's, as on the App Store app's page (`PhonePushSection`). The
/// page opens on the switch: Return or Space turns it, and Tab goes on to the button.
struct PhoneOwnPushSection: View {
    let session: ReadOnlySession
    let pushes: PhonePushes
    private let own = PhoneOwnPush.shared
    @Environment(\.openURL) private var openURL
    @FocusState private var focused: Bool

    private var mac: String { session.mac.name }

    init(session: ReadOnlySession, pushes: PhonePushes) { self.session = session; self.pushes = pushes }

    var body: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(spacing: PhoneTheme.space3) {
                Text(PhoneMessages.phoneOwnPush()).font(PhoneFont.headline)
                Spacer(minLength: 0)
                Toggle(PhoneMessages.phoneOwnPush(), isOn: Binding(get: { own.on }, set: { turn($0) }))
                    .labelsHidden().tint(PhoneTheme.accent)
                    .focusable().focused($focused)
                    .onKeyPress(.return) { turn(!own.on); return .handled }
                    .onKeyPress(.space) { turn(!own.on); return .handled }
                    .overlay { if focused { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
                    .accessibilityIdentifier("phone-own-push")
            }
            Text(line).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("phone-own-push-line")
            if own.on, !older {
                PhoneChoiceRow {
                    if pushes.permission == .notAsked {
                        Button(PhoneMessages.phonePushTurnOn()) { Task { await pushes.turnOn() } }
                            .buttonStyle(PhoneChoiceStyle(.primary)).accessibilityIdentifier("push-settings-turn-on")
                    } else {
                        Button(PhoneMessages.phoneSettingsNotificationsOpen()) {
                            if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                        }.buttonStyle(PhoneChoiceStyle(.secondary)).accessibilityIdentifier("push-open-settings")
                    }
                }
            }
        }
        .onAppear { focused = true }
        .accessibilityElement(children: .contain).accessibilityIdentifier("push-section")
    }

    private func turn(_ on: Bool) { Task { await own.turn(on, pushes: pushes) } }

    /// A computer that answered without naming its key, or whose welcome takes no pushes, is from before it could send
    /// here; one out of reach has said nothing yet.
    private var older: Bool { own.computer == .older || (session.contact == "in-reach" && !session.homeTakesPushes) }

    private var line: String {
        guard own.on else { return PhoneMessages.phoneOwnPushOff() }
        if older { return PhoneMessages.phoneSettingsNotificationsUpdate(computer: mac) }
        switch pushes.permission {
        case .on where own.computer == .noKey: return PhoneMessages.phoneOwnPushNoKey(computer: mac, device: phoneDeviceName)
        case .on: return PhoneMessages.phoneSettingsNotificationsOn(computer: mac, device: phoneDeviceName)
        case .off: return PhoneMessages.phoneSettingsNotificationsOff(computer: mac, device: phoneDeviceName)
        case .notAsked, nil: return PhoneMessages.phoneOwnPushNotAsked(computer: mac, device: phoneDeviceName)
        }
    }
}
