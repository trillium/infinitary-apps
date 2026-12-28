import InfinitaryKit
import SwiftUI

/// FORK-1503 (`PhoneRoomier`): whether Home's cards run the whole width of the screen. The stage sets it for every card
/// it draws, so a card's surface, corners, text inset and head follow it without each asking the workspace.
private struct PhoneFullWidthKey: EnvironmentKey { static let defaultValue = false }
private struct PhoneControlsWidthKey: EnvironmentKey { static let defaultValue: CGFloat = 0 }

extension EnvironmentValues {
    var phoneFullWidthCards: Bool {
        get { self[PhoneFullWidthKey.self] }
        set { self[PhoneFullWidthKey.self] = newValue }
    }

    /// The width of the floating button group at the screen's top right, which a card's first head line leaves free.
    var phoneControlsWidth: CGFloat {
        get { self[PhoneControlsWidthKey.self] }
        set { self[PhoneControlsWidthKey.self] = newValue }
    }
}

/// The shown card's buttons, handed up to the stage so they stand in the screen's own top right corner, on top of the
/// card row and deck, and stay put as the cards slide under them. A preference, because the buttons' actions belong to
/// the card's pane, and the row moves the pane.
/// `@unchecked Sendable` only so the preference's static default compiles under strict concurrency: the view is built and
/// read on the main actor alone.
struct PhoneFloatingControls: Equatable, @unchecked Sendable {
    let card: String
    let view: AnyView

    /// Never equal: the buttons' state (reading aloud, the card's changing) lives in the pane that drew them, which draws
    /// again whenever it changes, and a view cannot be compared.
    static func == (_: Self, _: Self) -> Bool { false }
}

struct PhoneFloatingControlsKey: PreferenceKey {
    static let defaultValue: PhoneFloatingControls? = nil
    static func reduce(value: inout PhoneFloatingControls?, nextValue: () -> PhoneFloatingControls?) { value = nextValue() ?? value }
}

/// Native glass on iOS 26, as the message box and the notice pill are; the app's raised fill and hairline elsewhere.
struct PhoneGlassCapsule: ViewModifier {
    @ViewBuilder func body(content: Content) -> some View {
        if #available(iOS 26, *) { content.glassEffect(.regular, in: Capsule()) } else {
            content.background(PhoneTheme.surface, in: Capsule())
                .overlay { Capsule().strokeBorder(PhoneTheme.line) }
                .shadow(color: .black.opacity(0.12), radius: 12, y: 6)
        }
    }
}

/// The stage's layer of floating buttons: one glass group, 33 points tall, 8 points in from the right edge and 6 under
/// the card's top, each button keeping its 44-point touch area.
struct PhoneFloatingControlsLayer: View {
    let controls: PhoneFloatingControls?
    @Binding var width: CGFloat

    var body: some View {
        if let controls {
            controls.view
                .frame(height: CGFloat(PhoneRoomier.controlsHeightPt))
                .padding(.horizontal, PhoneTheme.space2)
                .modifier(PhoneGlassCapsule())
                .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
                .padding(.top, CGFloat(PhoneRoomier.controlsTopPt)).padding(.trailing, CGFloat(PhoneRoomier.controlsInsetPt))
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
                .accessibilityElement(children: .contain).accessibilityIdentifier("card-controls")
                .id(controls.card)
        }
    }
}

extension PhoneCardPane {
    /// The text's inset from the screen's edge: the card's own padding, or 8 points when the card has no margin of its own.
    var inset: CGFloat { fullWidth ? CGFloat(PhoneRoomier.insetPt) : PhoneTheme.space4 }

    /// The card's corners: square when it runs the whole width.
    var cardShape: RoundedRectangle {
        RoundedRectangle(cornerRadius: fullWidth ? 0 : PhoneTheme.cardRadius, style: .continuous)
    }

    /// The room the content keeps at its foot for the count's pill, which floats over the card's bottom.
    var pillRoom: CGFloat {
        fullWidth ? CGFloat(PhoneRoomier.controlsHeightPt + PhoneRoomier.pillGapPt) + PhoneTheme.space2 : 0
    }

    /// Link counts, the menu, report, read aloud, the size control and the minus, in the order the head had them.
    func controlsGroup(_ side: CardSide) -> some View {
        HStack(spacing: 0) {
            if side == .face { PhoneCardShareControls(card: card, session: session) }
            reportButton(side)
            readAloudButton(side)
            PhoneCardSizeButton()
            putAsideButton(side)
        }
        .foregroundStyle(PhoneTheme.text)
    }

