import Foundation
import InfinitaryGlance
import Observation

/// Card pushes to the fork's own iPhone builds (docs/phone-push.md, "The fork's own iPhone builds"), the captain's "Fix
/// this for our release". Infinitary's relay can push only to the App Store app, so one of these builds writes its own
/// grant where the App Store app asks the relay for one, and its computer posts each sealed card to Apple itself. The
/// rest, from the one ask to opening a card, is `PhonePushes`' own. Under the fork's rule it ships on, behind this
/// device's own switch on Settings → This phone → Notifications, which is never sent to the computer.
@MainActor @Observable public final class PhoneOwnPush {
    public static let shared = PhoneOwnPush()

    /// What the computer last said of its side: it holds the Apple push key, it has none yet, or it is from before it
    /// could send to these builds.
    public enum Computer: Equatable, Sendable { case ready, noKey, older }

    static let key = "phone-own-push"

    /// The switch: off, this phone tells its computer to send it nothing, as it does while notifications are off in iOS.
    public private(set) var on: Bool
    /// Nil until a computer answers this run.
    public private(set) var computer: Computer?
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let variant: PhoneVariant

    init(variant: PhoneVariant = .current, defaults: UserDefaults = .standard) {
        self.variant = variant
        self.defaults = defaults
        on = defaults.object(forKey: Self.key) as? Bool ?? true
    }

    /// Nothing can arrive though iOS allows it, since the computer cannot send.
    public var blocked: Bool { variant.ownPushes && (computer == .noKey || computer == .older) }

    /// Turns the switch and tells the computer in reach at once, through the same hand-over each open makes.
    public func turn(_ on: Bool, pushes: PhonePushes) async {
        self.on = on
        defaults.set(on, forKey: Self.key)
        await pushes.opened()
    }

    /// Reads what the computer's answer says of its side, and answers whether it kept the registration. A hand-over of
    /// null, and a grant Apple refused, say nothing of it.
    public func heard(_ answer: PhonePushAnswer) -> Bool {
        guard answer.kept else { return false }
        computer = switch answer.own {
        case "ready": .ready
        case "no-key": .noKey
        default: .older
        }
        return true
    }

    /// `base` as one of these builds needs it, and unchanged in the App Store app: the switch off reads as notifications
    /// off, and nothing is posted to the relay. The grant this phone writes arrives as the relay's would (`arrived`).
    public func effects(over base: PhonePushEffects, arrived: @escaping @MainActor ([AnyHashable: Any]) async -> Void) -> PhonePushEffects {
        guard variant.ownPushes else { return base }
        var own = base
        own.permission = { self.on ? await base.permission() : .off }
        let build = variant.deviceSuffix ?? "alpha"
        own.post = { [now = base.now] url, body in
            // 404 is the answer of a relay that keeps no letters, which the phone takes for the end of a letter.
            guard url == PhonePush.register else { return 404 }
            guard let asked = try? JSONDecoder().decode([String: String].self, from: body), let token = asked["token"] else { return 400 }
            Task { @MainActor in
                await arrived([PhonePush.grantKey: Self.grant(build: build, token: token, expires: now().addingTimeInterval(Self.grantLasts))])
            }
            return 202
        }
        return own
    }

    /// As long as the relay's own grants last, so the phone renews this one by the same rule.
    static let grantLasts: TimeInterval = 30 * 86_400

    /// The relay's grant in shape, an expiry, a dot and 43 characters, which name the build and the start of the push
    /// address here; the computer reads the build from it (`ownPushBuild`, src/core/devices/fork_ownPush.ts).
    nonisolated static func grant(build: String, token: String, expires: Date) -> String {
        let name = "own-\(build)-"
        return "\(Int(expires.timeIntervalSince1970)).\(name)\(token.prefix(43 - name.count))"
    }

    /// The one-sentence ask: these pushes pass Apple alone.
    public static func askLine(computer: String, device: String) -> String {
        shared.variant.ownPushes ? PhoneMessages.phoneOwnPushAskLine(computer: computer, device: device)
            : PhoneMessages.phonePushAskLine(computer: computer, device: device)
    }
}
