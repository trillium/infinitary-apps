import Foundation

/// The phone's side of the screens a connected program sees (docs/screens.md): what Home shows in front, said to a
/// computer whose welcome lists `screens`, a card a program brings to the front, and a press drawn before it leaves.
extension ReadOnlySession {
    /// The sample's screen keeps an id of its own, so a program never mistakes it for this device's real screen.
    func makeScreens(sample: Bool) -> PhoneScreens {
        PhoneScreens(
            screen: sample ? "phone-sample" : PhoneScreens.savedScreen(),
            send: { [weak self] shown in
                guard let self else { throw PhoneError.unavailable }
                _ = try await self.ask(.screenShown, [shown])
            },
            canSend: { [weak self] in self?.homeKeepsScreens == true && self?.canChange == true })
    }

    /// The cards the phone holds changed: a press on a card that left ends, and a card a program brought to the front
    /// before the phone read it shows now.
    func screenCards(_ open: [PhoneCard]) {
        screens.cards(Set(open.map(\.id)))
        if let id = frontWaiting { bringToFront(id) }
    }

    /// A program the captain allowed brings a card to this screen's front or presses one of its buttons.
    func heardScreens(_ payload: Any?) {
        guard homeKeepsScreens, let payload, let value = try? PhoneJSON.read(payload),
              let front = screens.heard(value) else { return }
        bringToFront(front)
    }

    /// A program brings an open card to Home's front, as a push's tap does; one the phone has not read yet waits for the
    /// cards that hold it, and one that closed meanwhile is never shown as a past card.
    private func bringToFront(_ id: String) {
        guard syncedCards.contains(where: { $0.id == id }) else { frontWaiting = id; return }
        frontWaiting = nil
        pushOpens += 1; showCardID = id
    }
}
