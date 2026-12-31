import Foundation
import Observation

/// The captain's ask for the iPhone, that a call go on after the app is minimized: a call with the first mate goes on
/// while Infinitary is off screen, behind Keep a call going in the background, this device's own switch under
/// Settings → Appearance. Under the fork's rule it ships on, is saved beside Theme and is never sent to the computer.
/// Off, a call ends as the app leaves the screen, as upstream's does.
public enum PhoneBackgroundCall {
    static let key = "phone-background-call"

    public static func saved(in defaults: UserDefaults = .standard) -> Bool {
        defaults.object(forKey: key) as? Bool ?? true
    }

    public static func save(_ on: Bool, in defaults: UserDefaults = .standard) {
        defaults.set(on, forKey: key)
    }

    /// Whether a call at `stage` goes on as the app leaves the screen. Only one whose sound is open does: iOS lets no
    /// app open its microphone from the background, so a call still connecting could never come on there.
    public static func holds(_ stage: PhoneCall.Stage, switchedOn: Bool) -> Bool {
        switchedOn && stage == .live
    }
}

/// Decides when the app takes its leave of the screen. Leaving ends a call and, once iOS's background time is over,
/// closes the connection to the computer, so while a call goes on off screen the app's leave waits for that call's end.
@MainActor public final class PhoneCallAway {
    public static let shared = PhoneCallAway()

    /// Counts the times the app left the screen: a watch from an earlier time says nothing.
    private var trip = 0

    public init() {}

    /// The app left the screen. `leave` runs now, unless `call` goes on there (`PhoneBackgroundCall.holds`); then it
    /// runs once, when that call is over, and only if `stillAway` says the app has not come back meanwhile.
    public func left(_ call: PhoneCall?, switchedOn: Bool = PhoneBackgroundCall.saved(),
                     stillAway: @escaping @MainActor () -> Bool, leave: @escaping @MainActor () -> Void) {
        trip += 1
        guard let call, PhoneBackgroundCall.holds(call.stage, switchedOn: switchedOn) else { leave(); return }
        watch(call, trip: trip, stillAway: stillAway, leave: leave)
    }

    private func watch(_ call: PhoneCall, trip: Int, stillAway: @escaping @MainActor () -> Bool, leave: @escaping @MainActor () -> Void) {
        // Observation says once that the call's stage is about to change, so each change is read after it and watched again.
        withObservationTracking { _ = call.on } onChange: { [weak self] in
            Task { @MainActor in
                guard let self, self.trip == trip else { return }
                if call.on { self.watch(call, trip: trip, stillAway: stillAway, leave: leave) } else if stillAway() { leave() }
            }
        }
    }
}
