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

    /// The words with each address the opener takes, each card id the computer named and each key of a task it
    /// keeps a link in the accent. `sites` is the computer's Private sites list, so plain http to a name it covers opens
    /// as on the Mac.
    static func attributed(_ text: String, named: Set<String>, keys: Set<String> = [], names: PhoneProjectNames = .none,
                           sites: [String] = []) -> AttributedString {
        PhoneLinkedWords.parts(text, sites: sites, cards: named, keys: keys, names: names).reduce(into: AttributedString()) { words, part in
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
            case .key(let key, let written):
                var parts = URLComponents()
                parts.scheme = taskScheme
                parts.path = "/" + key
                words += link(written ?? key, to: parts.url)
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

/// Words with their addresses, the card ids the computer keeps a card for and the keys of the tasks it keeps as links. It
/// asks the computer which ids it keeps whenever the words or its cards change, and which tasks have the keys the board
/// does not list, so an id with no card, such as card-in-front, stays plain, and so does a key no task has. With Link
/// tasks and cards in messages off (`PhoneMessageLinks`), only the addresses link and nothing is asked.
struct PhoneLinkedLine: View {
    let text: String
    let session: ReadOnlySession?
    /// How a card opens; by default as a thread's link does, from the card's own place on Home.
    var open: ((String) -> Void)?
    /// How a task's record opens; by default through the message context, for Tasks to open.
    var openTask: ((String) -> Void)?
    @Environment(PhoneMessageContext.self) private var messageContext: PhoneMessageContext?
    @AppStorage(PhoneMessageLinks.key) private var linksOn = PhoneMessageLinks.shipped

    private func openCard(_ id: String) {
        if let open { open(id) } else if let session { messageContext?.openCard(id, in: session) }
    }

    private func showTask(_ key: String) {
        if let openTask { openTask(key) } else { messageContext?.openTask = key }
    }

    private struct Asking: Equatable { let ids: [String]; let stack: [String] }

    var body: some View {
        let ids = linksOn ? PhoneLinkedWords.cardIds(in: text) : []
        let named = Set(ids.filter { session?.namedCards[$0] != nil })
        let names = linksOn ? session?.projectNames(for: text) ?? .none : .none
        let written = linksOn ? PhoneLinkedWords.taskKeys(in: text, names: names) : []
        let keys = session?.linkedTaskKeys(written) ?? []
        let unlisted = session?.unlistedTaskKeys(written) ?? []
        let words = PhoneCardLinkWords.attributed(text, named: named, keys: keys, names: names, sites: session?.privateSites ?? [])
        let linked = words.runs.contains { $0.link != nil }
        Text(words)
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
            // SwiftUI weighs a touch over its whole radius. Within the first points of selectable words most of that radius
            // is outside them, so a tap on a link that starts the line mostly went to the list behind it. A shape of their
            // own keeps every touch that lands on them.
            .contentShape(.interaction, Rectangle())
            // A line with a link reaches 16 points past its words for VoiceOver, as selectable linked words did before that
            // shape, which left it 20 points tall on one line. Plain words had no such reach: it grew their frame to 54
            // points (22 of words plus 16 each side), so a thread's last line at its foot reached 4 points past the
            // thread's lower edge at rest, where the cards-place part reads it before focusing the message box.
            .contentShape(.accessibility, Rectangle().inset(by: linked ? -16 : 0))
            .task(id: Asking(ids: ids, stack: (session?.cards ?? []).map { "\($0.id):\($0.minimized):\($0.awaiting == nil || $0.sentBackAt != nil)" })) {
                guard !ids.isEmpty else { return }
                await session?.nameCards(ids)
            }
            .task(id: unlisted) {
                guard !unlisted.isEmpty else { return }
                await session?.follow { await session?.nameTasks(unlisted) }
            }
    }
}
