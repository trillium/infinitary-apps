import Foundation

/// A card's button a window run presses: the card, and the action's id, or none for a note's own Done.
public struct PhoneRunButton: Equatable, Sendable {
    public enum Kind: Sendable {
        case done, decline
        // i18n-exempt: read in a terminal beside the command's id, never on the phone
        public var named: String { self == .done ? "Done" : "Decline" }
    }
    public let kind: Kind
    public let card: String
    public let action: String?
    public init(kind: Kind, card: String, action: String?) { self.kind = kind; self.card = card; self.action = action }
}

/// The task record the phone shows: its tabs, in the strip's order, and the one open.
public struct PhoneRunRecord: Equatable, Sendable {
    public let tabs: [String]
    public let shown: String
    /// The task, by its key where the board has one.
    public let task: String?
    /// The task's own id, which a program may name it by as well.
    public let id: String?
    public init(tabs: [String], shown: String, task: String? = nil, id: String? = nil) {
        self.tabs = tabs; self.shown = shown; self.task = task; self.id = id
    }
    func isOf(_ named: String) -> Bool { named == task || named == id }
}

/// What a go-to move came to: it went, there is nothing by that name, or the phone cannot take it now, in words.
public enum PhoneRunGo: Equatable, Sendable { case went, none, refused(String) }

/// What the phone's own screens give a window run (`window-run-phone.md`): where it stands, and the moves its links
/// and buttons already make. The app implements it once; a test stands in for it.
@MainActor public protocol PhoneRunScreen: AnyObject {
    /// The cards Home pages through, in order, and the one in front.
    var openCards: [String] { get }
    var frontCard: String? { get }
    /// The task record shown, nil when none is.
    var record: PhoneRunRecord? { get }
    /// Whether Home's message box is on this screen to type in.
    var messageBoxAvailable: Bool { get }
    /// Why the phone cannot change anything now, nil when it can.
    var changeRefusal: String? { get }
    /// Whether a card by this id exists on the phone, open, put aside or ended, so the run can tell a name it does not
    /// know from a card it cannot show now.
    func canShow(card id: String) -> Bool
    func page(_ delta: Int)
    /// Brings the card to Home's front as a link to it does, which brings a put-aside card back first.
    func show(card id: String) -> PhoneRunGo
    /// A task by its key or its id, as a link to it opens its record, after reading the closed rows the board left out.
    func show(task key: String) async -> PhoneRunGo
    func show(tab id: String)
    func focusMessageBox()
    /// The front card's button of this kind, nil when it has none.
    func button(_ kind: PhoneRunButton.Kind) -> PhoneRunButton?
    /// Presses it as its tap does; the refusal in words, nil once pressed.
    func press(_ button: PhoneRunButton) async -> String?
}

/// The phone's answer to `inf:window:run` and `inf:window:commands` (docs/keyboard.md, "From outside the window"):
/// the commands its own screens have, each done through the navigation its links and buttons use, and every other
/// id answered in words that it is not on the phone. The screen's answers and refusals have one owner, `refusal`,
/// so the list says what a run would.
@MainActor public final class PhoneWindowRuns {
    public weak var screen: PhoneRunScreen?
    /// Answers the moves a program makes on this screen; nil where the phone keeps no screen of its own.
    var moves: PhoneScreenMoves?
    private let commands: [PhoneWindowRun.Command]
    private typealias Words = PhoneWindowRun.Words

    /// `commands` is the table this phone has (`PhoneWindowRun.commands`), narrowed by a test.
    public init(commands: [PhoneWindowRun.Command] = PhoneWindowRun.commands) { self.commands = commands }

    /// The answer to one ask of `inf:window:run` or `inf:window:commands`, in the shape the computer reads.
    public func answer(channel: String, args: [PhoneJSON]) async -> PhoneJSON {
        if channel == "inf:window:commands" { return list() }
        guard let id = args.first?.text else { return Self.result(false, Words.notOnPhone.replacingOccurrences(of: "{command}", with: "")) }
        return await run(id, target: args.count > 3 ? args[3].text : nil, dry: args.count > 4 && args[4].flag)
    }

    private func list() -> PhoneJSON {
        let rows: [PhoneJSON] = commands.map { command in
            var row: [String: PhoneJSON] = ["id": .string(command.id), "label": .string(command.label)]
            if let refusal = refusal(command) { row["refusal"] = .string(refusal) }
            if let takes = command.takes { row["takes"] = .string(takes) }
            return .object(row)
        }
        return .object(["commands": .array(rows)])
    }

