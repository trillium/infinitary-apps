import Foundation

/// The phone's answer to the moves a program makes on a screen (docs/screens.md, "Moving what a screen shows"): show a
/// card or a task's record, size the card and open a picture of it, read how far down it is, scroll it. They come as a
/// window run does, each a `screen.*` command whose target carries the move as JSON, and answer in the run's `value`.
@MainActor final class PhoneScreenMoves {
    private typealias Words = PhoneScreenMove.Words
    private static let look: Duration = .milliseconds(40)

    private let screens: PhoneScreens
    private let deadline: Duration
    /// The deadline is under the 5 seconds the computer waits for a run's answer, as the window's own is.
    init(_ screens: PhoneScreens, deadline: Duration = .milliseconds(4500)) {
        self.screens = screens
        self.deadline = deadline
    }

    static func takes(_ command: String) -> Bool { PhoneScreenMove.commands.values.contains(command) }

    func answer(_ command: String, target: String?, on screen: PhoneRunScreen) async -> PhoneJSON {
        guard let move = target.flatMap({ try? JSONDecoder().decode(PhoneJSON.self, from: Data($0.utf8)) }),
              let name = move["move"].text, PhoneScreenMove.commands[name] == command else {
            return Self.refused(Words.notMoved, unknown: true)
        }
        let until = ContinuousClock.now + deadline
        switch name {
        case "show": return await show(move, on: screen, until: until)
        case "scroll": return await scroll(move, on: screen, until: until)
        default: return ran(Words.ran, on: screen, headings: move["headings"].flag)
        }
    }

    private func show(_ move: PhoneJSON, on screen: PhoneRunScreen, until: ContinuousClock.Instant) async -> PhoneJSON {
        // A phone has no key or click of its own to lift a pin with, so it takes none.
        if move["pin"].flag { return Self.refused(Words.noPin, unknown: true) }
        let card = move["card"].text, task = move["task"].text
        guard (card == nil) != (task == nil) else { return Self.refused(Words.needsCardOrTask, unknown: true) }
        var point: PhoneCardPoint?
        if move["at"] != .null {
            point = Self.point(move["at"])
            if point == nil { return Self.refused(Words.pointOnPhone, unknown: true) }
        }
        let maximized: Bool? = if case .bool(let size) = move["maximized"] { size } else { nil }
        let picture = Self.picture(move)
        if let task {
            if maximized != nil || picture != nil { return Self.refused(Words.viewNeedsCard, unknown: true) }
            if point != nil { return Self.refused(Words.cardsScroll, unknown: true) }
            return await show(task: task, tab: move["tab"].text, on: screen, until: until)
        }
        guard let card else { return Self.refused(Words.needsCardOrTask, unknown: true) }
        guard screen.canShow(card: card) else {
            return Self.refused(PhoneWindowRun.Words.noTarget.replacingOccurrences(of: "{target}", with: card), unknown: true)
        }
        if case .refused(let words) = screen.show(card: card) {
            return Self.refused(words.replacingOccurrences(of: "{target}", with: card)
                .replacingOccurrences(of: "{command}", with: PhoneScreenMove.commands["show"] ?? ""))
        }
        guard await waited(until, for: { self.screens.shownCard == card }) else { return Self.refused(Words.slow) }
        if maximized != nil || point != nil || picture != nil {
            let ask = screens.guide(card, maximized: maximized, point: point, instant: move["instant"].flag, picture: picture)
            if let refusal = await followed(ask, until: until) { return refusal }
        }
        // The pane says how the card is viewed, and how far down it is, once it has drawn it and it rests.
        guard await waited(until, for: { self.screens.shownView != nil }) else { return Self.refused(Words.slow) }
        return ran(Words.shown, on: screen)
    }

