import InfinitaryKit
import SwiftUI

/// The captain's pick "Direction 1: Maximize card, as on the Mac": the card's size control, just before its minus,
/// wherever a side panel shares the window with Home's card, an open iPhone Duo or an iPad on its side. It reads
/// Maximize card with outward arrows; maximized, the card takes Home's room and the control reads Restore card with
/// inward arrows (the Mac's `CardSize.tsx`). The choice is this device's own (`PhoneCardMaximized`), so it holds from
/// card to card, through turns and folds and after a relaunch, until Restore. Where the card already has the window,
/// an iPhone, a closed Duo or an iPad upright, the control does not show. A change of size is a cut, as on the Mac.
struct PhoneCardSizeButton: View {
    @Environment(PhoneAppearance.self) private var appearance: PhoneAppearance?
    @Environment(PhoneMessageContext.self) private var messageContext

    var body: some View {
        if messageContext.cardSizeOffered, let appearance {
            let maximized = appearance.cardMaximized
            Button { appearance.cardMaximized.toggle() } label: {
                Label(maximized ? PhoneMessages.uiCardRestore() : PhoneMessages.uiCardMaximize(),
                      systemImage: maximized ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right")
                    .labelStyle(.iconOnly).frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .accessibilityIdentifier("card-size")
        }
    }
}

/// Show on computer: the card comes to the front of the computer's window. It shows only while the computer offers it
/// (`card-send-forward`), dims out of reach, reads "On your computer" with a check for two seconds after a press and
/// keeps a refusal beside it until the next press.
struct PhoneCardShowOnComputerButton: View {
    let session: ReadOnlySession
    let cardID: String
    @State private var sentAt: Date?
    @State private var refusal: String?

    var body: some View {
        if session.homeTakesSentCards {
            HStack(spacing: 0) {
                if let refusal {
                    Text(refusal).font(PhoneFont.micro).foregroundStyle(PhoneTheme.muted).lineLimit(1)
                        .accessibilityIdentifier("card-send-refusal")
                }
                Button { send() } label: {
                    Label(sentAt == nil ? PhoneMessages.phoneCardShowOnComputer() : PhoneMessages.phoneCardOnYourComputer(),
                          systemImage: sentAt == nil ? "desktopcomputer" : "checkmark")
                        .labelStyle(.iconOnly).frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                }
                .disabled(!session.canChange)
                .accessibilityIdentifier("card-show-on-computer")
            }
        }
    }

    private func send() {
        refusal = nil
        Task {
            do {
                try await session.sendToComputer(cardID)
                sentAt = Date()
                try? await Task.sleep(for: .seconds(2))
                sentAt = nil
            } catch {
                refusal = (error as? PhoneRequestError)?.words ?? PhoneMessages.uiCardSendFailed()
            }
        }
    }
}
