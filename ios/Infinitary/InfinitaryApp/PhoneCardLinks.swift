import InfinitaryKit
import SwiftUI

/// The card ids the computer keeps a card for, drawn as links in the Conversation and in a card's thread (docs/ios.md,
/// "Talk and tasks"). A tap opens the card as the Conversation's tile does, handled here and never sent to Safari.
extension PhoneMessageContext {
    /// A card from a link or a Conversation tile, shown on Home: one on the stage comes forward, one put aside comes
    /// back first, and an ended one opens as a past card. `leave` steps the Conversation away once the card shows.
    func openCard(_ id: String, session: ReadOnlySession, leave: @escaping () -> Void = {}) {
        if let card = session.cards.first(where: { $0.id == id }), card.awaiting == nil || card.sentBackAt != nil {
            if card.minimized {
                guard session.canChange else { return }
                Task { try? await session.change(.bringBack(card: id), .minimize, [.string(id), .bool(false)]) }
            }
            leave()
            restoring = id
            return
        }
        Task {
            // A read that failed, such as one made out of reach, says nothing about the card: only an answer with no card
            // means it went between the read that named it and the tap.
            do { try await session.readPast(id) } catch { return }
            guard session.pastCards.contains(where: { $0.id == id }) else {
                session.changeNotice = PhoneChangeNotice(words: PhoneMessages.cardLinkGone())
                return
            }
            leave()
            pastCard = id
        }
    }
}

enum PhoneCardLinkWords {
    /// A card link's address inside the app, which `PhoneLinkedLine`'s opener takes before the system sees it.
    static let scheme = "infinitary-card"

    /// The words with each address the opener takes, and each card id the computer named, a link in the accent.
    static func attributed(_ text: String, named: Set<String>) -> AttributedString {
        PhoneLinkedWords.parts(text, cards: named).reduce(into: AttributedString()) { words, part in
            switch part {
            case .text(let value):
                words += AttributedString(value)
            case .address(let value):
                words += link(value, to: URL(string: value))
            case .card(let id):
                var parts = URLComponents()
                parts.scheme = scheme
                parts.host = id
                words += link(id, to: parts.url)
            }
        }
    }

    private static func link(_ value: String, to url: URL?) -> AttributedString {
        var link = AttributedString(value)
        link.link = url
        link.foregroundColor = PhoneTheme.accent
        link.underlineStyle = .single
        return link
    }
}

/// Words with their addresses and the card ids the computer keeps a card for as links. It asks the computer which ids it
/// keeps whenever the words or its cards change, so an id with no card, such as card-in-front, stays plain.
struct PhoneLinkedLine: View {
    let text: String
    let session: ReadOnlySession?
    /// How a card opens; by default as a thread's link does, from the card's own place on Home.
    var open: ((String) -> Void)?
    @Environment(PhoneMessageContext.self) private var messageContext: PhoneMessageContext?
    @State private var choosing = false
    @Environment(\.openURL) private var openURL

    private func openCard(_ id: String) {
        if let open { open(id) } else if let session { messageContext?.openCard(id, session: session) }
    }

    private func follow(_ item: String, named: Set<String>) {
        if named.contains(item) { openCard(item) } else if let url = URL(string: item) { openURL(url) }
    }

    private struct Asking: Equatable { let ids: [String]; let stack: [String] }

    var body: some View {
        let ids = PhoneLinkedWords.cardIds(in: text)
        let named = Set(ids.filter { session?.namedCards[$0] != nil })
        // What Return can open from this line: each kept card, then each address the line links.
        let items: [String] = PhoneLinkedWords.parts(text, cards: named).compactMap {
            switch $0 {
            case .card(let id), .address(let id): id
            case .text: nil
            }
        }
        Text(PhoneCardLinkWords.attributed(text, named: named))
            .environment(\.openURL, OpenURLAction { url in
                guard url.scheme == PhoneCardLinkWords.scheme, let id = url.host(percentEncoded: false) else { return .systemAction }
                openCard(id)
                return .handled
            })
            // An iPad keyboard cannot reach a link inside text, so a line that holds a link is itself one Tab stop:
            // Return opens it, or asks which when the line holds several (docs/keyboard.md, "A new feature").
            .focusable(!items.isEmpty)
            .onKeyPress(.return) {
                guard !items.isEmpty else { return .ignored }
                if items.count == 1 { follow(items[0], named: named) } else { choosing = true }
                return .handled
            }
            .confirmationDialog(PhoneMessages.cardLinkChoose(), isPresented: $choosing, titleVisibility: .visible) {
                ForEach(items, id: \.self) { item in
                    Button(session?.namedCards[item]?.title ?? item) { follow(item, named: named) }
                }
            }
            .task(id: Asking(ids: ids, stack: (session?.cards ?? []).map { "\($0.id):\($0.minimized):\($0.awaiting == nil || $0.sentBackAt != nil)" })) {
                guard !ids.isEmpty else { return }
                await session?.nameCards(ids)
            }
    }
}
