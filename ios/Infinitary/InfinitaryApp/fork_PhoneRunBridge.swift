import InfinitaryKit
import SwiftUI

/// FORK-446: the phone's own screens as the first mate's window commands reach them (`PhoneWindowRuns`). Each screen
/// registers while it is on screen and the bridge moves them through the same code their buttons and links run, so a
/// command never has a path of its own.
@MainActor final class PhoneRunBridge: PhoneRunScreen {
    struct Cards { let ids: () -> [String]; let front: () -> String?; let page: (Int) -> Void }
    struct Pane { let card: String; let press: (PhoneRunButton) -> String? }

    private unowned let context: PhoneMessageContext
    weak var session: ReadOnlySession?
    var cards: Cards?
    var pane: Pane?
    /// Brings Home forward, which the workspace does for its tab or rail.
    var goHome: (() -> Void)?

    init(context: PhoneMessageContext) { self.context = context }

    var openCards: [String] { cards?.ids() ?? [] }
    var frontCard: String? { cards?.front() }
    /// The open record's tabs and the one shown, as a call's voice reads them (`PhoneMessageContext.recordShown`).
    var record: PhoneRunRecord? { context.recordShown.map { PhoneRunRecord(tabs: $0.tabs, shown: $0.tab, task: taskNamed($0.task), id: $0.task) } }
    private func taskNamed(_ id: String) -> String { session?.board?.tasks.first { $0.id == id }?.key ?? id }
    var messageBoxAvailable: Bool { goHome != nil }
    var changeRefusal: String? { session?.canChange == true ? nil : PhoneWindowRun.Words.outOfReach }

    func canShow(card id: String) -> Bool {
        guard let session else { return false }
        return session.cards.contains { $0.id == id } || session.pastCards.contains { $0.id == id }
    }
    func page(_ delta: Int) { goHome?(); context.clearHome(forCard: true); cards?.page(delta) }
    /// A link to a card brings a put-aside one back first (`PhoneMessageContext.openCard`); one awaiting its author never
    /// shows, and a put-aside one cannot come back while the phone cannot change anything. What stands over Home makes way,
    /// as for a call's voice.
    func show(card id: String) -> PhoneRunGo {
        guard let session else { return .refused(PhoneWindowRun.Words.notRun) }
        if let card = session.cards.first(where: { $0.id == id }) {
            if card.awaiting != nil && card.sentBackAt == nil { return .refused(PhoneWindowRun.Words.notOnHome) }
            if card.minimized && !session.canChange { return .refused(PhoneWindowRun.Words.outOfReach) }
        }
        goHome?()
        context.openCard(id, in: session) { [context] in context.clearHome(forCard: true) }
        return .went
    }
    /// The task's record opens as a link to it does; a key the board left out may be closed work, so the closed rows are
    /// read first and the key is looked for again within the ask's time.
    func show(task key: String) async -> PhoneRunGo {
        guard let session, session.board != nil else { return .refused(PhoneWindowRun.Words.notRun) }
        func held() -> PhoneTask? { session.board?.tasks.first { $0.key == key || $0.id == key } }
        if held() == nil, session.board?.closedLeftOut != nil {
            session.readClosedRows()
            for _ in 0..<30 where held() == nil && session.board?.closedLeftOut != nil { try? await Task.sleep(for: .milliseconds(100)) }
            if held() == nil && session.board?.closedLeftOut != nil { return .refused(PhoneWindowRun.Words.notRun) }
        }
        guard let task = held() else { return .none }
        context.clearHome()
        context.pointTask = .init(id: task.id, record: true)
        return .went
    }
    /// The open record switches tab as it does for a call's voice (`PhoneMessageContext.voiceTab`).
    func show(tab id: String) { if let task = context.recordShown?.task { context.voiceTab = .init(task: task, tab: id) } }
    func focusMessageBox() { goHome?(); context.clearHome(); context.showMessageBox(); context.focusComposer = true }

    /// Decided from the card in front, which is known before its pane is drawn while the row still moves.
    func button(_ kind: PhoneRunButton.Kind) -> PhoneRunButton? {
        guard let front = cards?.front(), let card = session?.cards.first(where: { $0.id == front }) else { return nil }
        return PhoneRunButtons.button(kind, on: card)
    }
    func press(_ button: PhoneRunButton) async -> String? {
        guard let pane, pane.card == button.card else { return PhoneWindowRun.Words.notRun }
        return pane.press(button)
    }
}
