import Foundation

extension ReadOnlySession {
    /// Show on computer: the card comes to the front of the computer's window (`inf:cards:send-forward`). Throws what the
    /// computer refused with, such as a card no longer open, for the card to show.
    public func sendToComputer(_ id: String) async throws {
        let answer = try await ask(.sendForward, [.string(id), .string("computer")])
        if let refusal = answer["refusal"].text {
            throw PhoneRequestError(refusal == "not-open" ? PhoneMessages.uiCardSendNotOpen() : PhoneMessages.uiCardSendFailed())
        }
    }
}