    private func run(_ id: String, target: String?, dry: Bool) async -> PhoneJSON {
        if let moves, PhoneScreenMoves.takes(id) {
            guard let screen else { return Self.result(false, Words.notRun.replacingOccurrences(of: "{command}", with: id)) }
            return await moves.answer(id, target: target, on: screen)
        }
        guard let command = commands.first(where: { $0.id == id }) else {
            return Self.result(false, Words.notOnPhone.replacingOccurrences(of: "{command}", with: id))
        }
        guard let screen else { return Self.result(false, Words.notRun.replacingOccurrences(of: "{command}", with: id)) }
        if dry { return dryRun(command) }
        if target != nil && command.takes == nil {
            return Self.result(false, Words.takesNoTarget.replacingOccurrences(of: "{command}", with: id), why: "unknown")
        }
        if let target {
            // A place a go-to command names is the caller's mistake when the phone has none like it.
            switch command.does {
            case .goToCard:
                guard screen.canShow(card: target) else {
                    return Self.result(false, Words.noTarget.replacingOccurrences(of: "{target}", with: target), why: "unknown")
                }
                if let refusal = Self.refusal(screen.show(card: target), Words.noTarget, target, id) { return refusal }
            case .goToTask:
                if let refusal = Self.refusal(await screen.show(task: target), Words.noTask, target, id) { return refusal }
            default: break
            }
            return Self.result(true, Words.ran)
        }
        if let refusal = refusal(command) { return Self.result(false, refusal) }
        switch command.does {
        case .nextCard: screen.page(1)
        case .previousCard: screen.page(-1)
        case .goToCard:
            return Self.result(false, Words.needsTarget.replacingOccurrences(of: "{command}", with: id).replacingOccurrences(of: "{what}", with: Words.targetCard))
        case .goToTask:
            return Self.result(false, Words.needsTarget.replacingOccurrences(of: "{command}", with: id).replacingOccurrences(of: "{what}", with: Words.targetTask))
        case .showInfo, .showCards, .showFiles, .showActivity, .showCrewmate:
            screen.show(tab: Self.tab(of: command.does) ?? "")
        case .nextTab, .previousTab:
            guard let record = screen.record, let at = record.tabs.firstIndex(of: record.shown) else { break }
            let step = command.does == .nextTab ? 1 : -1
            screen.show(tab: record.tabs[(at + step + record.tabs.count) % record.tabs.count])
        case .messageBox: screen.focusMessageBox()
        case .done, .decline:
            guard let button = screen.button(command.does == .done ? .done : .decline) else { break }
            if let refusal = await screen.press(button) { return Self.result(false, refusal.replacingOccurrences(of: "{command}", with: id)) }
        }
        return Self.result(true, Words.ran)
    }

    /// Which card button a press command would press, for a program that presses it itself so its consents are checked.
    private func dryRun(_ command: PhoneWindowRun.Command) -> PhoneJSON {
        guard command.does == .done || command.does == .decline else {
            return Self.result(false, Words.notAPress.replacingOccurrences(of: "{command}", with: command.id))
        }
        if let refusal = refusal(command) { return Self.result(false, refusal) }
        guard let button = screen?.button(command.does == .done ? .done : .decline) else {
            return Self.result(false, Words.notRun.replacingOccurrences(of: "{command}", with: command.id))
        }
        var press: [String: PhoneJSON] = ["card": .string(button.card)]
        if let action = button.action { press["action"] = .string(action) }
        return .object(["ran": .bool(false), "message": .string(Words.wouldPress), "press": .object(press)])
    }

    /// Why a command cannot run now, in words, or nil; a go-to command's place is named by the run, not here.
    private func refusal(_ command: PhoneWindowRun.Command) -> String? {
        guard let screen else { return Words.notRun.replacingOccurrences(of: "{command}", with: command.id) }
        switch command.does {
        case .nextCard, .previousCard:
            if screen.openCards.isEmpty { return Words.noCardShown }
            return screen.openCards.count > 1 ? nil : Words.noOtherCard
        case .goToCard, .goToTask: return nil
        case .showInfo, .showCards, .showFiles, .showActivity, .showCrewmate:
            guard let record = screen.record else { return Words.noRecord }
            let tab = Self.tab(of: command.does) ?? ""
            return record.tabs.contains(tab) ? nil : Words.noTab.replacingOccurrences(of: "{tab}", with: tab)
        case .nextTab, .previousTab:
            guard let record = screen.record else { return Words.noRecord }
            return record.tabs.count > 1 ? nil : Words.noTab.replacingOccurrences(of: "{tab}", with: "other")
        case .messageBox: return screen.messageBoxAvailable ? nil : Words.noMessageBox
        case .done, .decline:
            guard screen.frontCard != nil else { return Words.noCardShown }
            let kind: PhoneRunButton.Kind = command.does == .done ? .done : .decline
            guard screen.button(kind) != nil else {
                return Words.noButton.replacingOccurrences(of: "{button}", with: kind.named)
            }
            return screen.changeRefusal
        }
    }

    private static func refusal(_ go: PhoneRunGo, _ none: String, _ target: String, _ id: String) -> PhoneJSON? {
        switch go {
        case .went: nil
        case .none: result(false, none.replacingOccurrences(of: "{target}", with: target), why: "unknown")
        case .refused(let words): result(false, words.replacingOccurrences(of: "{command}", with: id).replacingOccurrences(of: "{target}", with: target))
        }
    }

    private static func tab(of action: PhoneWindowRun.Action) -> String? {
        switch action {
        case .showInfo: "info"
        case .showCards: "cards"
        case .showFiles: "files"
        case .showActivity: "activity"
        case .showCrewmate: "crewmate"
        default: nil
        }
    }

    private static func result(_ ran: Bool, _ message: String, why: String? = nil) -> PhoneJSON {
        var fields: [String: PhoneJSON] = ["ran": .bool(ran), "message": .string(message)]
        if let why { fields["why"] = .string(why) }
        return .object(fields)
    }
}

/// Which of a card's buttons the window commands Done and Decline press: the ones a tap on them sends.
public enum PhoneRunButtons {
    /// A live note's own button, which a card with choices has none of.
    public static func button(_ kind: PhoneRunButton.Kind, on card: PhoneCard) -> PhoneRunButton? {
        switch kind {
        case .done:
            guard card.actions.isEmpty, !card.isPast, card.value["noteDone"]["label"].text != nil else { return nil }
            return PhoneRunButton(kind: .done, card: card.id, action: nil)
        case .decline:
            guard !card.isPast else { return nil }
            let others = PhoneSwipeDecision.footerOrder(of: card).filter { !$0["default"].flag }
            guard let at = PhoneSwipeDecision.noActionIndex(in: others, on: card), let id = others[at]["id"].text,
                  !PhoneSwipeDecision.onMac(others[at], on: card) else { return nil }
            return PhoneRunButton(kind: .decline, card: card.id, action: id)
        }
    }
}