    /// What the shown card hands the stage: its buttons for the side that shows.
    var floatingControls: PhoneFloatingControls? {
        guard fullWidth, shown else { return nil }
        return PhoneFloatingControls(card: card.id, view: AnyView(controlsGroup(showsBack ? .back : .face)))
    }
}

extension EnvironmentValues {
    /// Opens Settings at its list, as the bar's Settings button does; the app view sets it.
    @Entry var phoneOpenSettingsList: @MainActor () -> Void = {}
}

extension PhoneMessageContext {
    /// Home's top bar (Settings, the tab strip, Filter and the project focus row) is away: until shown while Top bar
    /// hidden on Home is on, with the scroll while it is off. The keyboard and the message box's focus never bring it back
    /// while the switch is on, since the person typing wants the room.
    var topBarAway: Bool { barsRecede && topBar.away(hiddenOnHome: topBarHiddenOnHome, scrolledAway: barsAway) }

    /// A pull, a swipe up on the arrows or the message box, or a key shows the top bar where it starts hidden.
    func showTopBar() {
        guard barsRecede, topBarHiddenOnHome, !topBar.revealed else { return }
        withAnimation(barsMotion) { topBar.show() }
    }

    func toggleTopBar() {
        guard barsRecede, topBarHiddenOnHome else { return }
        withAnimation(barsMotion) { topBar.toggle() }
    }

    /// A drag on the arrows or the message box ended `translation` points down the screen from where it began.
    func swipedForTopBar(by translation: Double) {
        guard barsRecede, topBarHiddenOnHome else { return }
        var next = topBar
        if next.swiped(by: translation) { withAnimation(barsMotion) { topBar = next } }
    }
}

/// The strip and Settings carry Command-1 to -4 and Command-comma, and leave with the top bar, so while it is away those
/// keys do their work and show it: a tab key switches tabs, Command-comma opens Settings. Shift-Command-T shows or hides
/// the bar. They stand unseen, as the strip's do.
struct PhoneTopBarKeys: View {
    let tabs: [PhoneTab]
    @Binding var selection: PhoneTab
    @Environment(PhoneMessageContext.self) private var messageContext
    @Environment(\.phoneOpenSettingsList) private var openSettings

    var body: some View {
        if messageContext.topBarHiddenOnHome && messageContext.barsRecede {
            ZStack {
                Button(PhoneMessages.phoneWorkspaceTopBarToggle()) { messageContext.toggleTopBar() }
                    .keyboardShortcut("t", modifiers: [.command, .shift])
                if messageContext.topBarAway {
                    ForEach(tabs, id: \.self) { tab in
                        Button(tab.title) { selection = tab; messageContext.showTopBar() }.keyboardShortcut(tab.key, modifiers: .command)
                    }
                    Button(PhoneMessages.phoneCommonSettings()) { messageContext.showTopBar(); openSettings() }
                        .keyboardShortcut(",", modifiers: .command)
                }
            }
            .opacity(0).allowsHitTesting(false).accessibilityHidden(true)
        }
    }
}

/// One of Appearance's two roomier switches: a title, its switch with the arrow walk's stops, and its scope line.
struct PhoneRoomierSwitchRow: View {
    let title: String
    let scope: String
    @Binding var isOn: Bool
    let focus: FocusState<Bool>.Binding
    let up: () -> Void
    let down: (() -> Void)?
    let identifier: String

    var body: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(spacing: PhoneTheme.space3) {
                Text(title).font(PhoneFont.headline)
                Spacer(minLength: 0)
                Toggle(title, isOn: $isOn)
                    .labelsHidden().tint(PhoneTheme.accent)
                    .focusable().focused(focus)
                    .onKeyPress(.return) { isOn.toggle(); return .handled }
                    .onKeyPress(.space) { isOn.toggle(); return .handled }
                    .onKeyPress(.upArrow) { up(); return .handled }
                    .onKeyPress(.downArrow) { if let down { down(); return .handled }; return .ignored }
                    .overlay { if focus.wrappedValue { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
                    .accessibilityIdentifier(identifier)
            }
            .padding(.top, PhoneTheme.space3)
            Text(scope).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("\(identifier)-scope")
        }
    }
}
