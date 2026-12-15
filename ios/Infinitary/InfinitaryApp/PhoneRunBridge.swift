import InfinitaryKit
import SwiftUI

/// FORK-446: the phone's own screens as the first mate's window commands reach them (`PhoneWindowRuns`). Each screen
/// registers while it is on screen and the bridge moves them through the same code their buttons and links run, so a
/// command never has a path of its own.
@MainActor final class PhoneRunBridge: PhoneRunScreen {
    struct Cards { let ids: () -> [String]; let front: () -> String?; let page: (Int) -> Void }
    struct Record { let token: UUID; let tabs: () -> [String]; let shown: () -> String; let show: (String) -> Void }
    struct Pane { let card: String; let press: (PhoneRunButton) -> String? }

    private unowned let context: PhoneMessageContext
    weak var session: ReadOnlySession?
    var cards: Cards?
    var recordHooks: Record?
    var pane: Pane?
    /// Brings Home forward, which the workspace does for its tab or rail.
    var goHome: (() -> Void)?

    init(context: PhoneMessageContext) { self.context = context }

    var openCards: [String] { cards?.ids() ?? [] }
    var frontCard: String? { cards?.front() }
    var record: PhoneRunRecord? { recordHooks.map { PhoneRunRecord(tabs: $0.tabs(), shown: $0.shown()) } }
    var messageBoxAvailable: Bool { goHome != nil }
    var changeRefusal: String? { session?.canChange == true ? nil : PhoneWindowRun.Words.outOfReach }

    func canShow(card id: String) -> Bool {
        guard let session else { return false }
        return session.cards.contains { $0.id == id } || session.pastCards.contains { $0.id == id }
    }
    func page(_ delta: Int) { goHome?(); cards?.page(delta) }
    func show(card id: String) { session?.openCard(id) }
    func show(task key: String) -> Bool {
        guard let task = session?.board?.tasks.first(where: { $0.key == key || $0.id == key }) else { return false }
        context.pointTask = .init(id: task.id, record: true)
        return true
    }
    func show(tab id: String) { recordHooks?.show(id) }
    func focusMessageBox() { goHome?(); context.focusComposer = true }

    func button(_ kind: PhoneRunButton.Kind) -> PhoneRunButton? {
        guard let pane, let card = session?.cards.first(where: { $0.id == pane.card }) else { return nil }
        return PhoneRunButtons.button(kind, on: card)
    }
    func press(_ button: PhoneRunButton) async -> String? { pane?.press(button) }
}
