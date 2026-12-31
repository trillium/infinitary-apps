import Foundation
@testable import InfinitaryKit
import PhoneTestIdentity
import Testing

/// INF-7045's plan, part 2 (the captain's pick "Card bodies and the card's thread replies"): the phone links a thread
/// reply's addresses exactly where the computer does. Each reading is a reply and the computer's own split of it
/// (`splitCardBodyUrls`, written by scripts/generate-phone-scene.ts).
struct PhoneLinkedWordsTests {
    private struct Reading: Decodable {
        let text: String
        let sites: [String]?
        let parts: [Piece]
    }
    private struct Opening: Decodable {
        let address: String
        let sites: [String]
        let opens: Bool
    }
    private struct Piece: Decodable {
        let type: String
        let value: String
        let written: String?
    }

    private func readings() throws -> [Reading] {
        let url = try #require(Bundle.module.url(forResource: "PhoneLinkedWords.generated", withExtension: "json", subdirectory: "Fixtures"))
        return try JSONDecoder().decode([Reading].self, from: Data(contentsOf: url))
    }

    @Test func splitsEachReplyAsTheComputerDoes() throws {
        let readings = try readings()
        #expect(!readings.isEmpty)
        for reading in readings {
            let expected = reading.parts.map { $0.type == "url" ? PhoneLinkedWords.Part.address($0.value) : .text($0.value) }
            #expect(PhoneLinkedWords.parts(reading.text, sites: reading.sites ?? []) == expected, "\(reading.text)")
        }
    }

    /// #660: the phone's opener gives each sampled address and Private sites list the answer of the typed case table the
    /// computer's own check covers (src/shared/linkify.privateSitesCases.ts, written by scripts/generate-phone-scene.ts).
    @Test func opensEachAddressAsTheComputerDoes() throws {
        let url = try #require(Bundle.module.url(forResource: "PhoneCardOpens.generated", withExtension: "json", subdirectory: "Fixtures"))
        let openings = try JSONDecoder().decode([Opening].self, from: Data(contentsOf: url))
        #expect(!openings.isEmpty)
        for opening in openings {
            #expect(PhoneLinkedWords.opens(opening.address, sites: opening.sites) == opening.opens, "\(opening.address) \(opening.sites)")
        }
    }

    private struct CardReading: Decodable {
        struct Project: Decodable { let key: String, name: String }
        let text: String
        let ids: [String]
        let kept: [String]
        let projects: [Project]
        let named: [String]
        let keys: [String]
        let parts: [Piece]
    }

    /// The captain's ask: a card id the computer keeps becomes a link on the phone, split where the computer splits it
    /// (`cardIdParts`, written by scripts/generate-phone-scene.ts); ids no card has, such as card-in-front, stay words.
    @Test func linksOnlyTheCardIdsTheComputerKeepsAsTheComputerSplitsThem() throws {
        let url = try #require(Bundle.module.url(forResource: "PhoneCardIds.generated", withExtension: "json", subdirectory: "Fixtures"))
        let readings = try JSONDecoder().decode([CardReading].self, from: Data(contentsOf: url))
        #expect(readings.contains { !$0.kept.isEmpty } && readings.contains { $0.ids.count > $0.kept.count })
        #expect(readings.contains { $0.parts.contains { $0.type == "key" } })
        #expect(readings.contains { $0.parts.contains { $0.written == "interceptor-4" } })
        for reading in readings {
            #expect(PhoneLinkedWords.cardIds(in: reading.text) == reading.ids, "\(reading.text)")
            let expected = reading.parts.map { piece -> PhoneLinkedWords.Part in
                switch piece.type {
                case "url": .address(piece.value)
                case "card": .card(piece.value)
                case "key": .key(piece.value, written: piece.written)
                default: .text(piece.value)
                }
            }
            let names = PhoneProjectNames(reading.projects.map { (key: $0.key, name: $0.name) })
            #expect(PhoneLinkedWords.taskKeys(in: reading.text, names: names) == reading.named, "\(reading.text)")
            #expect(PhoneLinkedWords.parts(reading.text, cards: Set(reading.kept), keys: Set(reading.keys), names: names) == expected,
                    "\(reading.text)")
        }
    }

    /// A session that has heard no welcome lists no change and names nothing, whatever it is asked. This shows the
    /// session's starting state, not the guard in `nameCards`: the journey covers a computer that lists the change.
    @Test @MainActor func aComputerWithoutTheChangeNamesNoCard() async throws {
        let mac = JoinedMac(addresses: ["192.168.1.24:47321"], pin: "b8f1c3e0a9d24f7e8c6b5a4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f",
                            deviceID: "6F1D2C3B-4A59-4E8F-9B7A-1C2D3E4F5A6B", name: "Studio Mac")
        let session = ReadOnlySession(mac: mac, phone: try ScratchPhone.identity())
        #expect(!session.homeNamesCards)
        await session.nameCards(["card-fm-165-fe1b84"])
        #expect(session.namedCards.isEmpty)
    }
}
