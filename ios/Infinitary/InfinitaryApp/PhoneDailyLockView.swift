import InfinitaryKit
import SwiftUI
import UIKit

/// The daily lock (docs/daily-lock.md): while the computer's day is unconfirmed, a window of its own covers
/// everything the app shows, sheets included, and what is under it keeps its place.
struct PhoneDailyLockCover: ViewModifier {
    let model: PhoneModel
    let appearance: PhoneAppearance
    @Environment(\.scenePhase) private var phase

    func body(content: Content) -> some View {
        let session = model.removed ? nil : model.shown
        content.background(PhoneDailyLockWindow(session: session?.dailyLock?.locked == true ? session : nil,
                                                appearance: appearance, phase: phase))
    }
}

private struct PhoneDailyLockWindow: UIViewRepresentable {
    /// The locked computer's session, nil while nothing is locked.
    let session: ReadOnlySession?
    let appearance: PhoneAppearance
    /// A window made by hand hears no scene phase, and the crew moves only while it is active.
    let phase: ScenePhase

    final class Coordinator {
        var session: ReadOnlySession?
        var appearance: PhoneAppearance?
        var phase = ScenePhase.active
        private var window: UIWindow?
        private var host: Host?

        @MainActor func follow(_ anchor: UIView) {
            guard let under = anchor.window else { return }
            guard let session, let appearance, let scene = under.windowScene else {
                guard let window else { return }
                window.isHidden = true
                self.window = nil
                host = nil
                under.makeKey()
                return
            }
            let root = AnyView(PhoneDailyLockView(session: session)
                .environment(appearance).environment(\.scenePhase, phase).font(PhoneFont.body).tint(PhoneTheme.accent)
                .foregroundStyle(PhoneTheme.text))
            host?.confirm = { Task { await session.confirmDailyLock() } }
            if let host {
                host.rootView = root
            } else {
                under.endEditing(true)
                let cover = UIWindow(windowScene: scene)
                cover.windowLevel = .alert + 1
                let made = Host(rootView: root)
                made.confirm = { Task { await session.confirmDailyLock() } }
                host = made
                cover.rootViewController = made
                cover.accessibilityViewIsModal = true
                window = cover
                cover.makeKeyAndVisible()
            }
            window?.overrideUserInterfaceStyle = under.overrideUserInterfaceStyle
        }
    }

    /// The cover's first responder. Return is a UIKit key command, as the card's chords are: a SwiftUI shortcut
    /// did not fire in this window, which is made by hand.
    final class Host: UIHostingController<AnyView> {
        var confirm: (() -> Void)?
        override var canBecomeFirstResponder: Bool { true }
        override var keyCommands: [UIKeyCommand]? {
            let command = UIKeyCommand(input: "\r", modifierFlags: [], action: #selector(confirmByKey))
            command.wantsPriorityOverSystemBehavior = true
            return [command]
        }
        @objc private func confirmByKey() { confirm?() }
        override func viewDidAppear(_ animated: Bool) { super.viewDidAppear(animated); becomeFirstResponder() }
    }

    final class Anchor: UIView {
        var moved: (() -> Void)?
        override func didMoveToWindow() { super.didMoveToWindow(); moved?() }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> Anchor {
        let anchor = Anchor()
        anchor.isUserInteractionEnabled = false
        anchor.isAccessibilityElement = false
        let coordinator = context.coordinator
        anchor.moved = { [weak anchor] in if let anchor { coordinator.follow(anchor) } }
        return anchor
    }

    func updateUIView(_ anchor: Anchor, context: Context) {
        context.coordinator.session = session
        context.coordinator.appearance = appearance
        context.coordinator.phase = phase
        context.coordinator.follow(anchor)
    }
}

/// The cover: the crew, the words and one button.
struct PhoneDailyLockView: View {
    let session: ReadOnlySession
    @State private var context = PhoneMessageContext()
    @State private var pan = PanReading()

    var body: some View {
        VStack(spacing: PhoneTheme.space3) {
            Spacer(minLength: 0)
            PhoneCrewScene(session: session, pan: pan)
                .environment(context)
                .frame(maxWidth: .infinity)
                .frame(height: 240)
                // No crewmate opens from under the lock, by touch or by a hardware keyboard's keys.
                .allowsHitTesting(false)
                .disabled(true)
                .accessibilityHidden(true)
            Spacer(minLength: 0)
            Text(PhoneMessages.phoneDailyLockTitle())
                .font(PhoneFont.title)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("daily-lock-title")
            Text(PhoneMessages.phoneDailyLockBody())
                .font(PhoneFont.subheadline).foregroundStyle(PhoneTheme.secondary)
            Button(PhoneMessages.phoneDailyLockConfirm()) { Task { await session.confirmDailyLock() } }
                .buttonStyle(PhoneChoiceStyle(.primary))
                .accessibilityIdentifier("daily-lock-confirm")
            Text(PhoneMessages.phoneDailyLockCrew(count: session.projectPills.working))
                .font(PhoneFont.caption).foregroundStyle(PhoneTheme.muted)
                .accessibilityIdentifier("daily-lock-crew")
            if let refusal = session.dailyLockRefusal {
                Text(refusal).font(PhoneFont.callout).foregroundStyle(PhoneTheme.warning)
                    .accessibilityIdentifier("daily-lock-refusal")
            }
        }
        .multilineTextAlignment(.center)
        .padding(PhoneTheme.space5)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        // The stage only hands the scene up; without this the cover has no crew drawn on it.
        .phoneSceneBackdrop()
        .background(PhoneTheme.background)
    }
}
