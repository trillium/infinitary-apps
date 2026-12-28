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
