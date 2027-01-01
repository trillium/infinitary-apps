import InfinitaryKit
import SwiftUI

extension View {
    /// Adds what the fork needs of the whole workspace (`PhoneWorkspaceSignals`) and boxes the result.
    ///
    /// `PhoneWorkspace.body` stands under everything the workspace first draws, and each modifier in it keeps a copy of
    /// the view it wraps on the main thread's stack. The workspace's tabs are about 14 KB, so the fork's layers in line
    /// there took a Debug build to the end of a phone's 1,008 KB, and the phone checks' app closed as Home drew. Boxed,
    /// the tabs are a pointer to every modifier after this one (docs/ios.md, "The main thread's stack").
    func phoneWorkspaceSignals(
        session: ReadOnlySession, context: PhoneMessageContext, maximized: Bool, goHome: @escaping () -> Void
    ) -> AnyView {
        AnyView(modifier(PhoneWorkspaceSignals(session: session, context: context, maximized: maximized, goHome: goHome)))
    }
}

/// What the fork adds to the whole workspace: the hats, the front card the computer's screens hear of, and the first
/// mate's window commands. A new thing the fork needs of the workspace goes in here, never on `PhoneWorkspace.body`.
private struct PhoneWorkspaceSignals: ViewModifier {
    let session: ReadOnlySession
    let context: PhoneMessageContext
    /// The shown card takes Home's room, by the captain's choice or a program's ask.
    let maximized: Bool
    /// Brings Home forward, in its tab or beside the sidebar.
    let goHome: () -> Void
    @Environment(\.scenePhase) private var scenePhase
    @State private var hats = PhoneHats()

    func body(content: Content) -> some View {
        content
            .modifier(PhoneHatsHost(session: session, hats: hats))
            // The card this screen shows in front, as a program reads the screens (docs/screens.md).
            .modifier(PhoneScreenFrontReport(session: session, context: context, active: scenePhase == .active, maximized: maximized))
            // FORK-446: the first mate's window commands reach Home, the message box and Tasks through here.
            .onAppear {
                context.runs.session = session
                session.windowRuns.screen = context.runs
                context.runs.goHome = goHome
            }
            .onDisappear { context.runs.goHome = nil }
    }
}

private struct PhoneScreenFront: Equatable {
    let card: String?
    let visible: Bool
}

/// Says the front card to the computer's screens, has an open task record leave for a card `show_card` brings, and ends a
/// program's size with its card. It reads the card here, since a workspace reading it draws all of Home again at each card
/// that comes up (docs/ios.md, "What may run on the main thread").
private struct PhoneScreenFrontReport: ViewModifier {
    let session: ReadOnlySession
    let context: PhoneMessageContext
    let active: Bool
    let maximized: Bool

    /// Home's shown card from the computer's stack, while Home shows and no task record stands over it, and whether the
    /// app is in the foreground: what the computer's screens hear of this one.
    private var screenFront: PhoneScreenFront {
        var card: String?
        if context.cardsVisible, context.taskID == nil, case .current(let id) = context.card { card = id }
        return PhoneScreenFront(card: card, visible: active)
    }

    func body(content: Content) -> some View {
        content.onChange(of: screenFront, initial: true) { _, front in session.screens.show(card: front.card, visible: front.visible) }
            // `show_card` reaches Home through the session, not the run bridge that `show` and `cards.go-to` take.
            .onChange(of: session.programShows) { context.recordLeaves += 1 }
            .onChange(of: maximized, initial: true) { _, maximized in context.cardMaximized = maximized }
            .onChange(of: context.card) { _, card in
                if let asked = context.askedSize, card != .current(asked.card) { context.askedSize = nil }
            }
    }
}
