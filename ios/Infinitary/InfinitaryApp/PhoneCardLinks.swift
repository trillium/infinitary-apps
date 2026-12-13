import InfinitaryKit
import SwiftUI

/// The card ids the computer keeps a card for, drawn as links in the Conversation and in a card's thread (docs/ios.md,
/// "Talk and tasks"). A tap opens the card as the Conversation's tile does (`PhoneMessageContext.openCard`), handled here
/// and never sent to Safari.
enum PhoneCardLinkWords {
    /// A link's address inside the app, which `PhoneLinkedLine`'s opener takes before the system sees it: the card's id
    /// as the host, or a task's key as the path.
    static let scheme = "infinitary-card"
    static let taskScheme = "infinitary-task"

    /// The words with each address the opener takes, each card id the computer named and each key of a task the board
    /// lists a link in the accent.
    static func attributed(_ text: String, named: Set<String>, keys: Set<String> = []) -> AttributedString {
        PhoneLinkedWords.parts(text, cards: named, keys: keys).reduce(into: AttributedString()) { words, part in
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
            case .key(let key):
                var parts = URLComponents()
                parts.scheme = taskScheme
                parts.path = "/" + key
                words += link(key, to: parts.url)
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

/// Words with their addresses, the card ids the computer keeps a card for and the keys of the tasks the board lists as
/// links. It asks the computer which ids it keeps whenever the words or its cards change, so an id with no card, such as
/// card-in-front, stays plain; a key the board does not list stays plain too, as in a card's body.
struct PhoneLinkedLine: View {
    let text: String
    let session: ReadOnlySession?
    /// How a card opens; by default as a thread's link does, from the card's own place on Home.
    var open: ((String) -> Void)?
    /// How a task's record opens; by default through the message context, for Tasks to open.
    var openTask: ((String) -> Void)?
    @Environment(PhoneMessageContext.self) private var messageContext: PhoneMessageContext?
    @State private var choosing = false
    /// Bound like every other focusable row on the phone (`PhoneComputerPage`'s): without a focus binding the line took no
    /// Tab on an iPad in the Conversation sheet.
    @FocusState private var ringed: Bool
    @Environment(\.openURL) private var openURL

    private func openCard(_ id: String) {
        if let open { open(id) } else if let session { messageContext?.openCard(id, in: session) }
    }

    private func showTask(_ key: String) {
        if let openTask { openTask(key) } else { messageContext?.openTask = key }
    }

    private func follow(_ part: PhoneLinkedWords.Part) {
        switch part {
        case .card(let id): openCard(id)
        case .key(let key): showTask(key)
        case .address(let address): if let url = URL(string: address) { openURL(url) }
        case .text: break
        }
    }

    private func label(_ part: PhoneLinkedWords.Part) -> String {
        switch part {
        case .card(let id): session?.namedCards[id]?.title ?? id
        case .key(let value), .address(let value), .text(let value): value
        }
    }

    private struct Asking: Equatable { let ids: [String]; let stack: [String] }

    var body: some View {
        let ids = PhoneLinkedWords.cardIds(in: text)
        let named = Set(ids.filter { session?.namedCards[$0] != nil })
        let keys = Set((session?.board?.tasks ?? []).map(\.key))
        let items = PhoneLinkedWords.targets(text, cards: named, keys: keys)
        Text(PhoneCardLinkWords.attributed(text, named: named, keys: keys))
            .environment(\.openURL, OpenURLAction { url in
                switch url.scheme {
                case PhoneCardLinkWords.scheme:
                    guard let id = url.host(percentEncoded: false) else { return .systemAction }
                    openCard(id)
                case PhoneCardLinkWords.taskScheme:
                    showTask(String(url.path(percentEncoded: false).dropFirst()))
                default:
                    return .systemAction
                }
                return .handled
            })
            // An iPad keyboard cannot reach a link inside text, so a line that holds a link is itself one Tab stop:
            // Return opens it, or asks which when the line holds several (docs/keyboard.md, "A new feature").
            .focusable(!items.isEmpty)
            .focused($ringed)
            .onKeyPress(keys: [.return], phases: .down) { press in
                guard !items.isEmpty, press.modifiers.isDisjoint(with: [.command, .option, .control]) else { return .ignored }
                if items.count == 1 { follow(items[0]) } else { choosing = true }
                return .handled
            }
            .confirmationDialog(PhoneMessages.cardLinkChoose(), isPresented: $choosing, titleVisibility: .visible) {
                ForEach(items, id: \.self) { item in
                    Button(label(item)) { follow(item) }
                }
            }
            .task(id: Asking(ids: ids, stack: (session?.cards ?? []).map { "\($0.id):\($0.minimized):\($0.awaiting == nil || $0.sentBackAt != nil)" })) {
                guard !ids.isEmpty else { return }
                await session?.nameCards(ids)
            }
    }
}