    private func show(task: String, tab: String?, on screen: PhoneRunScreen, until: ContinuousClock.Instant) async -> PhoneJSON {
        switch await screen.show(task: task) {
        case .none: return Self.refused(PhoneWindowRun.Words.noTask.replacingOccurrences(of: "{target}", with: task), unknown: true)
        case .refused(let words):
            return Self.refused(words.replacingOccurrences(of: "{target}", with: task)
                .replacingOccurrences(of: "{command}", with: PhoneScreenMove.commands["show"] ?? ""))
        case .went: break
        }
        // The record of another task may still be the one shown.
        guard await waited(until, for: { screen.record?.isOf(task) == true }) else { return Self.refused(Words.slow) }
        if let tab {
            // A record opens from its Tasks row, which names no cards: those tabs come with the record's own read.
            guard await waited(until, for: { screen.record?.isOf(task) == true && screen.record?.tabs.contains(tab) == true }) else {
                return Self.refused(PhoneWindowRun.Words.noTab.replacingOccurrences(of: "{tab}", with: tab), unknown: true)
            }
            screen.show(tab: tab)
            guard await waited(until, for: { screen.record?.isOf(task) == true && screen.record?.shown == tab }) else { return Self.refused(Words.slow) }
        }
        return ran(Words.shown, on: screen)
    }

    private func scroll(_ move: PhoneJSON, on screen: PhoneRunScreen, until: ContinuousClock.Instant) async -> PhoneJSON {
        guard let point = Self.point(move["to"]) else { return Self.refused(Words.pointOnPhone, unknown: true) }
        guard let card = screens.shownCard else {
            return Self.refused(screen.record == nil ? Words.nothingFront : Words.cardsScroll)
        }
        let ask = screens.guide(card, point: point, instant: move["instant"].flag)
        if let refusal = await followed(ask, until: until) { return refusal }
        return ran(Words.scrolled, on: screen)
    }

    /// Waits until the pane did what was asked and the card is viewed so; the refusal in words when it is not.
    private func followed(_ ask: PhoneCardViewAsk, until: ContinuousClock.Instant) async -> PhoneJSON? {
        defer { screens.took(ask) }
        guard await waited(until, for: { self.screens.finished.map { $0.seq >= ask.seq } ?? false }),
              screens.finished?.seq == ask.seq else { return Self.refused(Words.slow) }
        if screens.finished?.found == false, case .open(let number) = ask.picture {
            return Self.refused(Words.noPicture.replacingOccurrences(of: "{picture}", with: String(number)), unknown: true)
        }
        // The layout takes a size a moment after it is asked.
        guard await waited(until, for: { self.screens.shownView.map(ask.met) ?? false }) else { return Self.refused(Words.notViewed) }
        return nil
    }

    private func waited(_ until: ContinuousClock.Instant, for there: () -> Bool) async -> Bool {
        while !there() {
            guard ContinuousClock.now < until, (try? await Task.sleep(for: Self.look)) != nil else { return false }
        }
        return true
    }

    /// A fraction, the top or the end: the words and ids of a card's body stay with the computer, which reads headings.
    private static func point(_ at: PhoneJSON) -> PhoneCardPoint? {
        if let fraction = at["fraction"].numeric, (0...1).contains(fraction) { return .fraction(fraction) }
        return switch at["edge"].text { case "top": .top; case "end": .end; default: nil }
    }

    private static func picture(_ move: PhoneJSON) -> PhoneCardViewAsk.Picture? {
        guard case .object(let fields) = move, let asked = fields["picture"] else { return nil }
        return asked == .null ? .close : asked.numeric.flatMap(Int.init(exactly:)).map(PhoneCardViewAsk.Picture.open)
    }

    private func ran(_ message: String, on screen: PhoneRunScreen, headings: Bool = false) -> PhoneJSON {
        var front: PhoneJSON = .null
        if let record = screen.record, let task = record.task {
            front = .object(["task": .string(task), "tab": .string(record.shown)])
        } else if let card = screens.shownCard { front = .object(["card": .string(card)]) }
        var value: [String: PhoneJSON] = [
            "front": front, "pinned": .null,
            "place": screens.shownPlace?.said ?? .null, "view": screens.shownView?.said ?? .null,
        ]
        if headings { value["headings"] = .array([]) }
        return .object(["ran": .bool(true), "message": .string(message), "value": .object(value)])
    }

    private static func refused(_ words: String, unknown: Bool = false) -> PhoneJSON {
        var fields: [String: PhoneJSON] = ["ran": .bool(false), "message": .string(words)]
        if unknown { fields["why"] = .string("unknown") }
        return .object(fields)
    }
}
