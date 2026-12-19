import InfinitaryKit
import SwiftUI

/// Reading the shown card aloud (docs/ios.md, "Reading a card aloud"): the speaker button in each side's head, ⌥⌘S, and
/// what the card hands the reader to speak. `CardReader` keeps the reading; `CardReading` its rules.
extension PhoneCardPane {
    /// Whether this card offers reading: Read cards aloud is on in Settings, and the card is a live one.
    var offersReading: Bool { readCardsAloud && !card.isPast }

    /// The head's speaker: Read aloud, then Stop reading while this card reads. ⌥⌘S presses the one on the side that shows.
    @ViewBuilder
    func readAloudButton(_ side: CardSide) -> some View {
        if offersReading {
            let reading = CardReader.shared.isReading(card.id)
            Button(action: toggleReading) {
                Label(reading ? PhoneMessages.phoneReadStop() : PhoneMessages.phoneReadAloud(),
                      systemImage: reading ? "speaker.slash" : "speaker.wave.2")
                    .labelStyle(.iconOnly).frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .keyboardShortcut(shown && showsBack == (side == .back) ? KeyboardShortcut("s", modifiers: [.command, .option]) : nil)
            .accessibilityIdentifier(side == .face ? "read-aloud-card" : "read-aloud-thread")
        }
    }

    func toggleReading() {
        if CardReader.shared.isReading(card.id) { CardReader.shared.stop() } else { beginReading() }
    }

    /// Reads the card from its title: the body's lines in drawn order, then the choices naming the default; with the
    /// thread showing, the messages, each with who wrote it.
    func beginReading() {
        guard CardReader.enabled, offersReading, CardReader.shared.front == card.id else { return }
        let back = showsBack
        let id = card.id
        Task {
            let lines: [CardReadingPlan.Line]
            if back {
                let thread = messages.map {
                    CardReadingPlan.Message(who: PhoneCardWords.threadWho[$0["who"].text ?? "host"] ?? ($0["who"].text ?? ""),
                                            words: PhoneSentLine.words($0))
                }
                lines = CardReadingPlan.lines(title: card.title, thread: thread)
            } else {
                let body = await host.readLines() ?? []
                let choices = footerOrder.map { CardReadingPlan.Choice(label: card.label(of: $0) ?? "", isDefault: $0["default"].flag) }
                lines = CardReadingPlan.lines(title: card.title, body: body, choices: choices)
            }
            // The card may have left the front while the body answered; the reader's own front says so, since this
            // view's copy of it can be one change behind.
            guard CardReader.shared.front == id, offersReading else { return }
            CardReader.shared.start(card: id, lines: lines, body: !back)
            host.readingOn(true)
        }
    }

    /// A reading Siri asked for starts once this card is in front and its body has drawn.
    func startWaitingReading() {
        guard CardReader.shared.front == card.id, host.drawn, CardReader.shared.drew(card: card.id) else { return }
        beginReading()
    }

    /// Wires the body's taps to the reader: while this card reads, a tap on a line of its body jumps the reading there.
    func connectReading() {
        host.onReadJump = { line in
            guard CardReader.shared.isReading(card.id), CardReader.shared.readsBody, !showsBack else { return }
            CardReader.shared.jump(toBody: line)
        }
    }

    /// The reading's light while it says this choice, which it names by its place among the choices it read.
    func light(on action: PhoneJSON) -> CardReading.Light? {
        guard let light = CardReader.shared.light(card.id), case .choice(let at) = light.line.place,
              footerOrder.indices.contains(at), footerOrder[at]["id"] == action["id"] else { return nil }
        return light
    }
}

/// What stops a reading of this card, and what starts a waiting one: a modifier of its own, so the card's long chain of
/// `onChange` handlers stays inside the compiler's type-checking time.
struct PhoneCardReadingFollows: ViewModifier {
    let card: PhoneCard
    let shown: Bool
    let host: CardWebHost
    let start: () -> Void

    func body(content: Content) -> some View {
        content
            .onDisappear { CardReader.shared.handle(.closed(card: card.id)) }
            // Reading stops as the sound does, and with the same reasons: another card in front, an answer, a revision, a clip.
            .onChange(of: shown, initial: true) { _, shown in
                if shown { CardReader.shared.setFront(card.id); start() }
                else if CardReader.shared.front == card.id { CardReader.shared.setFront(nil) }
            }
            .onChange(of: card.isPast) { _, past in if past { CardReader.shared.handle(.answered(card: card.id)) } }
            .onChange(of: card.currentUpdateID) { _, _ in CardReader.shared.handle(.revised(card: card.id)) }
            // Only a demo recording makes sound; a picture or a log opening leaves a reading as it is.
            .onChange(of: host.presentation?["type"].text == "demo") { _, open in if open { CardReader.shared.handle(.clipStarted) } }
            // A Siri ask made while this card already shows and has drawn starts here; one made earlier starts as it draws.
            .onChange(of: CardReader.shared.waiting?.card) { _, _ in start() }
            .onChange(of: CardReader.shared.isReading(card.id)) { _, reading in host.readingOn(reading) }
            .onChange(of: CardReader.shared.light(card.id)) { _, light in host.light(light) }
    }
}

/// The card's reading follows and its turn key, as one modifier: the card's body chain takes one line for both, so the
/// compiler type-checks it in reasonable time (PhoneCardPane.swift).
struct PhoneCardReadingTurns: ViewModifier {
    let card: PhoneCard
    let shown: Bool
    let host: CardWebHost
    let start: () -> Void
    let turn: (() -> Void)?

    func body(content: Content) -> some View {
        content
            .modifier(PhoneCardReadingFollows(card: card, shown: shown, host: host, start: start))
            .background {
                PhoneTurnKey(turn: turn).frame(width: 0, height: 0)
            }
    }
}
